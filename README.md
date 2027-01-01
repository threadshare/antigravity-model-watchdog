<p align="center">
  <img src="./assets/logo.png" alt="Model Watchdog Logo" width="92" height="92" />
</p>

<h1 align="center">Model Watchdog</h1>

<p align="center">
  <b>See real thinking-token ratios, KV-cache warmth, and actual backend models in Google Antigravity — zero-mutation by default, with 1-click opt-in runtime guards.</b>
</p>

<p align="center">
  <b>English</b> · <a href="./README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Antigravity-Native%20Plugin%20%2B%20MCP%20App-2563EB" alt="Antigravity Native Plugin"/>
  <img src="https://img.shields.io/badge/Go-Static%20Binary%20(CGO__ENABLED%3D0)-00ADD8?logo=go&logoColor=white" alt="Go Static Binary"/>
  <img src="https://img.shields.io/badge/Process%20Leaks-Zero%20(AST%20Verified)-16A34A" alt="Zero Process Leaks"/>
  <img src="https://img.shields.io/badge/i18n-Auto%20Host%20Locale%20(EN%20%2F%20中文)-6366F1" alt="Automatic Host Locale"/>
  <img src="https://img.shields.io/badge/License-MIT-F59E0B" alt="MIT License"/>
</p>

---

## 1. What Problem Does Model Watchdog Solve?

When an AI coding session suddenly gets slow, shallow, or starts making careless edits, it feels like an opaque black box — you cannot tell whether your prompt was unclear, your server KV cache went cold overnight, or the backend silently shifted to a lighter model variant.

<p align="center">
  <img src="./assets/concept-xray.jpg" alt="From Opaque Black-Box Degradation to Real-Time Telemetry & Guards" width="92%" />
</p>

**Model Watchdog** reads your local Antigravity telemetry (`gen_metadata` SQLite & `transcript.jsonl`) in-process to make hidden model behavior visible — and gives you **opt-in client-side guards** for every actionable issue:

| Everyday Symptom | What Actually Happened Underneath | How Model Watchdog Helps |
| :--- | :--- | :--- |
| **Resuming a long chat overnight feels slow and noticeably "dumber"** | Server KV cache expired; cold-prefilling `>64K` uncached tokens spikes latency and often compresses reasoning budget | Highlights **cold `>64K` sessions** with 1-click `Copy /compact`; optional **Protect** mode pauses once before sending (re-sending within 5 min passes straight through) |
| **Tool calls pass JSON validation, yet edits break existing logic** | A `High` / `XHigh` reasoning model hit `think_tok == 0` (zero thinking), or called `edit_file` on a large file without reading it first | Tracks **Thinking Ratio** (cleanly separating normal `Medium` / read-only `research` direct turns); optional **Protect** mode pauses zero-thinking loops and prompts before unread file edits |
| **Your main chat runs a flagship model, but subagents feel weak** | Passing `"pro"` to subagents or workflows silently routed to lightweight `Helium` | Probes live `"pro"` routing hourly; optional **Protect** mode rewrites `"pro"` to inherit your active parent model (and auto-disarms once fixed upstream) |
| **UI picker says `XHigh`, but answers feel like a smaller variant** | The UI shows your selected label rather than the actual `gen_metadata.model_str` | Audits **Selected UI Model vs. Actual Engine ID**, flagging cross-family redirects and unannounced `-s` / `-lite` suffixes |

---

## 2. 30-Second Interactive Walkthrough

<p align="center">
  <img src="./assets/demo-en.gif" alt="Model Watchdog 5-Step Interactive Walkthrough" width="96%" />
</p>

### Step 1: 1-Line Install (Zero Go Toolchain Required)

**macOS & Linux:**
```bash
curl -fsSL https://raw.githubusercontent.com/threadshare/antigravity-model-watchdog/main/install.sh | bash
```

**Windows PowerShell:**
```powershell
irm https://raw.githubusercontent.com/threadshare/antigravity-model-watchdog/main/install.ps1 | iex
```

*(Also installable directly via the Antigravity CLI: `agy plugin install https://github.com/threadshare/antigravity-model-watchdog`)*

### Step 2: Open the Panel in Antigravity (Automatic Language Sync)

Once installed, open **Model Watchdog** from either surface in the Google Antigravity App:
- **Left Global Sidebar**: Click **Model Watchdog** for a full-page multi-session health overview;
- **Conversation Side Pane (`+` menu)**: Click **`+` → Model Watchdog** beside any active chat to check cache warmth and attach 1-click session diagnostics directly to your next prompt.
- **Automatic Host Language Detection**: Reads Antigravity's `hostContext.locale` automatically (`English` or `简体中文`) for both the dashboard UI and in-chat notices, with a persistent override selector (`Auto (Host)` / `English` / `简体中文`) in the top bar.

### Step 3: Observe Safely by Default — Enable Protection Only Where Wanted

- **Default (`Observe`)**: All 5 built-in rules ship with **zero argument rewriting and zero turn interruption**.
- **Opt-In (`Protect`)**: Toggle individual rules to **`Protect`** whenever you want automatic subagent routing fixes, unread large-file edit confirmation, or pre-flight cold-thread `/compact` reminders.
- **Custom Rules & 30-Day Backtester**: Build custom threshold or backend-ID monitors and click **`Backtest 30d`** to inspect real historical hit rates across your local logs before saving.

---

## 3. Built-In Rules & Four-Tier Caching

