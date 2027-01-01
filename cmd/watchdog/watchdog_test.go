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

func encodeSyntheticExecutorConfigBlob(includeField30 bool, maxParallel uint64) []byte {
	var f3 []byte
	f3 = protowire.AppendTag(f3, 1, protowire.VarintType)
	f3 = protowire.AppendVarint(f3, 0)
	f3 = protowire.AppendTag(f3, 20, protowire.VarintType)
	f3 = protowire.AppendVarint(f3, 10)
	if includeField30 {
		f3 = protowire.AppendTag(f3, 30, protowire.VarintType)
		f3 = protowire.AppendVarint(f3, maxParallel)
	}

	var f10 []byte
	f10 = protowire.AppendTag(f10, 3, protowire.BytesType)
	f10 = protowire.AppendBytes(f10, f3)

	var outer []byte
	outer = protowire.AppendTag(outer, 10, protowire.BytesType)
	outer = protowire.AppendBytes(outer, f10)
	return outer
}

func TestShallowThinkingLoopStreakAndXHighGuidance(t *testing.T) {
	setupIsolatedEnv(t)
	bs := BaselineStore{SchemaHealthy: true}
	cfg := DefaultConfig()
	st := SessionHotState{ConversationID: "conv-shallow-xhigh"}
	ctx := &CaseContext{NowUnix: time.Now().Unix(), Config: cfg, Session: &st, Baselines: bs}
	payload := HookPayload{ConversationID: st.ConversationID}

	shallowTurn := GenTurnMetric{
		ConversationID:   st.ConversationID,
		ModelLabel:       "Gemini Neon (XHigh)",
		ModelStr:         "gemini-4-neon-xhigh",
		OutTok:           600,
		ThinkTok:         45,
		ThinkRatio:       45.0 / 600.0,
		SchemaConsistent: true,
	}

	// Steps 1..3 (default shallow_streak=4) must NOT fire yet
	for step := 1; step <= 3; step++ {
		if ef := zeroThinkingOnTurnMetric(ctx, payload, shallowTurn, ModeProtect); ef != nil {
			t.Fatalf("step %d (<4 streak) must not fire early, got %+v", step, ef)
		}
	}
	// If a healthy deep-thinking turn arrives, streak MUST reset to 0!
	healthyTurn := shallowTurn
	healthyTurn.ThinkTok = 420
	healthyTurn.ThinkRatio = 420.0 / 600.0
	if ef := zeroThinkingOnTurnMetric(ctx, payload, healthyTurn, ModeProtect); ef != nil || st.ShallowThinkStreak != 0 {
		t.Fatalf("healthy deep-thinking turn must reset ShallowThinkStreak to 0, got streak=%d ef=%+v", st.ShallowThinkStreak, ef)
	}

	// Now 4 consecutive shallow turns -> must auto-brake in Protect mode with XHigh thinkingLevel:100 guidance
	var hitEf *HookEffect
	for step := 1; step <= 4; step++ {
		hitEf = zeroThinkingOnTurnMetric(ctx, payload, shallowTurn, ModeProtect)
	}
	if hitEf == nil || !hitEf.Terminate {
		t.Fatalf("4th consecutive shallow XHigh turn in Protect mode must pause execution, got %+v", hitEf)
	}
	if !strings.Contains(hitEf.UserMarkdown, "thinkingLevel: 100") || !strings.Contains(hitEf.UserMarkdown, "High") {
		t.Fatalf("expected XHigh shallow-loop guidance mentioning thinkingLevel: 100 and High fallback, got %q", hitEf.UserMarkdown)
	}
	if st.ShallowThinkStreak != 0 {
		t.Fatalf("streak counter must reset after firing so a single subsequent turn does not re-fire immediately")
	}

	// Verify shallow_streak=0 disables shallow-loop check while keeping ThinkTok==0 detection active
	ctx.Config.SetParamInt("zero_thinking.shallow_streak", 0)
	for step := 1; step <= 5; step++ {
		if ef := zeroThinkingOnTurnMetric(ctx, payload, shallowTurn, ModeProtect); ef != nil {
			t.Fatalf("shallow_streak=0 must disable shallow-loop firing, got %+v", ef)
		}
	}
}

