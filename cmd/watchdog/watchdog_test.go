package main

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"fmt"
	"go/parser"
	"go/token"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"google.golang.org/protobuf/encoding/protowire"
)

func setupIsolatedEnv(t *testing.T) string {
	t.Helper()
	tmp := t.TempDir()
	prev := overrideDataDir
	overrideDataDir = filepath.Join(tmp, "plugin_data")
	t.Cleanup(func() {
		overrideDataDir = prev
	})
	return tmp
}

func TestZeroExecImportsInProductionCode(t *testing.T) {
	entries, err := os.ReadDir(".")
	if err != nil {
		t.Fatalf("readdir: %v", err)
	}
	fset := token.NewFileSet()
	checked := 0
	for _, e := range entries {
		name := e.Name()
		if e.IsDir() || !strings.HasSuffix(name, ".go") || strings.HasSuffix(name, "_test.go") {
			continue
		}
		f, err := parser.ParseFile(fset, name, nil, parser.ImportsOnly)
		if err != nil {
			t.Fatalf("parse %s: %v", name, err)
		}
		for _, imp := range f.Imports {
			val, _ := strconv.Unquote(imp.Path.Value)
			if val == "os/exec" {
				t.Fatalf("PROCESS LEAK VIOLATION: production file %s imports os/exec!", name)
			}
		}
		checked++
	}
	if checked < 10 {
		t.Fatalf("expected modular case_*.go + parent_watch_*.go files (>=10 production files), checked %d", checked)
	}
}

func TestSQLiteReadOnlyURIWindowsAndSpecialChars(t *testing.T) {
	u := formatSQLiteFileURI(`C:\Users\张三 #1\conversations\abc.db`, 400, false)
	if !strings.HasPrefix(u, "file:///C:/Users/") || !strings.Contains(u, "mode=ro") || !strings.Contains(u, "query_only(1)") {
		t.Fatalf("unexpected Windows drive sqlite URI: %s", u)
	}
	if strings.Contains(u, "#1") {
		t.Fatalf("hash '#' in path was not percent-encoded in URI: %s", u)
	}
	unc := formatSQLiteFileURI(`\\fileserver\share\ag\conv.db`, 400, false)
	if !strings.HasPrefix(unc, "file://fileserver/share/ag/conv.db?") {
		t.Fatalf("unexpected Windows UNC sqlite URI: %s", unc)
	}
}

