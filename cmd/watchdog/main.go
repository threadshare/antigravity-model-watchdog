package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/mattn/go-isatty"
)

const defaultHookWatchdogMS = int64(3500)

var (
	stdoutExitMu      sync.Mutex
	hookOutputWritten bool
	currentHookEvent  string
)

func printUsage(w io.Writer) {
	fmt.Fprintf(w, `Antigravity Model Watchdog v%s (Pure-Go Static Binary + MCP App UI)

Usage:
  watchdog hook                              Run lifecycle hook handler on stdin JSON (default when piped)
  watchdog mcp [--data-dir=<dir>]            Run zero-leak stdio MCP App UI server
  watchdog status [--json] [--refresh]       Print live dashboard health summary & module modes
  watchdog probe [--force] [--json]          Inspect 1h-cached live tier-alias routing
  watchdog backtest --metric=<m> --op=<op>   Backtest a detection condition across 30 days of local DBs
                    [--threshold=<n>] [--pattern=<s>] [--model=<substr>] [--min-out=80] [--days=30] [--json]
  watchdog version                           Print version
  watchdog help                              Show this help
`, watchdogVersion)
}

func stdinIsInteractiveTTY() bool {
	fd := os.Stdin.Fd()
	return isatty.IsTerminal(fd) || isatty.IsCygwinTerminal(fd)
}

func decodeHookStdin(r io.Reader) (HookPayload, bool) {
	br := bufio.NewReaderSize(io.LimitReader(r, 4*1024*1024), 16*1024)
	if bom, err := br.Peek(3); err == nil && bytes.Equal(bom, []byte{0xEF, 0xBB, 0xBF}) {
		_, _ = br.Discard(3)
	}
	var payload HookPayload
	dec := json.NewDecoder(br)
	if err := dec.Decode(&payload); err != nil {
		return HookPayload{}, false
	}
	return payload, true
}

func hookWatchdogDuration() time.Duration {
	ms := envInt64("WATCHDOG_HOOK_TIMEOUT_MS", defaultHookWatchdogMS)
	if ms < 50 {
		ms = 50
	}
	return time.Duration(ms) * time.Millisecond
}

func startHardWatchdog() *time.Timer {
	return time.AfterFunc(hookWatchdogDuration(), func() {
		stdoutExitMu.Lock()
		if !hookOutputWritten {
			hookOutputWritten = true
			if currentHookEvent == "PreToolUse" {
				_, _ = os.Stdout.WriteString(`{"decision":"allow"}` + "\n")
			} else {
				_, _ = os.Stdout.WriteString("{}\n")
			}
		}
		os.Exit(0)
	})
}

func writeHookJSONAndReturn(raw []byte) {
	stdoutExitMu.Lock()
	defer stdoutExitMu.Unlock()
	if hookOutputWritten {
		return
	}
	hookOutputWritten = true
	_, _ = os.Stdout.Write(append(raw, '\n'))
}

func runHookMain() {
	timer := startHardWatchdog()
	defer timer.Stop()

	payload, ok := decodeHookStdin(os.Stdin)
	if !ok {
		writeHookJSONAndReturn([]byte("{}"))
		return
	}
	stdoutExitMu.Lock()
	currentHookEvent = payload.HookEventName
	stdoutExitMu.Unlock()

	res := DispatchHook(payload)
	out, err := json.Marshal(res)
	if err != nil {
		if payload.HookEventName == "PreToolUse" {
			writeHookJSONAndReturn([]byte(`{"decision":"allow"}`))
		} else {
			writeHookJSONAndReturn([]byte("{}"))
		}
		return
	}
	writeHookJSONAndReturn(out)
}

func runStatusCLI(args []string) int {
	asJSON := false
	force := false
	for _, a := range args {
		if a == "--json" {
			asJSON = true
		} else if a == "--refresh" || a == "--force" {
			force = true
		}
	}
	snap := BuildDashboardSnapshot(force)
	if asJSON {
		b, _ := json.MarshalIndent(snap, "", "  ")
		fmt.Println(string(b))
		return 0
	}
	fmt.Printf("=== Antigravity Model Watchdog v%s ===\n", watchdogVersion)
	fmt.Printf("Overall Status   : [%s] %s\n", strings.ToUpper(snap.OverallStatus), snap.Headline)
	fmt.Printf("Summary          : %s\n", snap.Subheadline)
	fmt.Printf("L1 Cache Sync    : %.2f ms (%d cached DBs, %d incrementally parsed, %d unique turns)\n",
		snap.SyncMs, snap.CachedDBCount, snap.ReindexedDBCount, snap.TotalTurns)
	fmt.Printf("Schema Guard     : healthy=%v\n", snap.SchemaHealthy)
	fmt.Printf("Tier Probe (1h)  : pro -> %q (bugActive=%v) | maxParallelTools=%d (serialBug=%v)\n",
		snap.Probe.ProTarget, snap.Probe.BugActive, snap.Probe.MaxParallelTools, snap.Probe.SerialToolsBug)
	fmt.Printf("7-Day Vitality   : %d turns | think/out=%.1f%% (14d base %.1f%%) | High/XHigh 0-think=%d sess (%d turns) | shallow-loop=%d sess (%d hits) | Medium/subagent 0-think=%d sess (%d turns) | med TTFT=%.1fs | %.0f tok/s\n",
		snap.KPI7d.Requests, snap.KPI7d.ThinkRatioPct, snap.KPI7d.BaselineThinkRatioPct,
		snap.KPI7d.StrictZeroSessions, snap.KPI7d.StrictZeroTurns,
		snap.KPI7d.ShallowLoopSessions, snap.KPI7d.ShallowLoopHits,
		snap.KPI7d.AdaptiveZeroSessions, snap.KPI7d.AdaptiveZeroTurns,
		snap.KPI7d.MedTTFTSec, snap.KPI7d.MedDecodeTps)
	fmt.Println("\nRegistered Cases (default = monitor):")
	for _, c := range snap.Cases {
		fmt.Printf("  %d. %-28s [%s] : %s\n", c.Index, c.ID, c.Mode, c.Title)
	}
	fmt.Printf("  +  custom_rules                 : %d configured\n", len(snap.Config.CustomRules))
	return 0
}

