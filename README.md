<p align="center">
  <img src="./assets/logo.png" alt="Model Watchdog Logo" width="92" height="92" />
</p>

<h1 align="center">Model Watchdog</h1>

<p align="center">
  <b>Spot when and why your AI coding model suddenly feels "dumber" in Google Antigravity — explained in plain language first, with 1-click opt-in guards to restore full quality.</b>
</p>

<p align="center">
  <b>English</b> · <a href="./README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Antigravity-Model%20Quality%20Monitor%20%2B%20UI-2563EB" alt="Antigravity Native Plugin"/>
  <img src="https://img.shields.io/badge/Default-Alert%20Only%20(Zero%20Mutation)-0EA5E9" alt="Alert Only Default"/>
  <img src="https://img.shields.io/badge/Process%20Leaks-Zero%20(Pure%20Go)-16A34A" alt="Zero Process Leaks"/>
  <img src="https://img.shields.io/badge/i18n-Auto%20Host%20Locale%20(EN%20%2F%20中文)-6366F1" alt="Automatic Host Locale"/>
  <img src="https://img.shields.io/badge/License-MIT-F59E0B" alt="MIT License"/>
  <a href="https://www.tensorblock.co/mcp/servers/github-threadshare-antigravity-model-watchdog-01227a92"><img src="https://mcp-index.tensorblock.co/v1/servers/github-threadshare-antigravity-model-watchdog-01227a92/badge.svg" alt="Indexed on TensorBlock MCP Index" /></a>
</p>

---

## 1. Why Your AI Coding Model Suddenly Feels "Dumber"

The most frustrating part of coding with AI isn't a clear error message — it's **silent quality degradation**. One day the model is sharp; the next morning it becomes sluggish, edits large files without reading them, or spawns helper subagents that return shallow, careless work. Because the UI is a black box, you can't tell whether your prompt was unclear or something degraded underneath.

<p align="center">
  <img src="./assets/concept-xray.jpg" alt="From Black-Box Guesswork to Clear Quality Diagnosis & 1-Click Fixes" width="92%" />
</p>

**Model Watchdog** diagnoses the **5 real causes of quality drops** in plain everyday language first — keeping low-level telemetry tucked neatly behind an optional **`</> Technical Details`** toggle for engineers who want the raw proof:

| What You Experience | Why Quality Dropped (Plain English) | How Watchdog Helps You Fix It | *(Technical Basis, On-Demand)* |
| :--- | :--- | :--- | :--- |
| **1. Helper subagents produce much weaker work than your main chat** | Even when your main chat uses a flagship model, spawned subagents can be silently assigned to a smaller lightweight model | **Subagent Downgrade Guard**: Alerts by default; enable **Auto-Guard** to **lock subagents to your main chat model** automatically | *Internal `"pro"` alias routing to lightweight `Helium`* |
| **2. Resuming a long chat overnight feels slow, shallow, and forgetful** | After a long chat sits idle, temporary memory expires; re-reading massive history slows replies and squeezes reasoning space | **Long-Chat Fatigue Check**: Highlights fatigued threads with **1-click `Copy /compact`**; optional pause reminder before sending (resend passes through) | *Expired server `KV Cache` causing `>64K` uncached prefill* |
| **3. Tool calls don't error out, yet code edits break logic** | Reasoning models occasionally stall and **skip internal thinking altogether**, dumping code or chaining edits blindly | **Skipped-Thinking Guard**: Flags zero-thinking replies; enable **Auto-Guard** to **pause consecutive tool loops** before files get wrecked | *`think_tok == 0` in `gen_metadata` on `High/XHigh` tiers* |
| **4. The model edits a large file by guessing without reading it** | A classic symptom of model fatigue: modifying an existing file in the current session without ever opening it first | **Unread File Edit Check**: Tracks blind-edit rates; enable **Auto-Guard** to **ask your confirmation** before unread large files are modified | *`edit_file` (>2.5 KB) with no prior session `read_file`* |
| **5. You picked a full flagship model, but answers feel downsized** | During peak load, the backend can route requests to a downsized variant suffix that differs from your UI picker | **Model Authenticity Check**: Compares what you selected against what actually served each reply, highlighting silent swaps | *UI `modelLabel` vs. SQLite `gen_metadata.model_str` (`-s`/`-lite`)* |

---

## 2. 30-Second Walkthrough (Live Radar Scan + 1-Click Smart Guard)

<p align="center">
  <img src="./assets/demo-en.gif" alt="Model Watchdog Live Radar Scan & 1-Click Smart Guard Walkthrough" width="96%" />
