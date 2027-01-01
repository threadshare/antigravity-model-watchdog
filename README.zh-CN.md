<p align="center">
  <img src="./assets/hero-banner.svg" alt="Antigravity Model Watchdog" width="100%"/>
</p>

<p align="center">
  <a href="./README.md">English</a> · <b>简体中文</b>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Go-Static%20Binary%20(CGO__ENABLED%3D0)-00ADD8?logo=go&logoColor=white" alt="Go 静态单二进制"/>
  <img src="https://img.shields.io/badge/SQLite-Pure%20Go%20In--Process-10B981" alt="纯 Go 进程内 SQLite"/>
  <img src="https://img.shields.io/badge/Process%20Leaks-Zero%20(AST%20Verified)-22C55E" alt="零进程泄露"/>
  <img src="https://img.shields.io/badge/MCP%20App-Native%20UI%20Panel-6366F1" alt="原生 MCP App 面板"/>
  <img src="https://img.shields.io/badge/Marketplace-agy%20validate%20--strict-2563EB" alt="官方严格插件校验通过"/>
  <img src="https://img.shields.io/badge/License-MIT-FBBF24" alt="MIT License"/>
</p>

一个严格遵循 **Google Antigravity 原生插件 + MCP App UI 规范**（完全通过官方 `agy plugin validate --strict` 市场标准检测）、**默认仅监控（零侵入）、按需一键开启主动守护、零进程泄露**的 Go 原生模型健康监控与治理中心。

编译为单一 `CGO_ENABLED=0` 静态二进制并内嵌 `@modelcontextprotocol/ext-apps` 原生交互界面（支持面板右上角 **`中文 / EN`** 实时双语切换），在进程内只读解码本地 SQLite（`gen_metadata` 与 `executor_metadata`）及 `transcript.jsonl`，帮你实时看清并治理：

- **分级零思考识别（`think_tok == 0`）** —— 智能区分 `High`/`XHigh` 主力编码模型的真实思考锁死故障，与 `Medium` 动态档位 / 只读 `research` 子代理正常的快速直出（按会话聚合温和展示，拒绝狼来了式刷屏误报）
- **隔夜/重启/切模型导致 KV Cache 失效后的 `>64K` 冷加载与最佳 `/compact` 时机**
- **无公告静默后端切流变体（如 UI 显示 `XHigh`，实际路由至 `gemini-4-neon-s`）**
- **`"pro"` 语义档位别名静默映射至 `Helium` 及子代理 / Swarm / Workflow 级联降级**
- **模型退化期典型的“未读文件直接盲改（`Blind Edit`）”行为激增**
- **免编译自定义监控 Case 工坊（UI 或 `rules.d/*.json`）+ 一键回测本地近 30 天历史数据**

---

## 一键安装（无需本地安装 Go 环境）

### 方式一：一行命令预编译安装（推荐）

```bash
# macOS & Linux
curl -fsSL https://raw.githubusercontent.com/threadshare/antigravity-model-watchdog/main/install.sh | bash
```

```powershell
# Windows PowerShell
irm https://raw.githubusercontent.com/threadshare/antigravity-model-watchdog/main/install.ps1 | iex
```

安装脚本会自动识别系统与架构（`darwin/linux/windows` × `amd64/arm64`）、校验 `SHA256SUMS`、清除系统安全隔离标记（macOS `com.apple.quarantine` / Windows `Unblock-File`）、安全无缝热替换运行中二进制，部署至 `~/.gemini/config/plugins/model-watchdog` 并执行健康自检。

### 方式二：通过 Antigravity CLI 直接从 GitHub 安装（`agy plugin`）

```bash
agy plugin install https://github.com/threadshare/antigravity-model-watchdog
```

当通过 `agy plugin install` 或官方插件市场只读目录安装时，`scripts/run-watchdog.sh` / `scripts/run-watchdog.ps1` 会在首次 MCP 启动时自动下载校验对应平台的 Release 二进制并缓存至可写的 `${PLUGIN_DATA}/bin/`（离线且装有 Go 时自动回退本地编译）。