func TestDefaultConfigLegacyMigrationAndFileRuleOverlay(t *testing.T) {
	tmp := setupIsolatedEnv(t)
	cfg := LoadConfig()
	for _, c := range BuiltinCases {
		if cfg.ModeOf(c.ID) != ModeMonitor {
			t.Fatalf("case %s must default to monitor mode, got %q", c.ID, cfg.ModeOf(c.ID))
		}
	}

	// 1. Verify v1.0/v1.1 camelCase JSON migrates transparently into Modes & Params maps
	legacyJSON := `{
		"proRoutingMode": "protect",
		"compactAdvisorMode": "protect",
		"coldContextThresholdTokens": 100000,
		"coldIdleMinutes": 60
	}`
	atomicWriteFile(configPath(), []byte(legacyJSON))
	migrated := LoadConfig()
	if migrated.ModeOf("pro_routing") != ModeProtect || migrated.ModeOf("cold_compact") != ModeProtect {
		t.Fatalf("legacy modes did not migrate: %+v", migrated.Modes)
	}
	if migrated.ParamInt("cold_compact.threshold_tokens", 0) != 100000 || migrated.ParamInt("cold_compact.idle_minutes", 0) != 60 {
		t.Fatalf("legacy params did not migrate: %+v", migrated.Params)
	}

	// 2. Verify ParamInt preserves an explicit 0 value instead of reverting to fallback
	migrated.SetParamInt("cold_compact.idle_minutes", 0)
	if got := migrated.ParamInt("cold_compact.idle_minutes", 30); got != 0 {
		t.Fatalf("ParamInt should preserve explicit 0, got %d", got)
	}

	// 3. Verify rules.d/*.json overlays dynamically without baking into watchdog_config.json on SaveConfig
	rulesDir := filepath.Join(tmp, "plugin_data", "rules.d")
	_ = os.MkdirAll(rulesDir, 0o755)
	rulePath := filepath.Join(rulesDir, "disk_rule.json")
	_ = os.WriteFile(rulePath, []byte(`{"id":"disk_r1","name":"Disk Rule","enabled":true,"metric":"think_ratio_pct","operator":"<","threshold":10}`), 0o644)

	withFile := LoadConfig()
	if len(withFile.CustomRules) != 1 || withFile.CustomRules[0].Source != "file" || !withFile.CustomRules[0].Enabled {
		t.Fatalf("expected overlaid file rule, got %+v", withFile.CustomRules)
	}
	// Pause file rule via Enabled=false (matching UI toggle) and SaveConfig
	withFile.CustomRules[0].Enabled = false
	SaveConfig(withFile)
	rawSaved, _ := os.ReadFile(configPath())
	if strings.Contains(string(rawSaved), `"Disk Rule"`) {
		t.Fatalf("file-backed rule must NOT be baked into watchdog_config.json: %s", string(rawSaved))
	}
	reloaded := LoadConfig()
	if len(reloaded.CustomRules) != 1 || reloaded.CustomRules[0].Enabled {
		t.Fatalf("expected paused file rule after reload, got %+v", reloaded.CustomRules)
	}
	_ = os.Remove(rulePath)
	if afterDelete := LoadConfig(); len(afterDelete.CustomRules) != 0 {
		t.Fatalf("deleting rules.d file must immediately remove rule, got %+v", afterDelete.CustomRules)
	}
}

func TestTieredZeroThinkingStrictVsAdaptiveSubagent(t *testing.T) {
	bs := BaselineStore{
		SchemaHealthy: true,
		Models: map[string]ModelBaseline{
			"gemini-4-carbon": {ModelKey: "gemini-4-carbon", SampleCount: 50, MedThinkRatio: 0.35},
		},
	}

	neonHighMain := GenTurnMetric{ModelLabel: "Gemini Neon (High)", ModelStr: "gemini-4-neon", OutTok: 400, ThinkTok: 0, SchemaConsistent: true}
	if got := ClassifyThinkingExpectation(neonHighMain, bs); got != "strict" {
		t.Fatalf("Neon High main chat must be strict, got %q", got)
	}

	neonHighResearch := neonHighMain
	neonHighResearch.SubagentType = "research"
	neonHighResearch.IsSubagent = true
	if got := ClassifyThinkingExpectation(neonHighResearch, bs); got != "adaptive" {
		t.Fatalf("read-only research subagent must be adaptive, got %q", got)
	}

	carbonMed := GenTurnMetric{ModelLabel: "Gemini Carbon (Medium)", ModelStr: "gemini-4-carbon", SubagentType: "research", OutTok: 8640, ThinkTok: 0, SchemaConsistent: true}
	if got := ClassifyThinkingExpectation(carbonMed, bs); got != "adaptive" {
		t.Fatalf("Carbon Medium must be adaptive, got %q", got)
	}

	setupIsolatedEnv(t)
	ctx := &CaseContext{NowUnix: time.Now().Unix(), Config: DefaultConfig(), Baselines: bs}
	efAdaptive := zeroThinkingOnTurnMetric(ctx, HookPayload{ConversationID: "sub-1"}, carbonMed, ModeProtect)
	if efAdaptive != nil && efAdaptive.Terminate {
		t.Fatalf("adaptive tier must NEVER trigger auto-brake Terminate")
	}
	efStrict := zeroThinkingOnTurnMetric(ctx, HookPayload{ConversationID: "main-1"}, neonHighMain, ModeProtect)
	if efStrict == nil || !efStrict.Terminate || !strings.Contains(efStrict.AgentNote, "[model-watchdog]") {
		t.Fatalf("strict High/XHigh tier in Protect mode MUST trigger auto-brake Terminate with AgentNote, got %+v", efStrict)
	}
}

