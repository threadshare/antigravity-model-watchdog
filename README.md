<p align="center">
  <img src="./assets/hero-banner.svg" alt="Antigravity Model Watchdog" width="100%"/>
</p>

<p align="center">
  <b>English</b> · <a href="./README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Go-Static%20Binary%20(CGO__ENABLED%3D0)-00ADD8?logo=go&logoColor=white" alt="Go Static Binary"/>
  <img src="https://img.shields.io/badge/SQLite-Pure%20Go%20In--Process-10B981" alt="Pure Go SQLite"/>
  <img src="https://img.shields.io/badge/Process%20Leaks-Zero%20(AST%20Verified)-22C55E" alt="Zero Process Leaks"/>
  <img src="https://img.shields.io/badge/MCP%20App-Native%20UI%20Panel-6366F1" alt="Native MCP App UI"/>
  <img src="https://img.shields.io/badge/Marketplace-agy%20validate%20--strict-2563EB" alt="Marketplace Strict Validated"/>
  <img src="https://img.shields.io/badge/License-MIT-FBBF24" alt="MIT License"/>
</p>

An **observe-first model health dashboard and opt-in runtime guard** built strictly on the **Google Antigravity Native Plugin + MCP App UI specification** (`agy plugin validate --strict` compliant).

Compiled into a single `CGO_ENABLED=0` Go binary with an embedded `@modelcontextprotocol/ext-apps` interactive UI (bilingual `EN / 中文` switchable), **Model Watchdog** decodes local SQLite (`gen_metadata` & `executor_metadata`) and `transcript.jsonl` telemetry in-process to surface and optionally guard against:

- **Tiered thinking-token lockouts (`think_tok == 0`)** — distinguishes `High`/`XHigh` coding failures from legitimate dynamic `Medium` / read-only `research` subagent direct-output turns
- **Cold long-context (`>64K`) KV-cache misses & optimal `/compact` timing**
- **Unannounced backend engine routing variants (e.g., `gemini-4-neon-s`)**
- **Silent `"pro"` tier-alias downgrades to `Helium` & subagent/Swarm/Workflow cascade poisoning**
- **Degradation-era blind file edits (`edit_file` without reading the file first)**
- **Zero-recompile custom anomaly rules (`rules.d/*.json` or UI Workshop) with 1-click 30-day historical backtesting**

---

## Quick Install (Zero Go Toolchain Required)

### Option A: 1-Line Prebuilt Release Installer (Recommended)

```bash
# macOS & Linux
curl -fsSL https://raw.githubusercontent.com/threadshare/antigravity-model-watchdog/main/install.sh | bash
```

```powershell
# Windows PowerShell
irm https://raw.githubusercontent.com/threadshare/antigravity-model-watchdog/main/install.ps1 | iex
```

Both installers detect your OS and CPU architecture (`darwin/linux/windows` × `amd64/arm64`), verify `SHA256SUMS`, clear OS quarantine flags (`com.apple.quarantine` / `Unblock-File`), perform lock-safe binary upgrades, deploy into `~/.gemini/config/plugins/model-watchdog`, and run a live health check.

### Option B: Antigravity CLI Direct GitHub Install (`agy plugin`)

```bash
agy plugin install https://github.com/threadshare/antigravity-model-watchdog
```

When installed directly via `agy plugin install` (or from a read-only Marketplace bundle), `scripts/run-watchdog.sh` / `scripts/run-watchdog.ps1` automatically bootstraps and caches the SHA-256-verified platform binary inside `${PLUGIN_DATA}/bin/` on first MCP startup (or compiles from source if `go` is present offline).

### Option C: Build from Source (Requires Go 1.24+)

```bash
# macOS / Linux
rm -rf /tmp/ag-model-watchdog && \
  git clone https://github.com/threadshare/antigravity-model-watchdog.git /tmp/ag-model-watchdog && \
  bash /tmp/ag-model-watchdog/install.sh --from-source
```

```powershell
# Windows PowerShell
if (Test-Path "$env:TEMP\ag-model-watchdog") { Remove-Item -Recurse -Force "$env:TEMP\ag-model-watchdog" }
git clone https://github.com/threadshare/antigravity-model-watchdog.git "$env:TEMP\ag-model-watchdog"
if ($LASTEXITCODE -eq 0) { & "$env:TEMP\ag-model-watchdog\install.ps1" -FromSource }
```

---

## 1. Product Philosophy: Observe by Default, Protect on Confirmation

Every module in Model Watchdog defaults to **`👁 Monitor` (zero mutation, zero interruption)**. When a risk has a deterministic client-side remedy, you can toggle that card to **`🛡 Active Protect`** directly inside the **Model Watchdog** panel (available in both the **left global sidebar** and the **right side-pane `+` menu**):

<p align="center">
  <img src="./assets/architecture-and-tiers.svg" alt="Product Modes and Four-Tier Cache Engine" width="100%"/>