### 方式三：从源码编译安装（需本地 Go 1.24+）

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

## 一、产品设计：默认仅监控（0 篡改），确认开启才主动守护

所有模块开箱默认处于 **`👁 仅监控 (Monitor)`** 模式——只做本地只读取证与温和提示，**绝不静默改写你的工具参数或打断发送**。对于有明确客户端治理手段的风险，你可以在 **Model Watchdog** 面板（**左侧全局导航栏** 或 **聊天右侧分栏 `+` 菜单**）一键切至 **`🛡 主动守护 (Protect)`**：

<p align="center">
  <img src="./assets/architecture-and-tiers.svg" alt="默认监控与主动守护模式及四层缓存架构" width="100%"/>
</p>

| 模块 | 捕获什么问题 | 默认：`👁 仅监控` | 开启后：`🛡 主动守护` |
| :--- | :--- | :--- | :--- |
| **1. Pro 档位防降级** | `"pro"` 别名静默映射至 `Helium` 及向子代理/Swarm/Workflow 级联传染 | 仅记录事件并温和提醒，不改写任何调用参数 | 自动将 `invoke_subagent(pro)` 无感修正为 `inherit`、`swarm(pro)` 修正为父旗舰显示名；**上游修复后自动休眠直通**（7 天连续正常后仅弹一次退役提示，忽略不再打扰，回归自动唤醒） |
| **2. 冷长上下文 & `/compact` 治理** | 隔夜/重启/切模型导致服务端缓存失效后的 `>64K` 冷加载（高延迟 + 思考压缩高发区） | 发球前温和提示缓存已冷，且实测思考下滑时在回复底部弹 `/compact` 建议卡 | **发球前冷启动软熔断**：向已变冷超长会话发消息前先软暂停提醒一次 `/compact`（**若不想压缩，5 分钟内直接再发一次自动直通放行**，绝不卡死） |
| **3. 分级零思考失智保护** | 推理模型 `think_tok == 0` 锁死（表面仍输出合法 Tool JSON，实则不思考瞎改代码） | **智能分级**：`High`/`XHigh` 编码会话当场告警；`Medium` 动态档位或只读 `research` 子代理按会话折叠为温和观察（0 误报轰炸） | **多步工具循环自动踩刹车** *(仅针对 `High`/`XHigh` 强推理档位)*：一旦测到 `think_tok == 0`，当场终止本轮后续连续工具调用，防止改烂代码 |
| **4. 未读先改（盲改）防护** | 同一会话未读取已有文件（`>2.5 KB`，含 `read_file`/`view_file`/`view_code_item`/`view_file_outline`）就直接调用 `edit_file` | 静默统计各模型盲改率 | 对未读过的大文件直接修改时转为请求确认 (`decision: "ask"`)，取消确认不会误标为已读 |
| **5. 静默后端切流揭秘** | UI 显示名称与底层 `gen_metadata.model_str` 不一致（如 `neon-s` 缩水变体） | 对话内揭秘并在路由审计表高亮 | *(纯服务端路由行为，支持在「会话健康诊断」页一键附带诊断摘要至对话)* |

### 零上下文污染与 `<1 KiB` 轻量协议设计

- **告警卡片 0 模型 Token 消耗**：Hook 输出 `systemMessage: ""` 配合 `metadata.user_markdown`，只在前端向你渲染原生提示卡，完全不进入大模型的上下文窗口。
- **`<1 KiB` 极简轨迹载荷 + 内部接口完全隐藏**：`open_watchdog` 仅返回 `<1 KiB` 的 `lazyLoad` 轻量信封（远低于 Antigravity `1 MiB` 轨迹上限），面板数据拉取、配置保存、规则增删、30 天回测等 6 个内部接口均声明 `_meta.ui.visibility: ["app"]`，对大模型完全隐藏。

