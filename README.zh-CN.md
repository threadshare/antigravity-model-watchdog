<p align="center">
  <img src="./assets/logo.png" alt="Model Watchdog Logo" width="92" height="92" />
</p>

<h1 align="center">Model Watchdog</h1>

<p align="center">
  <b>看清每一次回复背后的真实思考量、缓存冷热与实际执行模型——默认零侵入仅监控，按需一键开启主动保护。</b>
</p>

<p align="center">
  <a href="./README.md">English</a> · <b>简体中文</b>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Antigravity-Native%20Plugin%20%2B%20MCP%20App-2563EB" alt="Antigravity Native Plugin"/>
  <img src="https://img.shields.io/badge/Go-Static%20Binary%20(CGO__ENABLED%3D0)-00ADD8?logo=go&logoColor=white" alt="Go 静态单二进制"/>
  <img src="https://img.shields.io/badge/Process%20Leaks-Zero%20(AST%20Verified)-16A34A" alt="零进程泄露"/>
  <img src="https://img.shields.io/badge/i18n-Auto%20Host%20Locale%20(中文%20%2F%20EN)-6366F1" alt="中英双语自动适配"/>
  <img src="https://img.shields.io/badge/License-MIT-F59E0B" alt="MIT License"/>
</p>

---

## 一、这个插件解决什么问题？

在日常使用 AI 写代码时，最让人头疼的往往不是报错，而是**“黑盒退化”**——有时候你明显感觉模型突然变慢、变笨、不看上下文就乱改代码，却分不清是自己提示词没写好，还是底层状态出了问题。

<p align="center">
  <img src="./assets/concept-xray.jpg" alt="从黑盒盲猜到实时推理与路由透视" width="92%" />
</p>

**Model Watchdog** 直接只读解析客户端本地的会话遥测记录（`gen_metadata` 与 `transcript.jsonl`），把原本看不见的底层运行状态变成直观面板，并针对每一类问题提供**可选的客户端自救开关**：

| 你在日常使用中遇到的现象 | 背后的真实原因 | Model Watchdog 怎么帮你解决 |
| :--- | :--- | :--- |
| **隔了一晚或重启后接着聊长对话，突然又慢又笨** | 服务端 KV 缓存已过期，重新冷加载 `>64K` 历史上下文极易引发高延迟与思考预算被压缩 | 自动标出**缓存已冷的长对话**，一键复制 `/compact`；开启保护后可在发消息前先暂停提醒一次（5 分钟内重发自动放行） |
| **工具调用表面没报错，代码却不经思考越改越乱** | `High` / `XHigh` 推理模型偶发 `think_tok == 0`（思考归零），或根本没读文件就直接调 `edit_file` 盲改 | 实时追踪**思考 Token 占比**（智能排除 `Medium` 与只读子代理的正常直出）；开启保护后遇到零思考或未读改大文件时自动暂停确认 |
| **主对话选了旗舰模型，派出的子代理却明显变弱** | 子代理或工作流传入 `"pro"` 别名时，被服务端静默分配到了轻量模型 `Helium` | 每小时自动探测 `"pro"` 真实去向；开启保护后自动将子代理 `"pro"` 参数修正为继承当前主会话模型（上游修复后自动停用） |
| **界面选的是 `XHigh`，怀疑实际跑在了缩水模型上** | 客户端界面只显示所选标签，未展示底层实际接单的 `model_str` | 实时核对**界面所选模型 vs 实际执行引擎**，一旦出现跨家族偏移或 `-s` / `-lite` 等未公告变体立即标记 |

---

## 二、30 秒上手教程（实机动态演示）

<p align="center">
  <img src="./assets/demo-zh.gif" alt="Model Watchdog 5 步使用演示" width="96%" />
</p>

### 第 1 步：一行命令安装（无需本地安装 Go 环境）

**macOS & Linux：**
```bash
curl -fsSL https://raw.githubusercontent.com/threadshare/antigravity-model-watchdog/main/install.sh | bash
```