func encodeSyntheticGenMetadataBlob(modelStr string, inTok, outTok, thinkTok, visTok uint64) []byte {
	var u []byte
	u = protowire.AppendTag(u, 2, protowire.VarintType)
	u = protowire.AppendVarint(u, inTok)
	u = protowire.AppendTag(u, 3, protowire.VarintType)
	u = protowire.AppendVarint(u, outTok)
	u = protowire.AppendTag(u, 9, protowire.VarintType)
	u = protowire.AppendVarint(u, thinkTok)
	u = protowire.AppendTag(u, 10, protowire.VarintType)
	u = protowire.AppendVarint(u, visTok)

	var inner []byte
	inner = protowire.AppendTag(inner, 4, protowire.BytesType)
	inner = protowire.AppendBytes(inner, u)
	inner = protowire.AppendTag(inner, 19, protowire.BytesType)
	inner = protowire.AppendString(inner, modelStr)

	var outer []byte
	outer = protowire.AppendTag(outer, 1, protowire.BytesType)
	outer = protowire.AppendBytes(outer, inner)
	return outer
}

func TestHistoricalCatchupDoesNotAutoBrakeFirstHookAttach(t *testing.T) {
	tmp := setupIsolatedEnv(t)
	convDir := filepath.Join(tmp, "convs")
	_ = os.MkdirAll(convDir, 0o755)
	t.Setenv("WATCHDOG_CONV_DIR", convDir)

	convID := "conv-history-fastforward"
	dbPath := filepath.Join(convDir, convID+".db")
	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	_, _ = db.Exec(`CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB);`)
	// Insert 3 historical strict 0-thinking rows BEFORE Watchdog ever saw this conversation (LastGenIdx == -1)
	for i := 0; i < 3; i++ {
		blob := encodeSyntheticGenMetadataBlob("gemini-4-neon", 10000, 500, 0, 500)
		_, _ = db.Exec(`INSERT INTO gen_metadata (idx, data) VALUES (?, ?);`, i, blob)
	}
	_ = db.Close()

	transcript := filepath.Join(tmp, "transcript.jsonl")
	_ = os.WriteFile(transcript, []byte(`{"step_index":1,"type":"PLANNER_RESPONSE","model":"gemini-4-neon","model_label":"Gemini Neon (High)"}`+"\n"), 0o644)

	cfg := LoadConfig()
	cfg.SetMode("zero_thinking", ModeProtect)
	SaveConfig(cfg)

	// 1st PostInvocation on existing DB (LastGenIdx == -1): evaluates ONLY latest row (idx=2) — Wait:
	// idx 0 and idx 1 MUST be fast-forwarded over, while idx 2 IS the just-completed turn!
	// Let's insert a healthy latest row idx=3 so historical rows 0..2 are strictly prior history!
	db2, _ := sql.Open("sqlite", dbPath)
	healthyBlob := encodeSyntheticGenMetadataBlob("gemini-4-neon", 12000, 500, 200, 300)
	_, _ = db2.Exec(`INSERT INTO gen_metadata (idx, data) VALUES (?, ?);`, 3, healthyBlob)
	_ = db2.Close()

	res := DispatchHook(HookPayload{
		HookEventName:  "PostInvocation",
		ConversationID: convID,
		TranscriptPath: transcript,
	})
	if res["terminationBehavior"] == "terminate" {
		t.Fatalf("historical 0-thinking rows 0..2 must NOT retroactively terminate current healthy turn idx=3: %v", res)
	}
}