---

## 二、四层冷热缓存分级（哪些事绝不每次重复做）

| 层级 | 触发频率 | 实际执行内容 | 缓存与水位机制 | 实测耗时 |
| :--- | :--- | :--- | :--- | :--- |
| **L0 热路径短路** | 每次 Hook 触发 | `PreInvocation` 在 `invocationNum > 0`（轮内工具循环）纯内存直接跳过；`PostInvocation` 比对 `.db` + `.db-wal` 签名，只增量查询 `WHERE idx > last_idx`（首次挂载自动快进历史旧轮次） | 会话游标 + 并发安全独立标记文件 | **~2.5 ms** |
| **L1 增量归档与探测** | 打开/刷新面板 | 已结束的历史 `.db` **一生只解析一次**永久归档；刷新仅解析 WAL 变动的活跃库；档位路由探测缓存 **1 小时 TTL** | `$PLUGIN_DATA/rollup_cache.json` + `probe_cache.json` | **~40 ms** *(220+ 库)* |
| **L2 基线与协议自检** | **24 小时 TTL** | 14 天各模型 `think/out`、P50/P90 TTFT 基线 + Protobuf `think_tok + vis_tok == out_tok` 协议不变量校验 | `$PLUGIN_DATA/baselines_cache.json` | 热路径 **0 ms** |
| **L3 按需历史回测** | 点击回测按钮 | 直接在 L1 归档索引上毫秒级回放过去 30 天全部请求 | 内存切片快速扫描 | 平时 **0 开销** |

---

## 三、四重防进程泄露架构（Zero Process Leak）

<p align="center">
  <img src="./assets/anti-leak-lifecycle.svg" alt="常见插件进程泄露原因与 Watchdog 四重防泄露架构" width="100%"/>
</p>

1. **零外部子进程（AST 静态强制校验）**：SQLite 读取全部通过纯 Go `modernc.org/sqlite`（`CGO_ENABLED=0` + RFC 8089 只读 `file:` URI `?mode=ro&_pragma=query_only(1)`）在进程内完成，Protobuf 采用 Google 官方 `protowire` 解析。单测 `TestZeroExecImportsInProductionCode` 通过 Go AST 扫描所有生产代码，严禁导入 `"os/exec"`。
2. **非 EOF 流式读取 Stdin + `3.5s` 互斥硬超时**：Hook 使用 `json.NewDecoder` 读到根 JSON 右花括号 `}` 立即返回，**不等待管道 `EOF`**（彻底杜绝 Windows `cmd.exe` 或 Unix 句柄继承导致 `io.ReadAll` 永久挂起残留孤儿进程），并配 `3.5s` 互斥锁保护的硬超时放行退出（`PreToolUse` 输出 `{"decision":"allow"}`，其余输出 `{}`）。
3. **`exec` 原地替换与官方市场规范启动器**：Unix `hooks.json` 与 `mcp_config.json` 调用 `scripts/run-watchdog.sh`（符合市场打包保留 `scripts/` `0755` 权限与参数变量展开规范），脚本首行即通过 `exec` (`execve`) 将 `/bin/sh` 原地替换为静态二进制（单 PID、零残留包装进程）。
4. **跨平台内核级父进程孤儿看门狗**：MCP 服务在 `os.Stdin` `EOF`、`os.Stdout` 断管、Unix `SIGTERM/SIGINT/SIGHUP` + **每 3 秒 `ppid` 巡检**、以及 **Windows `OpenProcess` + `GetProcessTimes` + `WaitForSingleObject` 内核句柄监听**下毫秒级自毁退出。

---

## 四、代码目录结构与新 Case 扩展方式（扁平、好改、不过度设计）

