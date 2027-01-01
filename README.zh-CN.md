<p align="center">
  <img src="./assets/logo.png" alt="Model Watchdog Logo" width="92" height="92" />
</p>

<h1 align="center">Model Watchdog</h1>

<p align="center">
  <b>专治 Google Antigravity「模型突然降智 / 回复变水」的本地体检仪与自救开关——用人话告诉你为什么变笨了，并支持一键恢复满血状态。</b>
</p>

<p align="center">
  <a href="./README.md">English</a> · <b>简体中文</b>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Antigravity-防降智体检%20%2B%20原生面板-2563EB" alt="Antigravity Native Plugin"/>
  <img src="https://img.shields.io/badge/默认模式-仅提醒%20(零改写零打断)-0EA5E9" alt="默认零侵入"/>
  <img src="https://img.shields.io/badge/后台进程泄露-0%20(纯%20Go%20单文件)-16A34A" alt="零进程泄露"/>
  <img src="https://img.shields.io/badge/多语言-自动跟随客户端%20(中文%20%2F%20EN)-6366F1" alt="中英双语自动适配"/>
  <img src="https://img.shields.io/badge/License-MIT-F59E0B" alt="MIT License"/>
  <a href="https://www.tensorblock.co/mcp/servers/github-threadshare-antigravity-model-watchdog-01227a92"><img src="https://mcp-index.tensorblock.co/v1/servers/github-threadshare-antigravity-model-watchdog-01227a92/badge.svg" alt="Indexed on TensorBlock MCP Index" /></a>
</p>

---

## 一、为什么有时候你会觉得 AI 突然“降智”了？

平时用 AI 写代码时，最让人抓狂的不是报错，而是**“暗中降质（降智）”**：明明昨天还很聪明，今天突然反应巨慢、不看上下文就乱改文件、或者派出去查代码的助手回答特别敷衍。因为界面是个黑盒，你根本分不清是自己没写清楚，还是模型底层出了状况。

<p align="center">
  <img src="./assets/concept-xray.jpg" alt="从黑盒盲猜降智到实时体检与一键自救" width="92%" />
</p>

**Model Watchdog** 的作用只有一件事：**把导致“降智 / 降质”的 5 种真实原因直接摆到台面上**。面板默认全部使用直白易懂的语言展示体检结论（不堆砌晦涩参数；想深究底层数据的开发者可随时点面板上的 `</> 显示技术原理` 展开查看）：

| 你感受到的“降智”现象 | 为什么会变笨？（人话原因） | Watchdog 怎么帮你解决？ | *(底层技术原理，可按需展开)* |
| :--- | :--- | :--- | :--- |
| **1. 派出去干活的「分身助手（子代理）」明显比主对话笨** | 主对话虽然选了聪明的大模型，但派分身助手拆任务时，系统默认可能悄悄换成轻量小模型顶替 | **分身掉档保护**：默认提醒；开启守护后**自动让所有分身助手继承主对话大模型**（官方修复后自动停用） | *内部 `"pro"` 别名被路由至轻量级 `Helium`* |
| **2. 老对话隔了一晚或重启后接着聊，又慢又水** | 对话聊太长且搁置过久后，临时记忆失效；重读整段长历史会挤压模型的思考空间 | **长对话瘦身提醒**：标出易变笨的老对话，**一键复制 `/compact` 瘦身恢复满血**；可选发消息前提醒一次（重发直通） | *服务端 `KV Cache` 过期触发 `>64K` 冷预填* |
| **3. 代码表面没报错，逻辑却越改越乱** | 深度推理模型偶发“偷懒卡壳”，跳过内部思考直接甩出代码或连环调工具 | **跳过思考保护**：抓到“零思考回复”当场提醒；开启保护后**自动暂停连环改代码**防止改烂项目 | *`High/XHigh` 回复中 `think_tok == 0`* |
| **4. 根本没看文件，凭印象就瞎改大文件** | 模型退化期的典型坏习惯：在当前对话没读过某个大文件就直接动手修改，破坏原有功能 | **未读盲改拦截**：后台统计盲改频率；开启保护后**改未读大文件前先弹窗让你确认**（拒绝即可逼它先读文件） | *会话无 `read_file` 记录且 `>2.5 KB` 的 `edit_file`* |
| **5. 界面明明选的满血模型，体感却像减配版** | 高峰期后台实际接单的模型可能切成了带缩水后缀的减配版本，货不对板 | **后台模型验真**：实时核对“界面选的模型”与“后台真正在跑的模型”，货不对板立刻标黄 | *比对 UI 标签与 SQLite `gen_metadata.model_str`（如 `-s`）* |

---

## 二、30 秒上手教程（雷达扫描 + 一键守护动态演示）

<p align="center">
  <img src="./assets/demo-zh.gif" alt="Model Watchdog 雷达扫描体检与一键防降智守护动态演示" width="96%" />
</p>

### 第 1 步：一行命令安装（无需安装 Go 环境）

**macOS & Linux：**
```bash
curl -fsSL https://raw.githubusercontent.com/threadshare/antigravity-model-watchdog/main/install.sh | bash
```