func TestProRoutingMonitorVsProtectAndRetirementLifecycle(t *testing.T) {
	tmp := setupIsolatedEnv(t)

	saveProbeCache(ProbeCache{
		CheckedAt:  time.Now().Unix(),
		ProTarget:  "gemini-helium-tiered-xhigh",
		BugActive:  true,
		ProbeKnown: true,
		DisplayByModelID: map[string]string{
			"gemini-4-neon": "Gemini Neon (High)",
		},
	})

	parentTranscript := filepath.Join(tmp, "parent.jsonl")
	_ = os.WriteFile(parentTranscript, []byte(`{"step_index":1,"type":"PLANNER_RESPONSE","model":"gemini-4-neon"}`+"\n"), 0o644)

	subagentCall := HookPayload{
		HookEventName:  "PreToolUse",
		ConversationID: "conv-pro-test",
		TranscriptPath: parentTranscript,
		ToolCall: &ToolCall{
			Name: "invoke_subagent",
			Args: map[string]any{"TypeName": "self", "Model": "pro"},
		},
	}

	resMonitor := DispatchHook(subagentCall)
	if resMonitor["decision"] != "allow" {
		t.Fatalf("monitor mode should allow untouched, got %v", resMonitor)
	}
	if _, hasOW := resMonitor["overwrite"]; hasOW {
		t.Fatalf("monitor mode must NOT overwrite tool args, got %v", resMonitor)
	}

	cfg := LoadConfig()
	cfg.SetMode("pro_routing", ModeProtect)
	SaveConfig(cfg)

	resProtect := DispatchHook(subagentCall)
	ow, _ := resProtect["overwrite"].(map[string]any)
	if resProtect["decision"] != "allow" || ow["Model"] != "inherit" {
		t.Fatalf("protect mode expected overwrite Model=inherit, got %v", resProtect)
	}

	saveProbeCache(ProbeCache{
		CheckedAt:      time.Now().Unix(),
		ProTarget:      "gemini-5-neon-ultra",
		BugActive:      false,
		ProbeKnown:     true,
		CleanSince:     time.Now().Unix() - 8*86400,
		RetireNotified: false,
	})
	resDisarmed := DispatchHook(subagentCall)
	if _, hasOW := resDisarmed["overwrite"]; hasOW {
		t.Fatalf("auto-disarmed guard should pass through untouched, got %v", resDisarmed)
	}
	sessHook := HookPayload{HookEventName: "SessionStart", ConversationID: "s1"}
	if _, has := DispatchHook(sessHook)["injectSteps"]; !has {
		t.Fatalf("expected one-time retirement notice after 8 clean days")
	}
	if _, has := DispatchHook(sessHook)["injectSteps"]; has {
		t.Fatalf("retirement notice MUST NOT nag a second time if ignored!")
	}
}

func TestColdContextCompactMonitorVsProtectWithRetryBypass(t *testing.T) {
	setupIsolatedEnv(t)
	convID := "conv-cold-120k"

	st := LoadSessionHotState(convID)
	st.LastTotalTokens = 120000
	st.LastActiveUnix = time.Now().Unix() - 7200
	SaveSessionHotState(st)

	preReq := HookPayload{
		HookEventName:  "PreInvocation",
		ConversationID: convID,
		InvocationNum:  0,
	}

	midTurn := preReq
	midTurn.InvocationNum = 2
	if out := DispatchHook(midTurn); len(out) != 0 {
		t.Fatalf("mid-turn PreInvocation must short-circuit to {}, got %v", out)
	}

	if outMon := DispatchHook(preReq); outMon["terminationBehavior"] == "terminate" {
		t.Fatalf("monitor mode must NEVER terminate user turn: %v", outMon)
	}

	cfg := LoadConfig()
	cfg.SetMode("cold_compact", ModeProtect)
	SaveConfig(cfg)

	if outPause := DispatchHook(preReq); outPause["terminationBehavior"] != "terminate" {
		t.Fatalf("protect mode 1st cold send should soft-pause, got %v", outPause)
	}
	if outRetry := DispatchHook(preReq); outRetry["terminationBehavior"] == "terminate" {
		t.Fatalf("protect mode immediate retry MUST bypass soft-pause, got %v", outRetry)
	}
}