func TestExecutorParallelProbeAndFixedFiveDimensionRadarContract(t *testing.T) {
	// Radar & BuiltinCases must stay anchored at the 5 orthogonal AI quality pillars
	if len(BuiltinCases) != 5 {
		t.Fatalf("BuiltinCases must remain fixed at the 5 core AI quality pillars (never proliferate radar dots per sub-check), got %d", len(BuiltinCases))
	}

	// Desktop v2.43.1 omits f10.f3.f30 (max-parallel-tools=-1 dropped -> 0)
	desktopBlob := encodeSyntheticExecutorConfigBlob(false, 0)
	lim, ok := extractMaxParallelTools(desktopBlob)
	if !ok || lim != 0 {
		t.Fatalf("expected omitted f10.f3.f30 to decode as (0, true), got (%d, %v)", lim, ok)
	}

	// agy CLI v1.6.5+ populates f10.f3.f30 = 16
	cliBlob := encodeSyntheticExecutorConfigBlob(true, 16)
	limCLI, okCLI := extractMaxParallelTools(cliBlob)
	if !okCLI || limCLI != 16 {
		t.Fatalf("expected CLI f10.f3.f30=16 to decode as (16, true), got (%d, %v)", limCLI, okCLI)
	}
}

func TestBackendVariantCatchesLowTierDowngradeAndMigrationString(t *testing.T) {
	// Dormant Mendel traffic-migration target "chat-gemini-3.1-pro-low"
	if mm, _ := DetectBackendVariantMismatch("Gemini Neon (XHigh)", "chat-gemini-3.1-pro-low"); !mm {
		t.Fatalf("expected Neon XHigh -> chat-gemini-3.1-pro-low migration downgrade to be caught")
	}
	if mm, _ := DetectBackendVariantMismatch("Gemini 3.1 Pro (High)", "chat-gemini-3.1-pro-low"); !mm {
		t.Fatalf("expected High -> chat-gemini-3.1-pro-low same-family tier downgrade to be caught")
	}
	if mm, _ := DetectBackendVariantMismatch("Gemini Neon (High)", "gemini-4-neon-tiered-low"); !mm {
		t.Fatalf("expected Neon High -> gemini-4-neon-tiered-low downgrade to be caught")
	}
	// Explicit (Low) UI choice must NEVER false-positive
	if mm, _ := DetectBackendVariantMismatch("Gemini Hydrogen (Low)", "gemini-4-hydrogen-low"); mm {
		t.Fatalf("explicit (Low) UI selection must not trigger tier-downgrade mismatch")
	}
}

func encodeFullE2EGenMetadataBlob(modelLabel, modelStr, reqID string, uncachedIn, cachedIn, outTok, thinkTok, visTok uint64) []byte {
	var u []byte
	u = protowire.AppendTag(u, 2, protowire.VarintType)
	u = protowire.AppendVarint(u, uncachedIn)
	u = protowire.AppendTag(u, 3, protowire.VarintType)
	u = protowire.AppendVarint(u, outTok)
	u = protowire.AppendTag(u, 5, protowire.VarintType)
	u = protowire.AppendVarint(u, cachedIn)
	u = protowire.AppendTag(u, 9, protowire.VarintType)
	u = protowire.AppendVarint(u, thinkTok)
	u = protowire.AppendTag(u, 10, protowire.VarintType)
	u = protowire.AppendVarint(u, visTok)

	var kv []byte
	kv = protowire.AppendTag(kv, 1, protowire.BytesType)
	kv = protowire.AppendString(kv, "request_id")
	kv = protowire.AppendTag(kv, 2, protowire.BytesType)
	kv = protowire.AppendString(kv, reqID)

	var inner []byte
	inner = protowire.AppendTag(inner, 4, protowire.BytesType)
	inner = protowire.AppendBytes(inner, u)
	inner = protowire.AppendTag(inner, 19, protowire.BytesType)
	inner = protowire.AppendString(inner, modelStr)
	inner = protowire.AppendTag(inner, 20, protowire.BytesType)
	inner = protowire.AppendBytes(inner, kv)
	inner = protowire.AppendTag(inner, 21, protowire.BytesType)
	inner = protowire.AppendString(inner, modelLabel)

	var outer []byte
	outer = protowire.AppendTag(outer, 1, protowire.BytesType)
	outer = protowire.AppendBytes(outer, inner)
	return outer
}