**Windows PowerShell：**
```powershell
irm https://raw.githubusercontent.com/threadshare/antigravity-model-watchdog/main/install.ps1 | iex
```

*(macOS / Linux 也可直接用 Antigravity CLI 安装：`agy plugin install https://github.com/threadshare/antigravity-model-watchdog`；原生 Windows 请使用上方 PowerShell 命令)*

### 第 2 步：打开即「雷达体检」—— 信号点逐个亮起，小白一键自救

安装后在 Google Antigravity 客户端中有两个入口可随时打开 **Model Watchdog**：
- **左侧全局导航栏**：点击 **Model Watchdog**，雷达会自动扫描全部历史会话，5 个降智信号点依次亮起定位隐患；
- **聊天右侧分栏（推荐）**：点击聊天右上角 **`+` → Model Watchdog**，边写代码边看当前对话是否过载，还能一键把诊断附带到下一条消息里；
- **一键开启防降智守护**：默认全部处于 **`仅提醒`**（零改写、零打断）；普通用户无需研究规则细节，直接在雷达旁点击 **`一键开启防降智守护`** 即可自动锁定分身大模型并拦截零思考连环改码与未读盲改，再点 **`去给 N 个老对话瘦身`** 跳转至 **`老对话瘦身`** 列表（自带各对话主题摘要与记忆冷却提示），一键点击 **`复制瘦身指令 (/compact)`** 恢复满血。
- **自动匹配客户端语言**：面板通过官方 `hostContext.locale` 自动识别软件当前是中文还是英文（聊天框提示卡也自动同步），右上角也可手动切换。

### 第 3 步：高级玩家按需下钻 —— 5 项独立细控 + `</>` 技术原理 + 30 天回测

- **点击任意雷达信号点直达细项**：想精细掌控的高级用户，直接点击雷达上的任意信号点（或顶部 **`高级细项`** 标签），即可单独设置每一项为 `关闭` / `仅提醒` / `自动保护` 并微调对话长度与搁置时长阈值。
- **按需展开底层证据**：点击 **`</> 显示技术原理`** 即可查看每一项对应的底层字段（如 `pro → gemini-helium-tiered-xhigh`、`uncached_in > 64K`、`think_tok == 0`、`gen_metadata.model_str`）；底部还内置 **自定义规则工作台与 30 天本机历史回测**。

---

## 三、技术细节（给关心底层实现与性能的开发者）

<p align="center">
  <img src="./assets/architecture-zh.svg" alt="五大降智场景与四层冷热缓存架构" width="96%" />
</p>

### 1. 零上下文污染 & 四层冷热缓存（绝不拖慢对话）

- **提醒卡 0 Token 消耗**：聊天框内的提示卡使用原生 `metadata.user_markdown` 渲染，只给你看，**不进入大模型的上下文窗口**；面板内部接口均声明 `visibility: ["app"]`，对模型完全隐藏。
- **拒绝重复扫库**：
  - **L0 热路径短路（`~2.5 ms`）**：同一轮内的连续工具调用纯内存跳过；每轮结束仅按游标读取最新一条记录。
  - **L1 历史永久归档（`~45 ms` 扫完 240+ 会话库）**：已结束的历史 `.db` 一生只解析一次，刷新面板仅读取有新消息的活跃对话；路由探测结果缓存 **1 小时**。
  - **L2 14 天日常基线（24 小时更新）** & **L3 按需 30 天回测（平时 0 开销）**。

### 2. 四重零进程泄露保障（单测 AST 强制校验）

<p align="center">
  <img src="./assets/anti-leak-zh.svg" alt="常见插件进程泄露根源与 Model Watchdog 四重防护" width="96%" />
</p>

- **纯 Go 进程内只读 SQLite（`CGO_ENABLED=0`）**：不拉起任何外部 `sqlite3` / `python` 子进程，单测静态扫描 AST 严禁引入 `os/exec`；
- **非 EOF 流式 JSON 读取 + `3.5s` 硬超时自退出**：Hook 读完根 JSON 右花括号立即返回，不死等管道关闭；
- **无残留启动与跨平台父进程看门狗**：POSIX `exec` 原地替换进程（单 PID），配合 `Stdin EOF` 及 Unix / Windows 内核级父进程退出监听。

### 3. 扁平代码结构与命令行参考

需要扩展新的降智检测场景时，只需在 `cmd/watchdog/` 下新增一个 `case_<name>.go` 并注册一行，配置读写、CLI 和前端卡片均自动生成：

```bash
# 命令行查看健康摘要、强制刷新路由探测、或回测 30 天历史数据
~/.gemini/config/plugins/model-watchdog/bin/watchdog status
~/.gemini/config/plugins/model-watchdog/bin/watchdog probe --force
~/.gemini/config/plugins/model-watchdog/bin/watchdog backtest \
  --metric=think_ratio_pct --op="<" --threshold=15 --min-out=120 --model=neon --days=30

# 官方插件市场严格标准校验（0 Error, 0 Warning）
agy plugin validate --strict .
```

---

## 开源协议

[MIT](./LICENSE)