<p align="center">
  <img src="./assets/architecture-and-tiers.svg" alt="Observe-First Modes and Four-Tier Cache Engine" width="96%" />
</p>

| Rule | Default: `Observe` | Opt-In: `Protect` |
| :--- | :--- | :--- |
| **Pro Alias Routing** | Logs downgraded calls and shows a quiet notice; never alters arguments | Rewrites `invoke_subagent(pro)` to `inherit` and `swarm(pro)` to the parent flagship label; auto-disarms once fixed upstream |
| **Cold Context Compact** | Suggests `/compact` below the reply when uncached prefill spikes and thinking drops | Pauses once before sending to an idle `>64K` cold thread to suggest `/compact` (**re-sending within 5 min passes straight through**) |
| **Zero-Thinking Guard** | Warns inline on `High` / `XHigh` `think_tok == 0`; logs `Medium` & read-only `research` subagents quietly | Pauses consecutive multi-step tool loops when a `High` / `XHigh` turn emits `0` thinking tokens |
| **Unread File Edit Check** | Tracks unread large-file edit frequency per model in the background | Prompts for confirmation (`decision: "ask"`) before editing unread files `> 2.5 KB` |
| **Backend Model Audit** | Flags cross-family shifts and unannounced `-s` / `-lite` suffixes in chat and Analytics | *(Server-side routing cannot be overridden client-side; provides 1-click diagnostic attachment)* |

> **Zero Context-Window Pollution**: In-chat cards render via Antigravity's `metadata.user_markdown` with an empty `systemMessage`, costing **0 LLM prompt tokens**. All 6 dashboard data, config, and backtest RPCs declare `_meta.ui.visibility: ["app"]`, keeping them completely hidden from the model.

---

## 4. Zero Latency Drag & Zero Process Leaks

1. **Four-Tier Cold/Hot Cache**:
   - **L0 Hot-Path Short-Circuit (`~2.5 ms`)**: Mid-turn tool loops skip disk I/O in memory; post-turn checks read only `WHERE idx > last_idx`.
   - **L1 Incremental Archive (`~45 ms` across 240+ DBs)**: Closed historical `.db` files are parsed once forever; refreshes inspect only active WAL-changed DBs; tier routing probes cache for **1 hour**.
   - **L2 Rolling Baselines (24h TTL)**: 14-day per-model baselines and Protobuf `think_tok + vis_tok == out_tok` schema checks run at most once per day.
   - **L3 On-Demand Replay (0 Idle Cost)**: 30-day custom rule backtests replay in-memory slices in milliseconds only when clicked.

<p align="center">
  <img src="./assets/anti-leak-lifecycle.svg" alt="Common Plugin Process Leaks vs. Model Watchdog 4-Layer Defense" width="96%" />
</p>

2. **Four-Layer Zero-Process-Leak Guarantee (AST-Enforced)**:
   - Pure-Go in-process read-only `modernc.org/sqlite` (`CGO_ENABLED=0`), with unit tests scanning the Go AST to forbid `"os/exec"` in production code;
   - Non-EOF streaming `json.NewDecoder` on hook `stdin` (exiting immediately on the root closing `}` without waiting for pipe `EOF`) + mutex-guarded `3.5s` fail-open self-exit timer;
   - POSIX in-place `exec` launcher (zero wrapper processes) paired with `Stdin EOF` and OS-native Unix / Windows kernel parent-exit watchdogs.

---

## 5. Flat Extensible Layout & CLI Reference

Adding a new stateful monitor + active guard requires only **1 new `cmd/watchdog/case_<name>.go` file** and **1 entry in `BuiltinCases`** — config persistence, CLI output, and UI cards render automatically without touching frontend TypeScript:

```text
antigravity-model-watchdog/
├── plugin.json                  # Schema-validated manifest (passes agy plugin validate --strict)
├── hooks.json / mcp_config.json # Lifecycle hooks & MCP App UI server wiring
├── scripts/                     # POSIX in-place `exec` & Windows lock-safe launchers
├── rules.d/                     # Declarative *.json custom rules (live-reloaded)
├── ui/                          # Vector-SVG bilingual UI (@modelcontextprotocol/ext-apps)
└── cmd/watchdog/
    ├── main.go / mcp.go         # CLI, streaming hook entrypoint & bounded stdio MCP server
    ├── parent_watch_*.go        # Unix & Windows kernel parent-exit orphan watchdogs
    ├── store_sqlite.go          # In-process read-only modernc.org/sqlite + protowire decoder
    ├── store_state.go           # Locale sync, L0 atomic markers, L1 archive & L2 baselines
    ├── case_registry.go         # Lightweight CaseDef registry + 30-day backtester
    └── case_*.go                # 5 self-contained built-in monitoring & protection modules
```

```bash
# CLI health summary, forced routing probe, and 30-day threshold backtest
~/.gemini/config/plugins/model-watchdog/bin/watchdog status
~/.gemini/config/plugins/model-watchdog/bin/watchdog probe --force
~/.gemini/config/plugins/model-watchdog/bin/watchdog backtest \
  --metric=think_ratio_pct --op="<" --threshold=15 --min-out=120 --model=neon --days=30

# Build from source (optional, requires Go 1.24+)
git clone https://github.com/threadshare/antigravity-model-watchdog.git
cd antigravity-model-watchdog && bash ./install.sh --from-source

# Official Antigravity Marketplace strict validation (0 errors, 0 warnings)
agy plugin validate --strict .
```

---

## License

[MIT](./LICENSE)