func encodeSyntheticExecutorFullBlob(proTarget string, includeField30 bool, maxParallel uint64) []byte {
	makePair := func(label, modelID string) []byte {
		var sub []byte
		sub = protowire.AppendTag(sub, 1, protowire.BytesType)
		sub = protowire.AppendString(sub, modelID)
		var pair []byte
		pair = protowire.AppendTag(pair, 1, protowire.BytesType)
		pair = protowire.AppendString(pair, label)
		pair = protowire.AppendTag(pair, 2, protowire.BytesType)
		pair = protowire.AppendBytes(pair, sub)
		return pair
	}
	blob := encodeSyntheticExecutorConfigBlob(includeField30, maxParallel)
	var mappingContainer []byte
	for _, kv := range [][2]string{
		{"pro", proTarget},
		{"flash", "gemini-4-hydrogen-tiered-high"},
		{"Gemini Neon (XHigh)", "gemini-4-neon-xhigh"},
	} {
		mappingContainer = protowire.AppendTag(mappingContainer, 1, protowire.BytesType)
		mappingContainer = protowire.AppendBytes(mappingContainer, makePair(kv[0], kv[1]))
	}
	blob = protowire.AppendTag(blob, 5, protowire.BytesType)
	blob = protowire.AppendBytes(blob, mappingContainer)
	return blob
}

