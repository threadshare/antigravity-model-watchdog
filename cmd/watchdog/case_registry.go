package main

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"strings"
	"time"
	"unicode"
)

type HookPayload struct {
	ConversationID        string    `json:"conversationId"`
	TranscriptPath        string    `json:"transcriptPath"`
	ArtifactDirectoryPath string    `json:"artifactDirectoryPath"`
	ModelName             string    `json:"modelName"`
	LastUserInput         string    `json:"lastUserInput"`
	HookEventName         string    `json:"hookEventName"`
	Cwd                   string    `json:"cwd"`
	InvocationNum         int       `json:"invocationNum"`
	StepIdx               int       `json:"stepIdx"`
	TerminationReason     string    `json:"terminationReason"`
	ToolCall              *ToolCall `json:"toolCall,omitempty"`
}

type ToolCall struct {
	ID   string         `json:"id"`
	Name string         `json:"name"`
	Args map[string]any `json:"args"`
}

type OptionChoice struct {
	Value int64  `json:"value"`
	Label string `json:"label"`
}

type CaseOptionSpec struct {
	Key     string         `json:"key"`
	Label   string         `json:"label"`
	Default int64          `json:"default"`
	Choices []OptionChoice `json:"choices"`
}

type CaseStatusPill struct {
	Text string `json:"text"`
	Tone string `json:"tone"` // "ok" | "warn" | "crit" | "neutral"
}

type HookEffect struct {
	UserMarkdown string
	AgentNote    string
	ErrorBlock   string
	Terminate    bool
}

type ToolEffect struct {
	Decision  string
	Reason    string
	Overwrite map[string]any
}

type CaseContext struct {
	NowUnix   int64
	Config    WatchdogConfig
	Session   *SessionHotState
	Baselines BaselineStore
}

func (ctx *CaseContext) Param(caseID, key string, fallback int64) int64 {
	return ctx.Config.ParamInt(caseID+"."+key, fallback)
}

type CaseDef struct {
	ID           string
	Title        string
	Subtitle     string
	AllowProtect bool
	MonitorDesc  string
	ProtectDesc  string
	Options      []CaseOptionSpec

	StatusPill     func(probe ProbeCache, cfg WatchdogConfig) *CaseStatusPill
	OnSessionStart func(ctx *CaseContext, p HookPayload, mode ModuleMode) *HookEffect
	OnPreInvoke    func(ctx *CaseContext, p HookPayload, mode ModuleMode) *HookEffect
	OnTurnMetric   func(ctx *CaseContext, p HookPayload, m GenTurnMetric, mode ModuleMode) *HookEffect
	OnPreTool      func(ctx *CaseContext, p HookPayload, mode ModuleMode) *ToolEffect
}

var BuiltinCases = []CaseDef{
	CaseProRouting,
	CaseColdCompact,
	CaseZeroThinking,
	CaseBlindEdit,
	CaseBackendVariant,
}

func trimUnicodeSpace(s string) string { return strings.TrimFunc(s, unicode.IsSpace) }

func getArg(args map[string]any, keys ...string) any {
	for _, k := range keys {
		if v, ok := args[k]; ok {
			return v
		}
	}
	for ak, av := range args {
		for _, k := range keys {
			if strings.EqualFold(ak, k) {
				return av
			}
		}
	}
	return nil
}

func normalizeArgString(v any) string {
	if v == nil {
		return ""
	}
	s, ok := v.(string)
	if !ok {
		return ""
	}
	s = trimUnicodeSpace(s)
	for len(s) >= 2 {
		if s[0] == '"' && s[len(s)-1] == '"' {
			var unq string
			if json.Unmarshal([]byte(s), &unq) == nil {
				s = trimUnicodeSpace(unq)
				continue
			}
			s = trimUnicodeSpace(s[1 : len(s)-1])
			continue
		}
		if s[0] == '\'' && s[len(s)-1] == '\'' {
			s = trimUnicodeSpace(s[1 : len(s)-1])
			continue
		}
		break
	}
	return s
}

