package main

import (
	"bufio"
	"bytes"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"
	"time"
)

//go:embed ui_dist/app.html
var embeddedAppHTML string

const (
	appResourceURI     = "ui://watchdog/app.html"
	maxJSONRPCLineSize = 16 * 1024 * 1024 // 16 MiB bounded line guard
)

var errLineTooLong = errors.New("json-rpc request exceeds 16 MiB limit")

type jsonRPCRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type jsonRPCResponse struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  any             `json:"result,omitempty"`
	Error   *jsonRPCError   `json:"error,omitempty"`
}

type jsonRPCError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

func readBoundedLine(br *bufio.Reader, maxBytes int) ([]byte, error) {
	var out []byte
	for {
		frag, isPrefix, err := br.ReadLine()
		out = append(out, frag...)
		if len(out) > maxBytes {
			// Drain remainder of oversized line
			for isPrefix && err == nil {
				_, isPrefix, err = br.ReadLine()
			}
			return nil, errLineTooLong
		}
		if !isPrefix || err != nil {
			return out, err
		}
	}
}

func RunMCPServer() int {
	stopCh := make(chan struct{})
	var stopOnce sync.Once
	triggerStop := func() {
		stopOnce.Do(func() { close(stopCh) })
	}

	watchSignalsAndParent(stopCh, triggerStop)

	var writeMu sync.Mutex
	writeResp := func(resp jsonRPCResponse) bool {
		b, err := json.Marshal(resp)
		if err != nil {
			return true
		}
		writeMu.Lock()
		_, werr := os.Stdout.Write(append(b, '\n'))
		writeMu.Unlock()
		if werr != nil {
			triggerStop()
			return false
		}
		return true
	}

	reader := bufio.NewReaderSize(os.Stdin, 64*1024)
	var inflight sync.WaitGroup

	for {
		line, err := readBoundedLine(reader, maxJSONRPCLineSize)
		if errors.Is(err, errLineTooLong) {
			if !writeResp(jsonRPCResponse{
				JSONRPC: "2.0",
				ID:      json.RawMessage("null"),
				Error:   &jsonRPCError{Code: -32700, Message: "Request line exceeds 16 MiB"},
			}) {
				break
			}
			continue
		}

		trimmed := bytes.TrimSpace(stripBOM(line))
		if len(trimmed) > 0 {
			var req jsonRPCRequest
			if jerr := json.Unmarshal(trimmed, &req); jerr != nil {
				if !writeResp(jsonRPCResponse{
					JSONRPC: "2.0",
					ID:      json.RawMessage("null"),
					Error:   &jsonRPCError{Code: -32700, Message: "Parse error"},
				}) {
					break
				}
			} else if req.Method == "" {
				id := req.ID
				if len(id) == 0 {
					id = json.RawMessage("null")
				}
				if !writeResp(jsonRPCResponse{
					JSONRPC: "2.0",
					ID:      id,
					Error:   &jsonRPCError{Code: -32600, Message: "Invalid Request: missing method"},
				}) {
					break
				}
			} else if len(req.ID) > 0 && string(req.ID) != "null" {
				// Dispatch each request on its own goroutine so fast ping / resources/read never block behind backtests!
				reqCopy := req
				inflight.Add(1)
				go func() {
					defer inflight.Done()
					res, rpcErr := handleMCPMethod(reqCopy.Method, reqCopy.Params)
					resp := jsonRPCResponse{JSONRPC: "2.0", ID: reqCopy.ID}
					if rpcErr != nil {
						resp.Error = rpcErr
					} else {
						resp.Result = res
					}
					if !writeResp(resp) {
						os.Exit(0)
					}
				}()
			}
		}
		if err != nil {
			break
		}
	}

	inflight.Wait()
	triggerStop()
	return 0
}

