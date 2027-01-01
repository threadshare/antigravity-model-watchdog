---
name: model-watchdog
description: Inspect model thinking token health, cold context (/compact) risk, silent backend routing variants, and add/backtest new anomaly detection or remediation cases in Model Watchdog.
---

# Model Watchdog Skill

Use this skill whenever the user wants to:
1. Open the interactive **Model Watchdog** UI panel (`open_watchdog`) or inspect thinking-token vitality, TTFT, cold context (`>64K`), or actual backend `model_str` routing.
2. Toggle any case between `monitor` (default observe-only) and `protect` (active remediation / soft circuit breaker).
3. Add a **new detection case** (either zero-compile metric rules or a new Go `case_*.go` module with custom active remediation) and backtest it against 30 days of local telemetry.

## Source File Layout (`cmd/watchdog/` — Flat & Extensible)

```text
cmd/watchdog/
├── main.go                    # CLI & Hook entrypoint (non-EOF JSON stream + 3.5s mutex timer)
├── mcp.go                     # Zero-leak stdio MCP App UI server (bounded lines + OS parent watch)
├── parent_watch_unix.go       # Unix SIGTERM/SIGHUP + 3s ppid reparenting check
├── parent_watch_windows.go    # Windows native OpenProcess + WaitForSingleObject parent exit watch
├── dashboard.go               # Metadata-driven UI snapshot builder (renders BuiltinCases dynamically)
├── store_sqlite.go            # In-process modernc.org/sqlite read-only queries + protowire decoder
├── store_state.go             # Generic Modes/Params config, L0 markers, L1 rollup, L2 24h baselines
├── case_registry.go           # CaseDef contract + BuiltinCases slice + CustomRule backtester
├── case_pro_routing.go        # Case 1: "pro" alias -> Helium routing & subagent cascade
├── case_cold_compact.go       # Case 2: >64K cold KV-cache prefill & /compact soft circuit breaker
├── case_zero_thinking.go      # Case 3: Tiered 0-thinking + consecutive shallow-thinking loop (High/XHigh)
├── case_blind_edit.go         # Case 4: Unread file blind edit_file tracking & ask-guard
└── case_backend_variant.go    # Case 5: Silent backend model_str shift (-s / -lite / -low tier downgrade)
```

## Two Ways to Add a New Case

### Track A: Metric / Pattern Case (Zero Compile, Instant 30-Day Backtest)
Save a JSON rule via the UI **Custom Case Workshop (`自定义监控 Case 工坊`)** or drop `<plugin_root>/rules.d/<id>.json`:
- Metrics: `think_ratio_pct`, `think_tok`, `uncached_in`, `ttft_sec`, `decode_tps`, `model_str`.

### Track B: Stateful Case + Active Remediation (`case_<name>.go`, Zero Frontend Edits!)
1. Create `cmd/watchdog/case_<name>.go` declaring `var CaseMyNew = CaseDef{ ID: "...", Title: "...", AllowProtect: true, MonitorDesc: "...", ProtectDesc: "...", Options: ..., OnTurnMetric / OnPreTool / OnPreInvoke: ... }`.
2. Append `CaseMyNew` to `BuiltinCases` in `cmd/watchdog/case_registry.go` and run `./install.sh` (or `.\install.ps1 -FromSource` on Windows).
3. Config persistence (`config.Modes[ID]` / `config.Params`), CLI `watchdog status`, 7-day hit counters, AND the GUI card (`Off / 关闭 | 👁 Monitor / 仅监控 | 🛡 Protect / 主动守护` switch and parameter dropdowns) render **automatically without editing `ui/src/main.ts`**!