func TestParallelFileTrackingNoLostUpdates(t *testing.T) {
	setupIsolatedEnv(t)
	convID := "conv-parallel-race"
	var wg sync.WaitGroup
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			MarkFileSeen(convID, fmt.Sprintf("/workspace/pkg/file_%02d.go", idx))
			SetCooldownUnix(convID, fmt.Sprintf("rule_%02d", idx), int64(1000+idx))
		}(i)
	}
	wg.Wait()

	for i := 0; i < 20; i++ {
		if !HasSeenFile(convID, fmt.Sprintf("/workspace/pkg/file_%02d.go", i)) {
			t.Fatalf("lost parallel seen-file update %d", i)
		}
		if got := GetCooldownUnix(convID, fmt.Sprintf("rule_%02d", i)); got != int64(1000+i) {
			t.Fatalf("lost parallel cooldown update %d: got %d", i, got)
		}
	}
}

func TestBlindEditMonitorVsProtectDoesNotPreMarkBeforeAsk(t *testing.T) {
	tmp := setupIsolatedEnv(t)
	bigFile := filepath.Join(tmp, "big.go")
	_ = os.WriteFile(bigFile, bytes.Repeat([]byte("// line of code\n"), 300), 0o644)

	editCall := HookPayload{
		HookEventName:  "PreToolUse",
		ConversationID: "conv-blind-1",
		ToolCall:       &ToolCall{Name: "edit_file", Args: map[string]any{"Path": bigFile}},
	}

	if resMon := DispatchHook(editCall); resMon["decision"] != "allow" {
		t.Fatalf("monitor mode should allow blind edit, got %v", resMon)
	}

	cfg := LoadConfig()
	cfg.SetMode("blind_edit", ModeProtect)
	SaveConfig(cfg)

	editCall2 := editCall
	editCall2.ConversationID = "conv-blind-2"
	if resAsk := DispatchHook(editCall2); resAsk["decision"] != "ask" {
		t.Fatalf("protect mode should ask before blind editing unread large file, got %v", resAsk)
	}
	// If user cancels the ask prompt and the agent retries edit_file WITHOUT reading, it MUST ask again!
	if resAskAgain := DispatchHook(editCall2); resAskAgain["decision"] != "ask" {
		t.Fatalf("protect mode must NOT mark file seen before ask is approved; second unread edit must still ask, got %v", resAskAgain)
	}

	readCall := HookPayload{
		HookEventName:  "PreToolUse",
		ConversationID: "conv-blind-3",
		ToolCall:       &ToolCall{Name: "view_code_item", Args: map[string]any{"File": bigFile}},
	}
	_ = DispatchHook(readCall)
	editCall3 := editCall
	editCall3.ConversationID = "conv-blind-3"
	if resAfterRead := DispatchHook(editCall3); resAfterRead["decision"] != "allow" {
		t.Fatalf("protect mode must allow edit_file after view_code_item read File, got %v", resAfterRead)
	}
}

func TestBackendVariantAndCustomRuleBacktest(t *testing.T) {
	mm, note := DetectBackendVariantMismatch("Gemini Neon (XHigh)", "gemini-4-neon-s")
	if !mm || !strings.Contains(note, "neon-s") {
		t.Fatalf("expected gemini-4-neon-s silent variant to be caught, got mm=%v note=%q", mm, note)
	}
	if mm2, _ := DetectBackendVariantMismatch("Gemini Neon (High)", "gemini-4-neon"); mm2 {
		t.Fatalf("normal Gemini Neon (High) -> gemini-4-neon must not trigger mismatch")
	}

	now := time.Now().Unix()
	turns := []GenTurnMetric{
		{TimestampUnix: now - 3600, ModelLabel: "Gemini Neon (High)", ModelStr: "gemini-4-neon", OutTok: 500, ThinkTok: 250, ThinkRatio: 0.50},
		{TimestampUnix: now - 1800, ModelLabel: "Gemini Neon (High)", ModelStr: "gemini-4-neon", OutTok: 600, ThinkTok: 30, ThinkRatio: 0.05},
	}
	rule := CustomRule{
		ID: "r1", Name: "Low Think", Enabled: true,
		Metric: "think_ratio_pct", Operator: "<", Threshold: 15, MinOutTok: 100, ModelFilter: "neon",
	}
	bt := BacktestCustomRule(rule, 30, turns)
	if bt.TotalChecked != 2 || bt.MatchedCount != 1 {
		t.Fatalf("expected 1/2 backtest match, got %+v", bt)
	}
}