func handleMCPMethod(method string, rawParams json.RawMessage) (any, *jsonRPCError) {
	switch method {
	case "ping":
		return map[string]any{}, nil

	case "initialize":
		var p struct {
			ProtocolVersion string `json:"protocolVersion"`
		}
		_ = json.Unmarshal(rawParams, &p)
		pv := "2024-11-05"
		if p.ProtocolVersion == "2025-03-26" || p.ProtocolVersion == "2025-06-18" {
			pv = p.ProtocolVersion
		}
		return map[string]any{
			"protocolVersion": pv,
			"capabilities": map[string]any{
				"tools":     map[string]any{},
				"resources": map[string]any{},
			},
			"serverInfo": map[string]any{
				"name":    "model-watchdog",
				"version": watchdogVersion,
			},
		}, nil

	case "resources/list":
		return map[string]any{
			"resources": []any{
				map[string]any{
					"uri":         appResourceURI,
					"name":        "Model Watchdog Dashboard",
					"description": "Model Health Watchdog & Optional Active Protection Control Center",
					"mimeType":    "text/html;profile=mcp-app",
					"_meta": map[string]any{
						"ui":                        map[string]any{"prefersBorder": false},
						"com.google.antigravity/ui": map[string]any{"scrollable": true},
					},
				},
			},
		}, nil

	case "resources/read":
		var p struct {
			URI string `json:"uri"`
		}
		_ = json.Unmarshal(rawParams, &p)
		if p.URI != appResourceURI {
			return nil, &jsonRPCError{Code: -32602, Message: "Unknown resource URI: " + p.URI}
		}
		htmlContent := embeddedAppHTML
		if devPath := os.Getenv("WATCHDOG_APP_HTML"); devPath != "" {
			if b, err := os.ReadFile(devPath); err == nil && len(b) > 0 {
				htmlContent = string(b)
			}
		}
		return map[string]any{
			"contents": []any{
				map[string]any{
					"uri":      appResourceURI,
					"mimeType": "text/html;profile=mcp-app",
					"text":     htmlContent,
					"_meta": map[string]any{
						"ui":                        map[string]any{"prefersBorder": false},
						"com.google.antigravity/ui": map[string]any{"scrollable": true},
					},
				},
			},
		}, nil

	case "tools/list":
		appOnlyMeta := map[string]any{
			"ui": map[string]any{"visibility": []string{"app"}},
		}
		readOnlyAnnotations := map[string]any{
			"readOnlyHint":    true,
			"destructiveHint": false,
			"idempotentHint":  true,
			"openWorldHint":   false,
		}
		return map[string]any{
			"tools": []any{
				map[string]any{
					"name":        "open_watchdog",
					"title":       "Model Watchdog",
					"description": "Open the Model Watchdog interactive dashboard to view thinking token health, cold context (/compact) status, backend routing audit, and toggle optional active protections.",
					"inputSchema": map[string]any{
						"type": "object",
						"properties": map[string]any{
							"forceRefresh": map[string]any{"type": "boolean", "description": "Force baseline & probe cache refresh"},
						},
					},
					"annotations": readOnlyAnnotations,
					"_meta": map[string]any{
						"ui": map[string]any{
							"resourceUri": appResourceURI,
							"visibility":  []string{"model", "app"},
						},
						"com.google.antigravity/ui": map[string]any{
							"entrypoints": []any{
								map[string]any{"type": "aux_pane", "title": "Model Watchdog"},
								map[string]any{"type": "global", "title": "Model Watchdog"},
							},
						},
					},
				},
				map[string]any{
					"name":        "app_get_dashboard",
					"description": "Fetch incremental dashboard snapshot for the UI",
					"inputSchema": map[string]any{
						"type": "object",
						"properties": map[string]any{
							"forceRefresh": map[string]any{"type": "boolean"},
							"hostLocale":   map[string]any{"type": "string"},
						},
					},
					"annotations": readOnlyAnnotations,
					"_meta":       appOnlyMeta,
				},
				map[string]any{
					"name":        "app_update_config",
					"description": "Atomically patch case mode/parameter or update config",
					"inputSchema": map[string]any{
						"type": "object",
						"properties": map[string]any{
							"setLocale": map[string]any{"type": "string"},
							"setMode":   map[string]any{"type": "object"},
							"setModes":  map[string]any{"type": "object"},
							"setParam":  map[string]any{"type": "object"},
							"config":    map[string]any{"type": "object"},
						},
					},
					"_meta": appOnlyMeta,
				},
				map[string]any{
					"name":        "app_save_custom_rule",
					"description": "Create or update a custom declarative rule",
					"inputSchema": map[string]any{
						"type":       "object",
						"properties": map[string]any{"rule": map[string]any{"type": "object"}},
					},
					"_meta": appOnlyMeta,
				},
				map[string]any{
					"name":        "app_delete_custom_rule",
					"description": "Delete a user-created custom declarative rule by ID",
					"inputSchema": map[string]any{
						"type":       "object",
						"properties": map[string]any{"id": map[string]any{"type": "string"}},
					},
					"_meta": appOnlyMeta,
				},
				map[string]any{
					"name":        "app_backtest_rule",
					"description": "Backtest a rule against 30 days of cached local telemetry",
					"inputSchema": map[string]any{
						"type": "object",
						"properties": map[string]any{
							"rule": map[string]any{"type": "object"},
							"days": map[string]any{"type": "number"},
						},
					},
					"annotations": readOnlyAnnotations,
					"_meta":       appOnlyMeta,
				},
				map[string]any{
					"name":        "app_clear_events",
					"description": "Clear recorded alert & intervention history",
					"inputSchema": map[string]any{"type": "object", "properties": map[string]any{}},
					"_meta":       appOnlyMeta,
				},
			},
		}, nil

	case "tools/call":
		var call struct {
			Name      string          `json:"name"`
			Arguments json.RawMessage `json:"arguments"`
		}
		if err := json.Unmarshal(rawParams, &call); err != nil {
			return nil, &jsonRPCError{Code: -32602, Message: "Invalid tools/call params"}
		}
		return dispatchMCPTool(call.Name, call.Arguments)

	default:
		return nil, &jsonRPCError{Code: -32601, Message: "Method not found: " + method}
	}
}