// TestE2EMultiProcessLifecycleHookToMCPDashboard exercises the REAL compiled watchdog binary across
// independent OS subprocesses:
//   1. MCP subprocess `app_update_config` configuring Protect mode & custom shallow-thinking params on disk
//   2. Real SQLite conversation DB writes turn-by-turn
//   3. Separate `watchdog hook` OS subprocesses (`PostInvocation` + interleaved `Stop`, including `Stop`
//      firing BEFORE `PostInvocation` to prove unseen rows/streaks are never swallowed)
//   4. 4-step XHigh shallow-thinking auto-brake (`terminationBehavior: "terminate"` + `thinkingLevel: 100` hint)
//   5. `/compact` token drop + silent `"chat-gemini-3.1-pro-low"` downgrade caught by `backend_variant`
//   6. MCP subprocess `app_get_dashboard` returning complete 5-case snapshot, KPI counts, probe, and events
func TestE2EMultiProcessLifecycleHookToMCPDashboard(t *testing.T) {
	tmp := setupIsolatedEnv(t)
	binPath := buildTestWatchdogBinary(t, tmp)

	pluginData := filepath.Join(tmp, "e2e_plugin_data")
	convDir := filepath.Join(tmp, "e2e_conversations")
	_ = os.MkdirAll(pluginData, 0o755)
	_ = os.MkdirAll(convDir, 0o755)

	baseEnv := append(os.Environ(),
		"PLUGIN_DATA="+pluginData,
		"WATCHDOG_CONV_DIR="+convDir,
	)

	callMCPSubprocess := func(rpcLine string) string {
		t.Helper()
		cmd := exec.Command(binPath, "mcp")
		cmd.Env = baseEnv
		cmd.Stdin = strings.NewReader(rpcLine + "\n")
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("mcp subprocess failed: %v\n%s", err, string(out))
		}
		return strings.TrimSpace(string(out))
	}

	callHookSubprocess := func(payload HookPayload) map[string]any {
		t.Helper()
		rawIn, _ := json.Marshal(payload)
		cmd := exec.Command(binPath, "hook")
		cmd.Env = baseEnv
		cmd.Stdin = bytes.NewReader(rawIn)
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("hook subprocess (%s) failed: %v\n%s", payload.HookEventName, err, string(out))
		}
		var parsed map[string]any
		if jerr := json.Unmarshal(bytes.TrimSpace(out), &parsed); jerr != nil {
			t.Fatalf("invalid hook JSON stdout %q: %v", string(out), jerr)
		}
		return parsed
	}

	// Step 1: Enable Protect mode on zero_thinking and set locale="zh" via real MCP server tool call
	cfgResp := callMCPSubprocess(`{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"app_update_config","arguments":{"setLocale":"zh","setMode":{"caseId":"zero_thinking","mode":"protect"},"setParam":{"key":"zero_thinking.shallow_streak","value":3}}}}`)
	if !strings.Contains(cfgResp, `"zero_thinking":"protect"`) {
		t.Fatalf("MCP app_update_config did not persist zero_thinking=protect: %s", cfgResp)
	}

	// Step 2: Create real SQLite DB with gen_metadata, steps, and Desktop-style executor_metadata (f30 omitted)
	convID := "e2e-conv-xhigh-loop"
	dbPath := filepath.Join(convDir, convID+".db")
	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	defer db.Close()
	_, _ = db.Exec(`
		CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB);
		CREATE TABLE steps (idx INTEGER PRIMARY KEY, metadata BLOB);
		CREATE TABLE executor_metadata (idx INTEGER PRIMARY KEY, data BLOB);
	`)
	execBlob := encodeSyntheticExecutorFullBlob("gemini-helium-tiered-xhigh", false, 0)
	if _, err := db.Exec(`INSERT INTO executor_metadata (idx, data) VALUES (1, ?);`, execBlob); err != nil {
		t.Fatalf("insert executor_metadata: %v", err)
	}

	insertTurn := func(idx int, label, modelStr string, uncachedIn, cachedIn, outTok, thinkTok uint64) {
		t.Helper()
		blob := encodeFullE2EGenMetadataBlob(label, modelStr, fmt.Sprintf("req-%d", idx), uncachedIn, cachedIn, outTok, thinkTok, outTok-thinkTok)
		if _, err := db.Exec(`INSERT INTO gen_metadata (idx, data) VALUES (?, ?);`, idx, blob); err != nil {
			t.Fatalf("insert gen_metadata %d: %v", idx, err)
		}
	}

	// Turn 1 (warm KV cache: 2K uncached + 68K cached = 70K; shallow 1/3): 500 out, 40 think
	insertTurn(1, "Gemini Neon (XHigh)", "gemini-4-neon-xhigh", 2000, 68000, 500, 40)
	r1 := callHookSubprocess(HookPayload{HookEventName: "PostInvocation", ConversationID: convID})
	if len(r1) != 0 {
		t.Fatalf("Turn 1 (streak 1/3) expected empty hook response, got %v", r1)
	}
	_ = callHookSubprocess(HookPayload{HookEventName: "Stop", ConversationID: convID})

	// Turn 2 (shallow 2/3): Deliberately fire Stop BEFORE PostInvocation to prove Stop never swallows unseen row!
	insertTurn(2, "Gemini Neon (XHigh)", "gemini-4-neon-xhigh", 2500, 77500, 520, 50)
	stopEarly := callHookSubprocess(HookPayload{HookEventName: "Stop", ConversationID: convID})
	if len(stopEarly) != 0 {
		t.Fatalf("Stop hook must always return {}, got %v", stopEarly)
	}
	r2 := callHookSubprocess(HookPayload{HookEventName: "PostInvocation", ConversationID: convID})
	if len(r2) != 0 {
		t.Fatalf("Turn 2 (streak 2/3) expected empty hook response, got %v", r2)
	}

	// Verify cursor.json on disk actually persisted shallowThinkStreak == 2 across OS processes
	cursorRaw, err := os.ReadFile(filepath.Join(pluginData, "sessions", convID, "cursor.json"))
	if err != nil || !strings.Contains(string(cursorRaw), `"shallowThinkStreak":2`) {
		t.Fatalf("expected cursor.json on disk to hold shallowThinkStreak=2, got err=%v body=%s", err, string(cursorRaw))
	}

	// Turn 3 (shallow 3/3 -> hits configured streak=3!): PostInvocation subprocess #3 MUST auto-brake!
	insertTurn(3, "Gemini Neon (XHigh)", "gemini-4-neon-xhigh", 3000, 87000, 610, 35)
	r3 := callHookSubprocess(HookPayload{HookEventName: "PostInvocation", ConversationID: convID})
	if r3["terminationBehavior"] != "terminate" {
		t.Fatalf("Turn 3 (streak 3/3 in Protect mode) expected terminationBehavior=terminate, got %v", r3)
	}
	r3JSON, _ := json.Marshal(r3)
	if !strings.Contains(string(r3JSON), "thinkingLevel: 100") {
		t.Fatalf("Turn 3 auto-brake output missing XHigh thinkingLevel: 100 guidance: %s", string(r3JSON))
	}

	// Turn 4: User ran /compact (totalIn dropped 90K -> 22K), AND backend silently migrated to "chat-gemini-3.1-pro-low"
	insertTurn(4, "Gemini Neon (XHigh)", "chat-gemini-3.1-pro-low", 4000, 18000, 480, 260)
	r4 := callHookSubprocess(HookPayload{HookEventName: "PostInvocation", ConversationID: convID})
	r4JSON, _ := json.Marshal(r4)
	if r4["terminationBehavior"] == "terminate" {
		t.Fatalf("backend_variant is monitor-only and Turn 4 had healthy thinking; must not terminate: %s", string(r4JSON))
	}
	if !strings.Contains(string(r4JSON), "chat-gemini-3.1-pro-low") {
		t.Fatalf("Turn 4 expected backend_variant warning for chat-gemini-3.1-pro-low, got: %s", string(r4JSON))
	}

	// Step 3: Spawn real MCP server subprocess and inspect app_get_dashboard snapshot end-to-end
	dashRaw := callMCPSubprocess(`{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"app_get_dashboard","arguments":{"forceRefresh":true,"hostLocale":"zh-CN"}}}`)
	var rpcEnv struct {
		Result struct {
			StructuredContent DashboardSnapshot `json:"structuredContent"`
		} `json:"result"`
	}
	if err := json.Unmarshal([]byte(dashRaw), &rpcEnv); err != nil {
		t.Fatalf("unmarshal MCP app_get_dashboard response: %v\n%s", err, dashRaw)
	}
	snap := rpcEnv.Result.StructuredContent
	if len(snap.Cases) != 5 {
		t.Fatalf("expected fixed 5 cases in MCP dashboard snapshot, got %d", len(snap.Cases))
	}
	if snap.KPI7d.ShallowLoopHits != 1 || snap.KPI7d.ShallowLoopSessions != 1 {
		t.Fatalf("expected MCP dashboard KPI7d to report 1 shallow-loop hit/session, got %+v", snap.KPI7d)
	}
	if snap.KPI7d.VariantMismatchCount != 1 {
		t.Fatalf("expected MCP dashboard KPI7d to report 1 variant mismatch, got %+v", snap.KPI7d)
	}
	if !snap.Probe.ParallelProbeKnown || !snap.Probe.SerialToolsBug || snap.Probe.MaxParallelTools != 0 {
		t.Fatalf("expected MCP dashboard probe to expose Desktop serialToolsBug=true, got %+v", snap.Probe)
	}
	if len(snap.Events) != 2 {
		t.Fatalf("expected 2 persisted E2E events (shallow-loop auto-brake + chat-gemini-3.1-pro-low swap), got %d: %+v", len(snap.Events), snap.Events)
	}
}