func TestModerncSQLiteReadsRealLocalDBs(t *testing.T) {
	dirs := discoverConversationDirs("")
	if len(dirs) == 0 {
		t.Skip("no local conversations dir to cross-check")
	}
	entries, err := os.ReadDir(dirs[0])
	if err != nil {
		t.Skip("cannot read conversations dir")
	}
	checkedDBs := 0
	totalRows := 0
	consistentRows := 0
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".db") {
			continue
		}
		p := filepath.Join(dirs[0], e.Name())
		rows, err := QueryGenMetadataAfter(p, -1)
		if err != nil {
			continue
		}
		for _, r := range rows {
			if m, ok := DecodeGenMetadataRow(r.Idx, "test", r.Data); ok {
				totalRows++
				if m.SchemaConsistent {
					consistentRows++
				}
			}
		}
		checkedDBs++
		if checkedDBs >= 12 {
			break
		}
	}
	if totalRows > 0 {
		rate := float64(consistentRows) / float64(totalRows)
		if rate < 0.90 {
			t.Fatalf("schema consistency below 90%% (%d/%d = %.1f%%)", consistentRows, totalRows, rate*100)
		}
	}
}

func buildTestWatchdogBinary(t *testing.T, tmp string) string {
	t.Helper()
	binPath := filepath.Join(tmp, "watchdog-test-bin")
	buildCmd := exec.Command("go", "build", "-o", binPath, ".")
	if out, err := buildCmd.CombinedOutput(); err != nil {
		t.Fatalf("go build failed: %v\n%s", err, string(out))
	}
	return binPath
}

func TestHookExitsImmediatelyOnNonClosedStdinPipe(t *testing.T) {
	tmp := setupIsolatedEnv(t)
	binPath := buildTestWatchdogBinary(t, tmp)

	pr, pw, err := os.Pipe()
	if err != nil {
		t.Fatalf("os.Pipe: %v", err)
	}
	defer pr.Close()
	defer pw.Close()

	var outBuf bytes.Buffer
	cmd := exec.Command(binPath, "hook")
	cmd.Stdin = pr
	cmd.Stdout = &outBuf
	cmd.Env = append(os.Environ(), "PLUGIN_DATA="+filepath.Join(tmp, "pd"))

	if err := cmd.Start(); err != nil {
		t.Fatalf("start hook: %v", err)
	}
	_ = pr.Close()

	_, _ = pw.Write([]byte("\xef\xbb\xbf" + `{"hookEventName":"PreInvocation","conversationId":"pipe-test","invocationNum":1}`))

	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()

	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("hook exited with error: %v", err)
		}
		if strings.TrimSpace(outBuf.String()) != "{}" {
			t.Fatalf("expected '{}', got %q", outBuf.String())
		}
	case <-time.After(1500 * time.Millisecond):
		_ = cmd.Process.Kill()
		t.Fatalf("PROCESS LEAK: hook hung waiting for stdin EOF when write pipe remained open!")
	}
}