// encodeInjectedSteps enforces strict Antigravity protojson schema compliance:
//   - SessionStart (allowTerminate == false) NEVER emits terminationBehavior
//   - ErrorBlock and UserMarkdown/AgentNote emit independent steps (neither drops the other)
func encodeInjectedSteps(effects []*HookEffect, allowTerminate bool) map[string]any {
	if len(effects) == 0 {
		return map[string]any{}
	}
	var steps []any
	terminate := false
	for _, ef := range effects {
		if ef == nil {
			continue
		}
		if allowTerminate && ef.Terminate {
			terminate = true
		}
		if ef.ErrorBlock != "" {
			steps = append(steps, map[string]any{
				"errorMessage": map[string]any{"userMessage": ef.ErrorBlock},
			})
		}
		if ef.UserMarkdown != "" || ef.AgentNote != "" {
			step := map[string]any{"systemMessage": ef.AgentNote}
			if ef.UserMarkdown != "" {
				step["metadata"] = map[string]any{"user_markdown": ef.UserMarkdown}
			}
			steps = append(steps, map[string]any{"systemMessage": step})
		}
	}
	if len(steps) == 0 && !terminate {
		return map[string]any{}
	}
	res := map[string]any{}
	if len(steps) > 0 {
		res["injectSteps"] = steps
	}
	if allowTerminate && terminate {
		res["terminationBehavior"] = "terminate"
	}
	return res
}

func decisionPriority(d string) int {
	switch d {
	case "deny":
		return 3
	case "force_ask":
		return 2
	case "ask":
		return 1
	default:
		return 0
	}
}

func DispatchHook(p HookPayload) map[string]any {
	switch p.HookEventName {
	case "SessionStart":
		cfg := LoadConfig()
		st := LoadSessionHotState(p.ConversationID)
		ctx := &CaseContext{NowUnix: time.Now().Unix(), Config: cfg, Session: &st}
		var effects []*HookEffect
		for _, c := range BuiltinCases {
			mode := cfg.ModeOf(c.ID)
			if mode != ModeOff && c.OnSessionStart != nil {
				if ef := c.OnSessionStart(ctx, p, mode); ef != nil {
					effects = append(effects, ef)
				}
			}
		}
		return encodeInjectedSteps(effects, false)

	case "PreInvocation":
		if p.InvocationNum != 0 {
			return map[string]any{}
		}
		cfg := LoadConfig()
		st := LoadSessionHotState(p.ConversationID)
		ctx := &CaseContext{NowUnix: time.Now().Unix(), Config: cfg, Session: &st}
		var effects []*HookEffect
		for _, c := range BuiltinCases {
			mode := cfg.ModeOf(c.ID)
			if mode == ModeOff || c.OnPreInvoke == nil {
				continue
			}
			if ef := c.OnPreInvoke(ctx, p, mode); ef != nil {
				effects = append(effects, ef)
				if ef.Terminate {
					break
				}
			}
		}
		return encodeInjectedSteps(effects, true)

	case "PostInvocation":
		return syncConversationTailL0(p, LoadConfig(), false)

	case "PreToolUse":
		allow := map[string]any{"decision": "allow"}
		if p.ToolCall == nil {
			return allow
		}
		cfg := LoadConfig()
		st := LoadSessionHotState(p.ConversationID)
		ctx := &CaseContext{NowUnix: time.Now().Unix(), Config: cfg, Session: &st}

		bestDec := "allow"
		bestReason := ""
		mergedOW := make(map[string]any)

		for _, c := range BuiltinCases {
			mode := cfg.ModeOf(c.ID)
			if mode == ModeOff || c.OnPreTool == nil {
				continue
			}
			dec := c.OnPreTool(ctx, p, mode)
			if dec == nil {
				continue
			}
			if decisionPriority(dec.Decision) > decisionPriority(bestDec) {
				bestDec = dec.Decision
				bestReason = dec.Reason
			}
			if dec.Decision == "allow" {
				for k, v := range dec.Overwrite {
					mergedOW[k] = v
				}
			}
			if bestDec == "deny" {
				break
			}
		}
		out := map[string]any{"decision": bestDec}
		if bestReason != "" && bestDec != "allow" {
			out["reason"] = bestReason
		}
		if bestDec == "allow" && len(mergedOW) > 0 {
			out["overwrite"] = mergedOW
		}
		return out

	case "Stop":
		_ = syncConversationTailL0(p, LoadConfig(), true)
		return map[string]any{}

	default:
		return map[string]any{}
	}
}