</p>

| Module | What It Detects | Default: `👁 Monitor` | Opt-In: `🛡 Active Protect` |
| :--- | :--- | :--- | :--- |
| **1. Pro Tier-Alias Guard** | `"pro"` alias routing to `Helium` and parent-to-subagent/Swarm/Workflow cascade downgrades | Logs event & shows a debounced in-chat notice; never alters arguments | Rewrites `invoke_subagent(Model='pro')` to `'inherit'` and `swarm(model='pro')` to live parent flagship label; **auto-disarms** once upstream fixes `"pro"` (after 7 clean days, emits a single non-nagging retirement notice; auto-wakes on regression) |
| **2. Cold Context & `/compact` Advisor** | Resuming `>64K` threads after KV cache expiration (restart, overnight idle, model switch) | Emits a pre-flight cold-cache reminder and post-turn `/compact` advice when thinking drops on a cold `>64K` session | **Pre-flight Soft Circuit Breaker**: pauses once before burning `>64K` cold tokens to suggest `/compact` (**re-sending within 5 min automatically passes straight through**) |
| **3. Tiered Zero-Thinking Guard** | Reasoning models returning `think_tok == 0` while still emitting valid tool JSON | **Tiered severity**: `High`/`XHigh` coding turns trigger an immediate alert; dynamic `Medium` or read-only `research` subagents are grouped by session as mild observations (zero false-alarm spam) | **Multi-Step Tool Loop Auto-Brake** *(strict `High`/`XHigh` turns only)*: halts runaway consecutive tool calls on a `0-thinking` turn before files are blindly corrupted |
| **4. Blind-Edit Guard** | Calling `edit_file` on an existing file (`>2.5 KB`) never read (`read_file`/`view_file`/`view_code_item`/`view_file_outline`) or created in the current session | Silently tracks blind-edit rate per model | Converts unread large-file edits into a confirmation prompt (`decision: "ask"`) without pre-marking the file as read if cancelled |
| **5. Silent Backend Variant Audit** | Mismatches between UI `modelLabel` and actual `gen_metadata.model_str` (e.g., `-s` / `-lite` / cross-family shifts) | Highlights exact UI-vs-backend mapping in chat and the Routing Audit table | *(Server-side routing; provides 1-click diagnostic context attachment in Session Health)* |

### Zero-Context-Pollution Notifications & App-Only Tools