**Windows PowerShell：**
```powershell
irm https://raw.githubusercontent.com/threadshare/antigravity-model-watchdog/main/install.ps1 | iex
```

*(也支持通过 Antigravity CLI 直接安装：`agy plugin install https://github.com/threadshare/antigravity-model-watchdog`)*

### 第 2 步：在客户端打开面板（自动匹配中英文界面）

安装完成后无需复杂配置，在 Google Antigravity 客户端中有两个入口可直接打开 **Model Watchdog**：
- **左侧全局导航栏**：点击 **Model Watchdog** 查看全局多会话健康大盘；
- **聊天右侧分栏（推荐）**：点击聊天窗口右上角分栏 **`+` 按钮 → Model Watchdog**，边写代码边查看当前会话缓存状态，还支持一键将某条异常会话的体检摘要附加到下一条消息中。
- **多语言自动同步**：面板通过 MCP Apps 标准接口（`hostContext.locale`）自动读取客户端当前语言（中文或英文），并同步至对话内提醒文案；也可在面板右上角手动固定为 `简体中文` 或 `English`。

### 第 3 步：默认安心观察，有需要再开「主动保护」

- **默认状态（`仅监控`）**：全部 5 项内置规则默认均为**零参数改写、零阻断**模式，你可以放心当作纯粹的“模型健康体检仪”使用。
- **开启保护（`主动保护`）**：当你希望客户端自动帮你拦截子代理降级、未读改大文件或冷启动长会话时，在面板第一页把对应规则切到 **`主动保护`** 即可立即生效。
- **自定义规则与 30 天回测**：遇到新的疑似降智特征，可以在面板底部直接设置指标阈值（如 `思考占比 < 15%` 或 `后端模型 ID 包含 -s`），点击 **`回测近 30 天`** 立即查看本机历史命中样本，确认靠谱后再保存启用。

---

## 三、五大内置规则与四层缓存设计

<p align="center">
  <img src="./assets/architecture-zh.svg" alt="产品模式与四层冷热缓存架构" width="96%" />
</p>

| 规则名称 | 默认：`仅监控` | 开启后：`主动保护` |
| :--- | :--- | :--- |
| **Pro 别名路由保护** | 记录降级调用并提示，不修改工具参数 | 自动将 `invoke_subagent(pro)` 改写为 `inherit`、`swarm(pro)` 改写为父模型显示名；上游连续正常后自动转入待机 |
| **长对话冷缓存提醒** | 缓存失效且思考率下滑时，在回复底部提示 `/compact` | 向已变冷超长对话发送消息前先暂停提醒一次 `/compact`（**5 分钟内重发自动放行**，绝不卡死） |
| **深度推理零思考保护** | `High` / `XHigh` 出现零思考回复时对话内提示；`Medium` 与只读 `research` 子代理仅静默记录 | `High` / `XHigh` 在连续工具调用中出现零思考时自动暂停后续操作，防止盲目改坏多个文件 |
| **大文件未读修改确认** | 后台统计各模型未读直改频率，不打断操作 | 修改当前会话未读取过的大文件（`> 2.5 KB`）前转为请求用户确认 (`decision: "ask"`) |
| **后端模型一致性审计** | 比对界面所选模型与实际 `model_str`，在对话与路由表中标记偏移变体 | *(服务端内部路由不支持客户端强行改写，提供一键附加诊断能力)* |

> **零上下文 Token 污染**：对话内的提醒卡片采用 Antigravity 原生 `metadata.user_markdown`（配合空 `systemMessage`）渲染，**只展示给你看，完全不消耗大模型的上下文窗口 Token**；面板内部使用的 6 个数据与配置接口均声明 `visibility: ["app"]`，对大模型完全隐藏。

---

## 四、为什么不会卡顿，也不会泄露后台进程？

许多本地监控类插件容易因为每次触发 Hook 都全量扫库或拉起外部脚本而在后台残留大量孤儿进程。Model Watchdog 在工程上做了两套硬约束：