func syncConversationTailL0(p HookPayload, cfg WatchdogConfig, quiet bool) map[string]any {
	if p.ConversationID == "" {
		return map[string]any{}
	}
	dbPath := findConversationDBPath(p.TranscriptPath, p.ConversationID)
	if dbPath == "" {
		return map[string]any{}
	}
	info, err := os.Stat(dbPath)
	if err != nil || info.Size() == 0 {
		return map[string]any{}
	}

	st := LoadSessionHotState(p.ConversationID)
	mtNano, totSize := effectiveDBSignature(dbPath, info)
	if st.DBMtimeNano == mtNano && st.DBSize == totSize {
		return map[string]any{}
	}

	wasUninitialized := st.LastGenIdx < 0
	newRows, err := QueryGenMetadataAfter(dbPath, st.LastGenIdx)
	if err != nil {
		// Transient SQLite busy/timeout: do NOT advance DBMtimeNano/DBSize so next hook retries!
		return map[string]any{}
	}
	if len(newRows) == 0 {
		st.DBMtimeNano = mtNano
		st.DBSize = totSize
		SaveSessionHotState(st)
		return map[string]any{}
	}

	now := time.Now().Unix()
	// Fast O(1) disk cache read (~0.1ms) — NEVER runs multi-DB RefreshIncrementalRollup inside a hook!
	baselines := LoadBaselinesFastForHook()
	ctx := &CaseContext{NowUnix: now, Config: cfg, Session: &st, Baselines: baselines}
	var effects []*HookEffect

	for i, r := range newRows {
		// Never consume unseen gen_metadata rows inside quiet Stop hook: leave LastGenIdx untouched
		// so the next PostInvocation evaluates every model turn reliably without losing streak counts.
		if quiet {
			return map[string]any{}
		}
		if r.Idx > st.LastGenIdx {
			st.LastGenIdx = r.Idx
		}
		m, ok := DecodeGenMetadataRow(r.Idx, p.ConversationID, r.Data)
		if !ok {
			continue
		}
		m.TimestampUnix = now

		if st.LastTotalTokens > 16000 && m.TotalIn > 0 && m.TotalIn < st.LastTotalTokens/2 {
			ClearCooldown(p.ConversationID, "cold_measured")
			ClearCooldown(p.ConversationID, "zero_think")
			ClearCooldown(p.ConversationID, "shallow_think")
			ClearCooldown(p.ConversationID, "cold_preflight")
			st.ShallowThinkStreak = 0
		}
		if m.TotalIn > 0 {
			st.LastTotalTokens = m.TotalIn
			st.LastUncachedIn = m.UncachedIn
			st.LastCachedIn = m.CachedIn
		}
		st.LastThinkRatio = m.ThinkRatio
		if m.ModelLabel != "" {
			st.LastModelLabel = m.ModelLabel
		}
		if m.ModelStr != "" {
			st.LastModelStr = m.ModelStr
		}
		st.LastActiveUnix = now

		// When attaching to a pre-existing conversation for the first time (LastGenIdx == -1),
		// fast-forward watermarks across historical rows 0..len-2 (reconstructing ShallowThinkStreak
		// without replaying old alerts or auto-brakes!).
		isHistoricalCatchup := wasUninitialized && i < len(newRows)-1
		if isHistoricalCatchup {
			if cfg.ModeOf("zero_thinking") != ModeOff {
				_, _, _ = AdvanceShallowThinkingStreak(&st, cfg, baselines, m)
			}
			continue
		}
		if m.OutTok <= 0 {
			continue
		}

		terminated := false
		for _, c := range BuiltinCases {
			mode := cfg.ModeOf(c.ID)
			if mode == ModeOff || c.OnTurnMetric == nil {
				continue
			}
			if ef := c.OnTurnMetric(ctx, p, m, mode); ef != nil {
				effects = append(effects, ef)
				if ef.Terminate {
					terminated = true
					break
				}
			}
		}

		for _, cr := range cfg.CustomRules {
			if !cr.Enabled {
				continue
			}
			if hit, val := EvaluateCustomRule(cr, m); hit {
				ck := "custom_" + cr.ID
				if now-GetCooldownUnix(p.ConversationID, ck) > 900 {
					SetCooldownUnix(p.ConversationID, ck, now)
					msg := cr.Message
					if msg == "" {
						msg = tr(ctx.Config,
							fmt.Sprintf("命中自定义规则「%s」（当前值 %.2f）", cr.Name, val),
							fmt.Sprintf("Matched custom rule \"%s\" (value %.2f)", cr.Name, val),
						)
					}
					RecordEvent(WatchdogEvent{
						Module:         "custom_rule",
						Mode:           "monitor",
						Action:         "warn",
						Severity:       "warning",
						ConversationID: p.ConversationID,
						ModelLabel:     m.ModelLabel,
						ModelStr:       m.ModelStr,
						Summary:        fmt.Sprintf("[%s] %s", cr.Name, msg),
						SummaryEn:      fmt.Sprintf("[%s] %s", cr.Name, msg),
						MetricValue:    val,
					})
					effects = append(effects, &HookEffect{
						UserMarkdown: tr(
							ctx.Config,
							fmt.Sprintf("> [!WARNING]\n> **Model Watchdog 自定义监控 [%s]：** %s", cr.Name, msg),
							fmt.Sprintf("> [!WARNING]\n> **Model Watchdog Custom Rule [%s]:** %s", cr.Name, msg),
						),
					})
				}
			}
		}
		if terminated {
			break
		}
	}

	st.DBMtimeNano = mtNano
	st.DBSize = totSize
	SaveSessionHotState(st)
	return encodeInjectedSteps(effects, true)
}

