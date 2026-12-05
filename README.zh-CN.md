# 框选直达 · Frame & Send（DSH 插件）

**不用再截图、复制、粘贴。**

不用开截图工具、不用存文件、不用切窗口、粘贴完再打一段解释「你看这里」。按 `Alt+Shift+B`、框一下你正在看的那块、说一句、回车——图已经在消息里了，连它来自哪个窗口、上面写了什么，一起带过去。

Windows 上的 DeepSeek Harness 插件：你看到什么，agent 就看到什么。

![框选](docs/images/overlay-en.png)

截图、窗口标题/进程/路径、选区内的 UI 文本、本地 OCR，一起打包成一条普通用户消息发给当前会话。全部本地完成，OCR 用 `Windows.Media.Ocr`，不联网、不额外调模型。

- 包名：`dsh-frame-and-send`（0.3 起；旧 id `dsh-digital-bounty` 会在安装时自动清理）
- 数据目录：`%DSH_HOME%\frame-and-send\`
- 平台：Windows 10/11 + DeepSeek Harness 桌面版

## 安装

**插件页 URL 安装（推荐）**：

```
https://codeload.github.com/ysh-droid/dsh-frame-and-send/tar.gz/refs/tags/v0.3.2
```

或从仓库本地装：

```powershell
git clone https://github.com/ysh-droid/dsh-frame-and-send
cd dsh-frame-and-send
node install.mjs                 # 复制到 profile 并登记 bundle
node install.mjs --uninstall     # 卸载
```

装完 **重启一次 DSH**（bundle 列表只在启动时读，会话不会丢）。

安装是**自包含**的：profile 的 `node_modules/` 里的副本就是安装本体，不会往 profile 写指向当前目录的 `file:` 依赖。所以拔掉 U 盘 / 外置盘、或删掉仓库目录，都不会影响 DSH 启动与新建对话。只有开发插件、想让 profile 跟着工作副本变时才用 `--link`。

## 四种触发方式

| 方式 | 操作 |
|---|---|
| 全局热键 | `Alt+Shift+B`（可改，最多 3 个） |
| 会话头部按钮 | 对话右上角「更多」左边的准星，**点一下直接框选**；右键开设置 |
| 命令 | `/bounty`（显示状态并起一次框选） |
| Agent 工具 | `bounty_capture`（agent 需要看屏幕时调用） |

## 面板操作（都可在设置里改键）

| 键 | 动作 |
|---|---|
| 拖动 | 框选（Esc / 右键取消） |
| `Enter` | 发送（空输入会被拦下） |
| `Ctrl+T` | 再截一张（多张一起带上并编号） |
| `Ctrl+A` | 给上一张加备注 |
| `Tab` / `Shift+Tab` | 切换目标会话 |
| `↑` / `↓` | 翻输入历史 |
| 拖动面板 | 移动位置，松手记住 |

![面板](docs/images/panel-zh.png)

## 语言

面板文案、prompt 章节标题、设置界面都支持 **8 种语言**（每种 151 条，共 1208 条译文）：

`简体中文` / `繁體中文` / `English` / `日本語` / `한국어` / `Español` / `Français` / `Deutsch`

认不出的语言码回退英文；`zh-CN`/`zh-Hans` 归到 `zh`，`zh-Hant`/`zh-HK` 归到 `zh-TW`。

## 设置

三个入口，同一份 `%DSH_HOME%\frame-and-send\settings.json`：

1. 设置 →「框选直达」（表单里也有「现在框选」）
2. 插件页 →「框选直达」卡片 → 打开设置
3. 右键会话头部的准星按钮

![设置](docs/images/settings-zh.png)

关键项：

| 设置 | 说明 |
|---|---|
| 全局热键 | **点一下再按组合键**即可录制；最多 3 个；无修饰键会被拒绝 |
| 测试热键 | 真注册一次，告诉你这个键是不是空的 |
| 面板内键位 | 派发 / 再截一张 / 加备注 / 下一个目标 / 上一个目标 / 取消，各自可录 |
| 面板透明度 / 宽度 / 距选区 | 0.55–1 / 560–900px / 0–80px，防止挡住要看的字 |
| 记住面板位置 | 拖动后记住，可一键重置 |
| 输入历史 | 0–20 条 |
| 默认目标 | 新建对话（默认）/ 最新 / 排队 / 固定会话 |
| 派发前询问工作目录 | **默认关**（开了会多一步确认） |
| 上下文 | 本地 OCR / 窗口全文 / 附带截图；窗口全文上限默认 2000 字符 |

## 排障

| 现象 | 处理 |
|---|---|
| 热键没反应 | 看 `/frame-and-send/state` 的 `ready` / `lastError`；`restarts` 很大说明助手在反复崩，读 `runs\helper.log` |
| 设置按钮没反应 / 保存不生效 | 宿主半区还是升级前的进程：重启 DSH（或插件开关一次）后刷新页面；设置页会显示黄色提示 |
| 「实际热键」和你填的不一样 | 被别的软件占用后自动降级了；用「测试热键」确认 |
| Enter 没发出去 | 检查「派发前询问工作目录」是否被打开 |
| 面板挡住内容 | 调低透明度 / 拖动 / 收窄 |

## 限制

- 仅 Windows（WinForms + UI Automation + Windows.Media.Ocr）。
- Chromium/Electron 应用常只有一个 `Document`，UI 文本会退化成整窗；给目标应用加 `--force-renderer-accessibility` 会好很多。
- 小字 OCR 会认错，关键判断以截图为准。
- 混合 DPI 多屏目前是一个覆盖层盖住整个虚拟屏，按屏分窗是后续计划。
- 助手是 PowerShell 进程，冷启动后第一次框选约 1–2 秒。

完整英文说明（含协议、路由、架构）见 [README.md](README.md)。