1. **四层冷热缓存（拒绝重复计算）**：
   - **L0 热路径短路（`~2.5 ms`）**：同一轮内的连续工具调用纯内存直接跳过；每轮结束仅按水位读取最新一行 `WHERE idx > last_idx`。
   - **L1 增量会话归档（`~45 ms` 扫完 240+ 会话库）**：已结束的历史 `.db` 只解析一次永久缓存，刷新面板仅增量读取有新写入的活跃库；档位路由探测结果缓存 **1 小时**。
   - **L2 滚动基线缓存（24 小时 TTL）**：14 天模型基线与 Protobuf 协议自检每天仅更新一次。
   - **L3 按需回测（平时 0 开销）**：点击回测按钮时直接在内存归档切片上毫秒级回放。

<p align="center">
  <img src="./assets/anti-leak-zh.svg" alt="常见插件进程泄露根源与 Model Watchdog 四重防护" width="96%" />
</p>

2. **四重零进程泄露保障（单测强制校验）**：
   - 纯 Go 进程内只读 `modernc.org/sqlite`（`CGO_ENABLED=0`），单测通过 Go AST 静态扫描严禁生产代码引入 `os/exec`；
   - Hook 采用非 EOF 流式 JSON 解码（读完根对象 `}` 立即退出，不死等管道关闭）+ `3.5s` 互斥硬超时自动放行退出；
   - 启动器使用 POSIX `exec` 原地替换进程（0 包装壳残留），配合 `Stdin EOF` 与 Unix / Windows 内核级父进程退出监听。

---

## 五、目录结构与扩展新规则（单文件即插即用）

代码保持扁平清晰的单包结构，后续新增一条带主动修复能力的规则只需新建一个 `cmd/watchdog/case_<name>.go` 并注册一行，**配置持久化、CLI 状态和前端 UI 卡片会自动生成，无需修改前端代码**：

```text
antigravity-model-watchdog/
├── plugin.json                  # 官方 Schema 校验清单（通过 agy plugin validate --strict）
├── hooks.json / mcp_config.json # 生命周期钩子与 MCP App 面板服务配置
├── scripts/                     # POSIX exec 原地启动器与 Windows 无锁热更新启动器
├── rules.d/                     # 免编译声明式 *.json 自定义规则目录（热加载）
├── ui/                          # 双语无 Emoji 矢量图标前端源码 (@modelcontextprotocol/ext-apps)
└── cmd/watchdog/
    ├── main.go / mcp.go         # CLI、流式 Hook 入口与防泄露 stdio MCP 服务
    ├── parent_watch_*.go        # Unix / Windows 跨平台父进程退出看门狗
    ├── store_sqlite.go          # 纯 Go 进程内只读 SQLite + 官方 protowire 解码
    ├── store_state.go           # 多语言配置、L0 原子标记、L1 增量归档与 L2 基线缓存
    ├── case_registry.go         # CaseDef 轻量注册表 + 30 天历史回测引擎
    └── case_*.go                # 5 大独立内置规则实现（各自独立成单文件）
```

### 命令行与源码编译参考

```bash
# 命令行查看实时健康状态、强制刷新路由探测、或回测自定义阈值
~/.gemini/config/plugins/model-watchdog/bin/watchdog status
~/.gemini/config/plugins/model-watchdog/bin/watchdog probe --force
~/.gemini/config/plugins/model-watchdog/bin/watchdog backtest \
  --metric=think_ratio_pct --op="<" --threshold=15 --min-out=120 --model=neon --days=30

# 从源码编译安装（需本地 Go 1.24+）
git clone https://github.com/threadshare/antigravity-model-watchdog.git
cd antigravity-model-watchdog && bash ./install.sh --from-source

# 官方插件市场严格标准校验（0 Error, 0 Warning）
agy plugin validate --strict .
```

---

## 开源协议

[MIT](./LICENSE)