</p>

### Step 1: 1-Line Install (No Go Toolchain Needed)

**macOS & Linux:**
```bash
curl -fsSL https://raw.githubusercontent.com/threadshare/antigravity-model-watchdog/main/install.sh | bash
```

**Windows PowerShell:**
```powershell
irm https://raw.githubusercontent.com/threadshare/antigravity-model-watchdog/main/install.ps1 | iex
```

*(On macOS & Linux you can also install via the Antigravity CLI: `agy plugin install https://github.com/threadshare/antigravity-model-watchdog`; on native Windows use the PowerShell command above.)*

### Step 2: Open the Live Quality Radar — Diagnose & Fix in 1 Click

Open **Model Watchdog** from either entrypoint in the Google Antigravity App:
- **Left Global Sidebar**: Click **Model Watchdog** — the Watchdog radar sweeps your local conversations and lights up 5 quality signal blips sequentially.
- **Chat Side Pane (`+` menu)**: Click **`+` → Model Watchdog** next to any active chat to spot memory overload and attach 1-click diagnostic context to your next message.
- **1-Click Smart Guard (Safe Defaults)**: Every check starts in observe-only **`Alert Only`** mode (zero request mutation). Click **`1-Click Enable Smart Guard`** beside the radar to lock subagents onto your main model and guard against reckless unread or zero-thinking edits — then click **`Clean Up N Old Chats`** to jump to **`Chat Cleanup`** (complete with chat topic previews) and **`Copy /compact`** in one click.
- **Automatic Language Sync**: Reads Antigravity's `hostContext.locale` automatically (`English` or `简体中文`) for both the UI and in-chat notices, with a manual selector in the top-right corner.

### Step 3: Power-User Drill-Down — Granular Controls, `</>` Tech Proof & 30-Day Backtest

- **Click Any Radar Blip to Drill Down**: Clicking any radar signal blip (or the **`Advanced`** tab) jumps straight to granular `Off | Alert Only | Auto-Guard` switches and threshold controls for all 5 rules.
- **Raw Telemetry & Backtesting on Demand**: Toggle **`</> Technical Details`** to inspect the exact underlying fields (`pro → gemini-helium-tiered-xhigh`, `uncached_in > 64K`, `think_tok == 0`, `gen_metadata.model_str`), or test custom monitoring rules against 30 days of local logs in the built-in backtester.

---

## 3. Under the Hood (For Developers)

<p align="center">
  <img src="./assets/architecture-and-tiers.svg" alt="Five Degradation Scenarios and Four-Tier Cache Architecture" width="96%" />
</p>

1. **Zero Prompt-Token Cost & Four-Tier Cache (`~2.5 ms` Hot Path)**:
   - In-chat alerts render via `metadata.user_markdown` with an empty `systemMessage` (**0 LLM context tokens consumed**), and all 6 UI backend RPCs use `visibility: ["app"]`.
   - **L0 (`~2.5 ms`)** skips mid-turn disk I/O; **L1 (`~45 ms` across 240+ DBs)** permanently archives closed chats and caches routing probes for 1h; **L2 (24h TTL)** caches 14-day baselines; **L3** runs 30-day backtests in memory on demand.

<p align="center">
  <img src="./assets/anti-leak-lifecycle.svg" alt="Common Plugin Process Leaks vs. Model Watchdog 4-Layer Defense" width="96%" />
</p>

2. **Four-Layer Zero-Process-Leak Engineering (AST-Verified)**:
   - Pure-Go in-process read-only `modernc.org/sqlite` (`CGO_ENABLED=0`), AST-tested to forbid `"os/exec"` in production code;
   - Non-EOF streaming `json.NewDecoder` on hook `stdin` + mutex-guarded `3.5s` fail-open self-exit timer;
   - POSIX in-place `exec` launcher paired with `Stdin EOF` and OS-native Unix / Windows kernel parent-exit watchdogs.

```bash
# CLI status check, forced routing probe, and 30-day threshold backtest
~/.gemini/config/plugins/model-watchdog/bin/watchdog status
~/.gemini/config/plugins/model-watchdog/bin/watchdog probe --force
~/.gemini/config/plugins/model-watchdog/bin/watchdog backtest \
  --metric=think_ratio_pct --op="<" --threshold=15 --min-out=120 --model=neon --days=30

# Official Antigravity Marketplace strict validation (0 errors, 0 warnings)
agy plugin validate --strict .
```

---

## License

[MIT](./LICENSE)