func runProbeCLI(args []string) int {
	force := false
	asJSON := false
	for _, a := range args {
		if a == "--force" {
			force = true
		} else if a == "--json" {
			asJSON = true
		}
	}
	st := getProbeState("", "", force, 0)
	if asJSON {
		b, _ := json.MarshalIndent(st, "", "  ")
		fmt.Println(string(b))
		return 0
	}
	fmt.Printf("Pro -> %q | Flash -> %q | FlashLite -> %q | heliumRedirect=%v | maxParallelTools=%d (serialBug=%v) | source=%s\n",
		st.ProTarget, st.FlashTarget, st.FlashLiteTarget, st.BugActive, st.MaxParallelTools, st.SerialToolsBug, st.SourceDB)
	return 0
}

func runBacktestCLI(args []string) int {
	rule := CustomRule{
		ID:        "cli_backtest",
		Name:      "CLI Backtest",
		Enabled:   true,
		Metric:    "think_ratio_pct",
		Operator:  "<",
		Threshold: 15,
		MinOutTok: -1,
	}
	days := 30
	asJSON := false
	for _, a := range args {
		switch {
		case a == "--json":
			asJSON = true
		case strings.HasPrefix(a, "--metric="):
			rule.Metric = strings.TrimPrefix(a, "--metric=")
		case strings.HasPrefix(a, "--op="):
			rule.Operator = strings.TrimPrefix(a, "--op=")
		case strings.HasPrefix(a, "--threshold="):
			rawThresh := strings.TrimPrefix(a, "--threshold=")
			v, err := strconv.ParseFloat(rawThresh, 64)
			if err != nil || math.IsNaN(v) || math.IsInf(v, 0) {
				fmt.Fprintf(os.Stderr, "invalid --threshold=%q: must be a finite number\n", rawThresh)
				return 2
			}
			rule.Threshold = v
		case strings.HasPrefix(a, "--pattern="):
			rule.TextPattern = strings.TrimPrefix(a, "--pattern=")
		case strings.HasPrefix(a, "--model="):
			rule.ModelFilter = strings.TrimPrefix(a, "--model=")
		case strings.HasPrefix(a, "--min-out="):
			if v, err := strconv.ParseInt(strings.TrimPrefix(a, "--min-out="), 10, 64); err == nil {
				rule.MinOutTok = v
			}
		case strings.HasPrefix(a, "--days="):
			if v, err := strconv.Atoi(strings.TrimPrefix(a, "--days=")); err == nil && v > 0 {
				days = v
			}
		}
	}
	isModelMetric := normalizeRuleMetric(rule.Metric) == "model_str"
	if rule.MinOutTok < 0 {
		if isModelMetric {
			rule.MinOutTok = 1
		} else {
			rule.MinOutTok = 80
		}
	}
	res := BacktestCustomRule(rule, days, nil)
	if asJSON {
		b, _ := json.MarshalIndent(res, "", "  ")
		fmt.Println(string(b))
		return 0
	}
	if isModelMetric {
		fmt.Printf("Backtest (%dd): matched %d / %d turns (%.2f%%) for %s %s %q\n",
			res.WindowDays, res.MatchedCount, res.TotalChecked, res.MatchRatePct,
			rule.Metric, rule.Operator, rule.TextPattern)
	} else {
		fmt.Printf("Backtest (%dd): matched %d / %d turns (%.2f%%) for %s %s %.2f (minOut=%d)\n",
			res.WindowDays, res.MatchedCount, res.TotalChecked, res.MatchRatePct,
			rule.Metric, rule.Operator, rule.Threshold, rule.MinOutTok)
	}
	return 0
}

func main() {
	args := os.Args[1:]
	var filtered []string
	for _, a := range args {
		if strings.HasPrefix(a, "--data-dir=") {
			overrideDataDir = strings.TrimPrefix(a, "--data-dir=")
			continue
		}
		if strings.HasPrefix(a, "--data_dir=") {
			overrideDataDir = strings.TrimPrefix(a, "--data_dir=")
			continue
		}
		filtered = append(filtered, a)
	}
	args = filtered

	if len(args) == 0 {
		if stdinIsInteractiveTTY() {
			printUsage(os.Stdout)
			return
		}
		runHookMain()
		return
	}

	switch args[0] {
	case "hook", "--hook":
		runHookMain()
	case "mcp", "--mcp":
		os.Exit(RunMCPServer())
	case "status", "--status":
		os.Exit(runStatusCLI(args[1:]))
	case "probe", "--probe":
		os.Exit(runProbeCLI(args[1:]))
	case "backtest", "--backtest":
		os.Exit(runBacktestCLI(args[1:]))
	case "version", "--version", "-v":
		fmt.Printf("antigravity-model-watchdog v%s\n", watchdogVersion)
	case "help", "--help", "-h":
		printUsage(os.Stdout)
	default:
		fmt.Fprintf(os.Stderr, "Unknown subcommand: %s\n\n", args[0])
		printUsage(os.Stderr)
		os.Exit(2)
	}
}