```text
antigravity-model-watchdog/
├── plugin.json                  # 通过官方 Schema 与 agy validate --strict 校验的插件清单
├── hooks.json / mcp_config.json # 生命周期钩子与 MCP App 界面服务声明
├── scripts/
│   ├── run-watchdog.sh          # POSIX 0755 原地 exec 启动器 + PLUGIN_DATA 自动引导缓存
│   └── run-watchdog.ps1         # Windows PowerShell 启动器 + 无锁热更新引导
├── rules.d/                     # 免编译声明式 *.json 规则目录（动态热加载、不污染主配置）
├── ui/src/main.ts               # 双语 @modelcontextprotocol/ext-apps 面板前端源码
└── cmd/watchdog/
    ├── main.go                  # CLI 与 Hook 入口（非 EOF 流式 JSON + 3.5s 互斥硬超时）
    ├── mcp.go                   # 并发 16 MiB 限流防泄露 stdio MCP App 服务
    ├── parent_watch_unix.go     # Unix 信号与 3 秒 Getppid() 孤儿进程看门狗
    ├── parent_watch_windows.go  # Windows 内核 WaitForSingleObject + PID 复用校验看门狗
    ├── dashboard.go             # 元数据驱动面板快照（遍历 BuiltinCases 动态输出卡片）
    ├── store_sqlite.go          # modernc.org/sqlite 进程内只读查询 + 官方 protowire 解码
    ├── store_state.go           # 动态键值配置 (modes/params)、L0 原子标记、L1 归档、L2 基线
    ├── case_registry.go         # 简洁 CaseDef 注册表契约 + BuiltinCases 清单 + 30天回测器
    ├── case_pro_routing.go      # Case 1: Pro 别名静默路由 Helium 与子代理级联防降级
    ├── case_cold_compact.go     # Case 2: >64K 冷上下文检测与 /compact 发球前软熔断（重发直通）
    ├── case_zero_thinking.go    # Case 3: 分级零思考保护（High/XHigh 硬故障刹车 vs Medium/子代理温和观察）
    ├── case_blind_edit.go       # Case 4: 未读先改（盲改文件）追踪与二次确认保护
    └── case_backend_variant.go  # Case 5: 静默后端变体揭秘（如 neon-s / 跨家族偏移）
```

后续补充新 Case 有两条顺手的路径：
1. **纯指标型新特征（免编译）**：直接在面板「自定义监控 Case 工坊」点选（或往 `rules.d/` 放一个 JSON），一键回测近 30 天本地命中率后立即启用。
2. **带主动修复/拦截动作的新 Case（单文件扩展，免改前端）**：只需新建 `cmd/watchdog/case_<name>.go` 填一个 `CaseDef`（按需实现 `OnPreInvoke` / `OnTurnMetric` / `OnPreTool` 中任意一个），往 `case_registry.go` 的 `BuiltinCases` 加一行——**配置读写、CLI 状态、7 天统计、以及 GUI 界面上的三态开关卡片和参数下拉框全部自动生成，连前端 TypeScript 都不用碰**。

---

## 五、命令行用法与官方市场合规自检（CLI）

```bash
# macOS / Linux 命令行查询与 30 天历史回测
~/.gemini/config/plugins/model-watchdog/bin/watchdog status
~/.gemini/config/plugins/model-watchdog/bin/watchdog probe --force
~/.gemini/config/plugins/model-watchdog/bin/watchdog backtest \
  --metric=think_ratio_pct --op="<" --threshold=15 --min-out=80 --model=neon --days=30

# Google Antigravity 官方插件市场严格标准检测（0 Error, 0 Warning）
agy plugin validate --strict .
```

```powershell
# Windows PowerShell 命令行查询与回测
& "$HOME\.gemini\config\plugins\model-watchdog\bin\watchdog.exe" status
& "$HOME\.gemini\config\plugins\model-watchdog\bin\watchdog.exe" backtest --metric=model_str --op=contains --pattern=-s --days=30
```

---

## 开源协议

[MIT](./LICENSE)