- **In-chat notices cost 0 model tokens**: Hooks emit `systemMessage: ""` paired with `metadata.user_markdown`, rendering native GitHub Alert cards to you while keeping the model's prompt untouched.
- **Compact `<1 KiB` trajectory envelope + App-only tools**: `open_watchdog` returns a tiny `<1 KiB` `lazyLoad` envelope (staying well under Antigravity's `1 MiB` trajectory step ceiling) while all 6 dashboard data/mutation/backtest RPCs declare `_meta.ui.visibility: ["app"]` — completely invisible to the LLM.

---

## 2. Four-Tier Cold/Hot Caching (What Never Runs Twice)

| Tier | Cadence | What Runs | Cache / Watermark | Latency |
| :--- | :--- | :--- | :--- | :--- |
| **L0 Hot-Path Short-Circuit** | Lifecycle Hooks | `PreInvocation` exits in memory when `invocationNum > 0`; `PostInvocation` checks `.db` + `.db-wal` `mtime+size` and queries only `WHERE idx > last_idx` (fast-forwarding prior history on first attach) | Per-session cursor + atomic marker files | **~2.5 ms** |
| **L1 Incremental Rollup & Probe** | UI Open / Refresh | Historical closed `.db` files are parsed **once forever**; subsequent refreshes parse only active `.db` files whose WAL signature changed; tier probe cached **1h** | `$PLUGIN_DATA/rollup_cache.json` + `probe_cache.json` | **~40 ms** *(across 220+ DBs)* |
| **L2 Rolling Baselines & Schema Guard** | **24-Hour TTL** | 14-day per-model `think/out` & P50/P90 TTFT baselines + Protobuf `think_tok + vis_tok == out_tok` invariant check | `$PLUGIN_DATA/baselines_cache.json` | **0 ms** on hot path |
| **L3 On-Demand Replay** | User Button Click | 30-day historical backtest of custom declarative rules directly over L1 cached turns | In-memory slice replay | **0 idle cost** |

---

## 3. Four-Layer Zero-Process-Leak Engineering

<p align="center">
  <img src="./assets/anti-leak-lifecycle.svg" alt="Four-Layer Zero-Process-Leak Architecture" width="100%"/>
</p>

1. **Zero Child Subprocesses (AST-Enforced)**: All SQLite queries run in-process via pure-Go `modernc.org/sqlite` (`CGO_ENABLED=0`) with RFC 8089 read-only `file:` URIs (`?mode=ro&_pragma=query_only(1)`) and Google's official `protowire` parser. `TestZeroExecImportsInProductionCode` parses the Go AST of every production file to forbid `"os/exec"`.
2. **Non-EOF Streaming Hook Stdin + `3.5s` Hard Self-Watchdog**: Hooks decode stdin via `json.NewDecoder` (returning immediately on the root closing `}` without waiting for pipe `EOF`, preventing Windows `cmd.exe` / Unix inherited-pipe orphan hangs) backed by a mutex-guarded `3.5s` fail-open self-exit timer (`{"decision":"allow"}` on `PreToolUse`, `{}` elsewhere).
3. **In-Place `exec` & Marketplace-Compliant Launcher**: Unix `hooks.json` and `mcp_config.json` execute `scripts/run-watchdog.sh`, which immediately calls `exec` (`execve`) to replace `/bin/sh` in-place with the static `watchdog` binary (single PID, zero wrapper process, while passing `agy plugin validate --strict`).
4. **OS-Native MCP Parent-Exit Watchdogs**: The stdio MCP server exits immediately on `os.Stdin` `EOF`, `os.Stdout` broken pipe, `SIGTERM/SIGINT/SIGHUP`, a **3-second Unix `ppid` orphan check**, or **Windows `OpenProcess` + `GetProcessTimes` + `WaitForSingleObject` kernel parent-handle watch**.

---

## 4. Extensible Flat File Layout (Adding New Cases & Fixes)

```text
antigravity-model-watchdog/
├── plugin.json                  # Official schema-validated Antigravity plugin manifest
├── hooks.json / mcp_config.json # Lifecycle hooks & MCP App server wiring
├── scripts/
│   ├── run-watchdog.sh          # POSIX 0755 in-place `exec` launcher + PLUGIN_DATA bootstrap
│   └── run-watchdog.ps1         # Windows PowerShell launcher + lock-safe bootstrap
├── rules.d/                     # Optional declarative *.json rules (live-reloaded, non-baked)
├── ui/src/main.ts               # Bilingual @modelcontextprotocol/ext-apps dashboard source
└── cmd/watchdog/
    ├── main.go                  # CLI & Hook entrypoint (non-EOF JSON stream + 3.5s mutex timer)
    ├── mcp.go                   # Concurrent 16 MiB-bounded stdio MCP App server
    ├── parent_watch_unix.go     # Unix signal + 3s Getppid() orphan watchdog
    ├── parent_watch_windows.go  # Windows kernel WaitForSingleObject + PID-reuse guard
    ├── dashboard.go             # Metadata-driven UI snapshot builder (iterates BuiltinCases)
    ├── store_sqlite.go          # In-process modernc.org/sqlite read-only queries + protowire
    ├── store_state.go           # Dynamic Modes/Params config, L0 markers, L1 rollup, L2 baselines
    ├── case_registry.go         # Lightweight CaseDef struct + BuiltinCases + 30d backtester
    ├── case_pro_routing.go      # Case 1: "pro" alias -> Helium routing & subagent cascade
    ├── case_cold_compact.go     # Case 2: >64K cold KV-cache prefill & /compact soft circuit breaker
    ├── case_zero_thinking.go    # Case 3: Tiered zero-thinking (High/XHigh strict vs Medium/research mild)
    ├── case_blind_edit.go       # Case 4: Unread file blind edit_file tracking & ask-guard
    └── case_backend_variant.go  # Case 5: Silent backend model_str shift (e.g. neon-s)
```

- **Metric/Pattern Case (Zero Recompile)**: Configure directly in the UI **Custom Case Workshop** (or drop `rules.d/<id>.json`) and click **1-Click 30-Day Backtest**.
- **Stateful Case + Active Remediation (1 File, Zero Frontend Edits)**: Add `cmd/watchdog/case_<name>.go` declaring a `CaseDef` and append 1 entry to `BuiltinCases` in `case_registry.go` — config persistence, CLI `status`, 7-day hit counters, and GUI mode/parameter controls render automatically.

---

## 5. CLI & Marketplace Validation Reference

```bash
# macOS / Linux CLI usage
~/.gemini/config/plugins/model-watchdog/bin/watchdog status
~/.gemini/config/plugins/model-watchdog/bin/watchdog probe --force
~/.gemini/config/plugins/model-watchdog/bin/watchdog backtest \
  --metric=think_ratio_pct --op="<" --threshold=15 --min-out=80 --model=neon --days=30

# Strict Antigravity Marketplace & loader validation (0 errors, 0 warnings)
agy plugin validate --strict .
```

```powershell
# Windows PowerShell CLI usage
& "$HOME\.gemini\config\plugins\model-watchdog\bin\watchdog.exe" status
& "$HOME\.gemini\config\plugins\model-watchdog\bin\watchdog.exe" backtest --metric=model_str --op=contains --pattern=-s --days=30
```

---

## License

[MIT](./LICENSE)