func TestHookHardWatchdogExitsCleanlyOnHungPipe(t *testing.T) {
	tmp := setupIsolatedEnv(t)
	binPath := buildTestWatchdogBinary(t, tmp)

	pr, pw, err := os.Pipe()
	if err != nil {
		t.Fatalf("os.Pipe: %v", err)
	}
	defer pr.Close()
	defer pw.Close()

	var outBuf bytes.Buffer
	cmd := exec.Command(binPath, "hook")
	cmd.Stdin = pr
	cmd.Stdout = &outBuf
	cmd.Env = append(os.Environ(), "WATCHDOG_HOOK_TIMEOUT_MS=180", "PLUGIN_DATA="+filepath.Join(tmp, "pd"))

	if err := cmd.Start(); err != nil {
		t.Fatalf("start hook: %v", err)
	}
	_ = pr.Close()

	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()

	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("watchdog exit error: %v", err)
		}
		if strings.TrimSpace(outBuf.String()) != "{}" {
			t.Fatalf("expected fail-open '{}', got %q", outBuf.String())
		}
	case <-time.After(1500 * time.Millisecond):
		_ = cmd.Process.Kill()
		t.Fatalf("PROCESS LEAK: hard watchdog timer failed to self-terminate hung hook!")
	}
}

func TestMCPStdioProtocolAndZeroLeakExitOnStdinEOF(t *testing.T) {
	tmp := setupIsolatedEnv(t)
	binPath := buildTestWatchdogBinary(t, tmp)

	emptyConv := filepath.Join(tmp, "empty_convs")
	_ = os.MkdirAll(emptyConv, 0o755)

	cmd := exec.Command(binPath, "mcp", "--data-dir="+filepath.Join(tmp, "mcp_data"))
	cmd.Env = append(os.Environ(), "WATCHDOG_CONV_DIR="+emptyConv)
	stdinPipe, err := cmd.StdinPipe()
	if err != nil {
		t.Fatalf("StdinPipe: %v", err)
	}
	var stdoutBuf bytes.Buffer
	cmd.Stdout = &stdoutBuf

	if err := cmd.Start(); err != nil {
		t.Fatalf("start mcp: %v", err)
	}

	reqs := []string{
		`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05"}}`,
		`{"jsonrpc":"2.0","method":"notifications/initialized"}`,
		`{"jsonrpc":"2.0","id":2,"method":"resources/list"}`,
		`{"jsonrpc":"2.0","id":3,"method":"resources/read","params":{"uri":"ui://watchdog/app.html"}}`,
		`{"jsonrpc":"2.0","id":4,"method":"tools/list"}`,
		`{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"open_watchdog","arguments":{}}}`,
		`{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"app_get_dashboard","arguments":{"forceRefresh":false}}}`,
	}
	for _, r := range reqs {
		_, _ = stdinPipe.Write([]byte(r + "\n"))
	}
	_ = stdinPipe.Close()

	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()

	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("mcp server exited with non-zero error on stdin EOF: %v", err)
		}
	case <-time.After(2000 * time.Millisecond):
		_ = cmd.Process.Kill()
		t.Fatalf("PROCESS LEAK DETECTED: mcp server did not exit promptly after stdin EOF!")
	}

	lines := strings.Split(strings.TrimSpace(stdoutBuf.String()), "\n")
	if len(lines) != 6 {
		t.Fatalf("expected 6 JSON-RPC responses (notifications emit none), got %d:\n%s", len(lines), stdoutBuf.String())
	}
	joined := stdoutBuf.String()
	if !strings.Contains(joined, "text/html;profile=mcp-app") || !strings.Contains(joined, `"scrollable":true`) {
		t.Fatalf("resources/read missing MCP App MIME type or scrollable meta")
	}
	if !strings.Contains(joined, "aux_pane") || !strings.Contains(joined, "global") {
		t.Fatalf("tools/list missing Antigravity UI entrypoints")
	}
	if !strings.Contains(joined, `"readOnlyHint":true`) || !strings.Contains(joined, `"destructiveHint":false`) {
		t.Fatalf("tools/list missing readOnlyHint/destructiveHint annotations for v2.43+ Auto-mode approval")
	}
	if !strings.Contains(joined, `"lazyLoad":true`) {
		t.Fatalf("open_watchdog should return compact <1KiB lazyLoad envelope")
	}
}