func makeToolResult(summaryText string, structured any) map[string]any {
	return map[string]any{
		"content":          []any{map[string]any{"type": "text", "text": summaryText}},
		"structuredContent": structured,
	}
}

func dispatchMCPTool(name string, rawArgs json.RawMessage) (any, *jsonRPCError) {
	stateMu.Lock()
	defer stateMu.Unlock()

	switch name {
	case "open_watchdog":
		// Keep trajectory-stored CallToolResult compact (<1 KiB, zero risk of 1 MiB trajectory cap
		// or trajectory bloat!). The UI fetches the full snapshot once via app-only app_get_dashboard.
		var args struct {
			ForceRefresh bool `json:"forceRefresh"`
		}
		if len(rawArgs) > 0 {
			_ = json.Unmarshal(rawArgs, &args)
		}
		snap := BuildDashboardSnapshot(args.ForceRefresh)
		summary := fmt.Sprintf(
			"Model Watchdog [%s]: %s (7d requests=%d, thinkRatio=%.1f%%, strictZero=%d sess/%d turns, adaptiveZero=%d sess/%d turns, proTarget=%q, sync=%.1fms)",
			snap.OverallStatus,
			snap.Headline,
			snap.KPI7d.Requests,
			snap.KPI7d.ThinkRatioPct,
			snap.KPI7d.StrictZeroSessions,
			snap.KPI7d.StrictZeroTurns,
			snap.KPI7d.AdaptiveZeroSessions,
			snap.KPI7d.AdaptiveZeroTurns,
			snap.Probe.ProTarget,
			snap.SyncMs,
		)
		return makeToolResult(summary, map[string]any{
			"lazyLoad":      true,
			"forceRefresh":  args.ForceRefresh,
			"overallStatus": snap.OverallStatus,
			"headline":      snap.Headline,
			"generatedAt":   snap.GeneratedAt,
		}), nil

	case "app_get_dashboard":
		var args struct {
			ForceRefresh bool   `json:"forceRefresh"`
			HostLocale   string `json:"hostLocale"`
		}
		if len(rawArgs) > 0 {
			_ = json.Unmarshal(rawArgs, &args)
		}
		if hl := strings.TrimSpace(args.HostLocale); hl != "" {
			cfg := LoadConfig()
			if cfg.HostLocale != hl {
				cfg.HostLocale = hl
				SaveConfig(cfg)
			}
		}
		snap := BuildDashboardSnapshot(args.ForceRefresh)
		return makeToolResult("OK", snap), nil

	case "app_update_config":
		var args struct {
			SetLocale string                `json:"setLocale"`
			SetModes  map[string]ModuleMode `json:"setModes"`
			SetMode   *struct {
				CaseID string     `json:"caseId"`
				Mode   ModuleMode `json:"mode"`
			} `json:"setMode"`
			SetParam *struct {
				Key   string `json:"key"`
				Value int64  `json:"value"`
			} `json:"setParam"`
			Config *WatchdogConfig `json:"config"`
		}
		if err := json.Unmarshal(rawArgs, &args); err != nil {
			return nil, &jsonRPCError{Code: -32602, Message: "Invalid config payload"}
		}
		cfg := LoadConfig()
		if args.Config != nil {
			cfg = *args.Config
		}
		if args.SetLocale != "" {
			cfg.Locale = args.SetLocale
		}
		for cid, m := range args.SetModes {
			if cid != "" {
				cfg.SetMode(cid, m)
			}
		}
		if args.SetMode != nil && args.SetMode.CaseID != "" {
			cfg.SetMode(args.SetMode.CaseID, args.SetMode.Mode)
		}
		if args.SetParam != nil && args.SetParam.Key != "" {
			cfg.SetParamInt(args.SetParam.Key, args.SetParam.Value)
		}
		SaveConfig(cfg)
		snap := BuildDashboardSnapshot(false)
		return makeToolResult("Configuration updated.", snap), nil

	case "app_save_custom_rule":
		var args struct {
			Rule CustomRule `json:"rule"`
		}
		if err := json.Unmarshal(rawArgs, &args); err != nil || args.Rule.Name == "" {
			return nil, &jsonRPCError{Code: -32602, Message: "Invalid rule payload"}
		}
		if args.Rule.ID == "" {
			args.Rule.ID = fmt.Sprintf("rule_%d", time.Now().UnixMilli())
		}
		cfg := LoadConfig()
		replaced := false
		for i := range cfg.CustomRules {
			if cfg.CustomRules[i].ID == args.Rule.ID {
				args.Rule.Source = cfg.CustomRules[i].Source
				cfg.CustomRules[i] = args.Rule
				replaced = true
				break
			}
		}
		if !replaced {
			args.Rule.Source = "user"
			cfg.CustomRules = append(cfg.CustomRules, args.Rule)
		}
		SaveConfig(cfg)
		snap := BuildDashboardSnapshot(false)
		return makeToolResult("Custom rule saved.", snap), nil

	case "app_delete_custom_rule":
		var args struct {
			ID string `json:"id"`
		}
		_ = json.Unmarshal(rawArgs, &args)
		cfg := LoadConfig()
		var kept []CustomRule
		for _, r := range cfg.CustomRules {
			if r.ID == args.ID && r.Source != "file" {
				continue
			}
			kept = append(kept, r)
		}
		cfg.CustomRules = kept
		SaveConfig(cfg)
		snap := BuildDashboardSnapshot(false)
		return makeToolResult("Custom rule deleted.", snap), nil

	case "app_backtest_rule":
		var args struct {
			Rule CustomRule `json:"rule"`
			Days int        `json:"days"`
		}
		if err := json.Unmarshal(rawArgs, &args); err != nil {
			return nil, &jsonRPCError{Code: -32602, Message: "Invalid backtest payload"}
		}
		res := BacktestCustomRule(args.Rule, args.Days, nil)
		return makeToolResult(
			fmt.Sprintf("Backtest matched %d / %d turns (%.2f%%)", res.MatchedCount, res.TotalChecked, res.MatchRatePct),
			res,
		), nil

	case "app_clear_events":
		ClearEventsLog()
		snap := BuildDashboardSnapshot(false)
		return makeToolResult("Events cleared.", snap), nil

	default:
		return nil, &jsonRPCError{Code: -32601, Message: "Unknown tool: " + name}
	}
}