// --- Zero-Compile Custom Declarative Rules & 30-Day Backtester ---

func normalizeRuleMetric(m string) string {
	switch strings.ToLower(strings.TrimSpace(m)) {
	case "think_tokens", "thinking_tokens", "think_tok":
		return "think_tok"
	case "think_ratio", "think_ratio_pct":
		return "think_ratio_pct"
	default:
		return strings.ToLower(strings.TrimSpace(m))
	}
}

func normalizeRuleOperator(op string) string {
	switch strings.ToLower(strings.TrimSpace(op)) {
	case "eq", "==", "=":
		return "=="
	case "ne", "neq", "!=":
		return "!="
	case "lt", "<":
		return "<"
	case "lte", "le", "<=":
		return "<="
	case "gt", ">":
		return ">"
	case "gte", "ge", ">=":
		return ">="
	default:
		return strings.ToLower(strings.TrimSpace(op))
	}
}

func EvaluateCustomRule(rule CustomRule, t GenTurnMetric) (bool, float64) {
	if t.OutTok < rule.MinOutTok {
		return false, 0
	}
	if rule.ModelFilter != "" {
		flt := strings.ToLower(strings.TrimSpace(rule.ModelFilter))
		hay := strings.ToLower(t.ModelLabel + " " + t.ModelStr)
		if !strings.Contains(hay, flt) {
			return false, 0
		}
	}
	metric := normalizeRuleMetric(rule.Metric)
	op := normalizeRuleOperator(rule.Operator)
	if metric == "model_str" {
		pat := strings.ToLower(strings.TrimSpace(rule.TextPattern))
		if pat == "" {
			return false, 0
		}
		target := strings.ToLower(t.ModelStr)
		switch op {
		case "not_contains":
			return !strings.Contains(target, pat), 0
		case "==":
			return target == pat, 0
		case "!=":
			return target != pat, 0
		default:
			return strings.Contains(target, pat), 0
		}
	}

	if math.IsNaN(rule.Threshold) || math.IsInf(rule.Threshold, 0) {
		return false, 0
	}

	var val float64
	switch metric {
	case "think_ratio_pct":
		val = t.ThinkRatio * 100.0
	case "think_tok":
		val = float64(t.ThinkTok)
	case "uncached_in":
		val = float64(t.UncachedIn)
	case "ttft_sec":
		val = t.TTFTSec
	case "decode_tps":
		val = t.DecodeTokPerSec
	default:
		return false, 0
	}

	switch op {
	case "==":
		return val == rule.Threshold, val
	case "!=":
		return val != rule.Threshold, val
	case "<":
		return val < rule.Threshold, val
	case "<=":
		return val <= rule.Threshold, val
	case ">":
		return val > rule.Threshold, val
	case ">=":
		return val >= rule.Threshold, val
	default:
		return false, val
	}
}

type BacktestResult struct {
	Rule         CustomRule      `json:"rule"`
	WindowDays   int             `json:"windowDays"`
	TotalChecked int             `json:"totalChecked"`
	MatchedCount int             `json:"matchedCount"`
	MatchRatePct float64         `json:"matchRatePct"`
	Samples      []GenTurnMetric `json:"samples"`
}

func BacktestCustomRule(rule CustomRule, days int, turns []GenTurnMetric) BacktestResult {
	if days <= 0 {
		days = 30
	}
	if turns == nil {
		turns, _, _, _ = RefreshIncrementalRollup("")
	}
	cutoff := time.Now().Unix() - int64(days)*86400
	res := BacktestResult{Rule: rule, WindowDays: days, Samples: []GenTurnMetric{}}
	for i := len(turns) - 1; i >= 0; i-- {
		t := turns[i]
		if t.TimestampUnix < cutoff || t.OutTok <= 0 {
			continue
		}
		res.TotalChecked++
		if hit, _ := EvaluateCustomRule(rule, t); hit {
			res.MatchedCount++
			if len(res.Samples) < 15 {
				res.Samples = append(res.Samples, t)
			}
		}
	}
	if res.TotalChecked > 0 {
		res.MatchRatePct = float64(res.MatchedCount) / float64(res.TotalChecked) * 100.0
	}
	return res
}