func TestCustomRuleNotEqualAndNonNullDashboardArrays(t *testing.T) {
	tmp := setupIsolatedEnv(t)
	_ = os.WriteFile(filepath.Join(tmp, "watchdog_events.jsonl"), []byte("\n"), 0o644)

	rule := CustomRule{
		ID:          "ne-rule",
		Name:        "Not Carbon",
		Enabled:     true,
		Metric:      "model_str",
		Operator:    "!=",
		TextPattern: "gemini-4-carbon",
		MinOutTok:   10,
	}
	if hit, _ := EvaluateCustomRule(rule, GenTurnMetric{ModelStr: "gemini-4-carbon", OutTok: 50}); hit {
		t.Fatalf("operator != must return false when model_str equals pattern")
	}
	if hit, _ := EvaluateCustomRule(rule, GenTurnMetric{ModelStr: "gemini-4-neon-s", OutTok: 50}); !hit {
		t.Fatalf("operator != must return true when model_str differs from pattern")
	}

	t.Setenv("WATCHDOG_CONV_DIR", filepath.Join(tmp, "empty-convs"))
	snap := BuildDashboardSnapshot(false)
	raw, err := json.Marshal(snap)
	if err != nil {
		t.Fatalf("marshal snapshot: %v", err)
	}
	js := string(raw)
	for _, field := range []string{`"events":[]`, `"sessions":[]`, `"routePairs":[]`, `"customRules":[]`} {
		if !strings.Contains(js, field) {
			t.Fatalf("expected non-null empty array %s in snapshot JSON, got: %s", field, js)
		}
	}
}

func TestBacktestAliasesAndExtraThinkingTierLabels(t *testing.T) {
	if got := ClassifyThinkingExpectation(GenTurnMetric{ModelLabel: "Gemini Helium (Extra)", ModelStr: "gemini-helium-extra"}, BaselineStore{}); got != "strict" {
		t.Fatalf("expected Extra thinking tier to classify as strict, got %q", got)
	}
	if got := ClassifyThinkingExpectation(GenTurnMetric{ModelLabel: "Gemini Neon (Max)", ModelStr: "gemini-4-neon-max"}, BaselineStore{}); got != "strict" {
		t.Fatalf("expected Max thinking tier to classify as strict, got %q", got)
	}
	for _, nonThinking := range []GenTurnMetric{
		{ModelLabel: "Qwen Max", ModelStr: "qwen-max"},
		{ModelLabel: "Qwen 2.5 Max", ModelStr: "qwen-max-2025-01-25"},
		{ModelLabel: "Custom Extra Lite", ModelStr: "custom-extra-lite"},
	} {
		if got := ClassifyThinkingExpectation(nonThinking, BaselineStore{}); got != "none" {
			t.Fatalf("expected non-reasoning BYOK model %+v to classify as none, got %q", nonThinking, got)
		}
	}

	nanRule := CustomRule{
		ID:        "nan-guard",
		Enabled:   true,
		Metric:    "think_tokens",
		Operator:  "ne",
		Threshold: math.NaN(),
		MinOutTok: 1,
	}
	if hit, _ := EvaluateCustomRule(nanRule, GenTurnMetric{OutTok: 120, ThinkTok: 0}); hit {
		t.Fatalf("expected NaN threshold never to match")
	}

	aliasRule := CustomRule{
		ID:        "alias-zero-think",
		Enabled:   true,
		Metric:    "think_tokens",
		Operator:  "eq",
		Threshold: 0,
		MinOutTok: 32,
	}
	if hit, _ := EvaluateCustomRule(aliasRule, GenTurnMetric{OutTok: 120, ThinkTok: 0}); !hit {
		t.Fatalf("expected metric=think_tokens op=eq to match 0-thinking turn")
	}
	if hit, _ := EvaluateCustomRule(aliasRule, GenTurnMetric{OutTok: 120, ThinkTok: 45}); hit {
		t.Fatalf("expected metric=think_tokens op=eq not to match non-zero thinking turn")
	}
}
