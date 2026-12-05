# Frame & Send · 框选直达

**Stop screenshotting and pasting.**

You don't reach for a screenshot tool, save a file, switch windows, paste it, and then type a paragraph explaining what the other side is supposed to notice. You press `Alt+Shift+B`, drag a box around whatever you are looking at, type one line, press Enter — and the picture is already inside the message, together with the window it came from and the text on it.

A DeepSeek Harness plugin for Windows. The agent sees what you see, the moment you ask.

[![Install from URL](https://img.shields.io/badge/install-plugin%20manager-ff4d4f)](https://github.com/ysh-droid/dsh-frame-and-send)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0078d4)](#requirements)
[![Languages](https://img.shields.io/badge/UI-8%20languages-43d67f)](#languages)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

![Framing a region on screen](docs/images/overlay-en.png)

---

## The loop this deletes

Every time you want to show an agent something on your screen, the ritual is the same: open a screenshot tool, drag, save, find the file, switch back, paste, then explain — and if you need a second look, do it all again for the next shot.

| What you do today | What happens here |
|---|---|
| take a screenshot | you never open a screenshot tool |
| save it somewhere | nothing is saved by hand |
| switch windows, paste | the image is already in the message |
| retype the context | window title, pid, exe, rect, UI text and OCR ride along |
| "look again at this other thing" | `Ctrl+T` adds a second shot, `Ctrl+A` annotates it |

The screenshot still exists — you just don't take it. The hotkey does, crops it, reads the text on it, and hands it to the chat as an ordinary user message.

```text
Alt+Shift+B → drag a box → type one line → Enter
```

## Screenshots

Framing: the screen freezes, everything outside the box dims, and the hint shows the hotkey that is *actually* registered.

![Overlay](docs/images/overlay-en.png)

The one-line panel opens under (or above) the selection. It can be dragged, widened, made translucent, and every key in it is rebindable.

![Panel](docs/images/panel-en.png)

![Panel in Chinese](docs/images/panel-zh.png)

![Panel in Japanese](docs/images/panel-ja.png)

Settings — hotkey recorder, panel geometry, in-panel keys, delivery target, extra context:

![Settings](docs/images/settings-en.png)

The same page in Chinese. The capture panel and the prompt headings follow the language setting too:

![Settings in Chinese](docs/images/settings-zh.png)

## Install

### From the plugin manager (recommended)

DeepSeek Harness → **插件 / Plugins** → install from URL → paste:

```
https://codeload.github.com/ysh-droid/dsh-frame-and-send/tar.gz/refs/tags/v0.3.2
```

The package ships a `dsh.install` block, so the market and the plugin manager can resolve the tarball, the zip or the git URL directly:

```json
"dsh": {
  "install": {
    "preferred": "tarball",
    "tarball": "https://codeload.github.com/ysh-droid/dsh-frame-and-send/tar.gz/refs/tags/v0.3.2",
    "zip": "https://codeload.github.com/ysh-droid/dsh-frame-and-send/zip/refs/tags/v0.3.2",
    "git": "https://github.com/ysh-droid/dsh-frame-and-send.git"
  }
}
```

### From a clone

```powershell
git clone https://github.com/ysh-droid/dsh-frame-and-send
cd dsh-frame-and-send
node install.mjs                  # copy into the profile + register the bundle
node install.mjs --uninstall      # remove
```

Then **restart DeepSeek Harness once** — the bundle list is read at boot. Chat sessions are persisted, so nothing is lost.

`install.mjs` is idempotent and also cleans up the pre-0.3 package id (`dsh-digital-bounty`), so an upgrade cannot load the plugin twice.

The install is **self-contained**: the copy under the profile's `node_modules/` is the install, and no `file:` dependency on this checkout is written. The drive you cloned into — a USB disk, an external SSD — can be unplugged later without breaking the harness. Use `--link` only when you are developing the plugin and want the profile to follow your working copy.

### Requirements

| | |
|---|---|
| OS | Windows 10 / 11 |
| Harness | DeepSeek Harness desktop (bundle plugins + web UI) |
| Runtime | Windows PowerShell 5.1 (ships with Windows); Node ≥ 20 for the installer |
| Screen | any; mixed-DPI multi-monitor works but uses one overlay across the virtual screen |

## Use

### Four ways to start a capture

| Trigger | How |
|---|---|
| Global hotkey | `Alt+Shift+B` — up to three hotkeys, each probed and registered individually |
| Header button | the crosshair left of **More** in the chat header — one click, no keyboard |
| Command | `/bounty` — prints status and starts a capture |
| Agent tool | `bounty_capture` — the *agent* asks you to frame something when it needs eyes on screen |

The header button is deliberately small (28 px, icon only) and sits next to the harness's own **More** menu; right-click it to open settings.

### While framing

| Key (default) | Action |
|---|---|
| drag | select a region — `Esc` or right-click cancels |
| `Enter` | send (empty input is rejected on purpose) |
| `Ctrl+T` | take another shot; all shots are attached and numbered |
| `Ctrl+A` | annotate the last shot |
| `Tab` / `Shift+Tab` | cycle the target chat |
| `↑` / `↓` | recall input history |
| drag the panel | move it; the position is remembered |

Every one of those keys has a recorder in settings.

### Where the result lands

| Target mode | Behaviour |
|---|---|
| `new` (default) | a fresh chat is created and the capture is its first message |
| `auto` | the most recently active chat |
| `queue` | the chat that is currently running (the message queues behind its turn) |
| `session` | one fixed chat, chosen from the list |

## Languages

The capture panel, the prompt section headings and the whole settings UI are translated into **8 languages** (151 UI strings each, 1208 translations in total):

| Code | Language | Code | Language |
|---|---|---|---|
| `zh` | 简体中文 | `ko` | 한국어 |
| `zh-TW` | 繁體中文 | `es` | Español |
| `en` | English | `fr` | Français |
| `ja` | 日本語 | `de` | Deutsch |

Unknown codes fall back to English; `zh-CN`/`zh-Hans` normalise to `zh`, `zh-Hant`/`zh-HK` to `zh-TW`.

## Settings

Three entry points, one file: `%DSH_HOME%\frame-and-send\settings.json`.

1. **Settings → Frame & Send** — inline form, with a *Capture now* button
2. **Plugins → Frame & Send card → Open settings**
3. Right-click the header crosshair

| Setting | Range / default | Notes |
|---|---|---|
| Display name | `框选直达` | used in the panel title and the prompt heading |
| Language | 8 codes | panel, prompt and settings UI follow it |
| Hotkeys | 1–3 | **click the field, then press the combo**; no modifier = rejected |
| Test hotkey | — | registers the combo for real and reports whether it is free |
| Panel keys | 6 actions | send / another shot / note / next target / previous target / cancel |
| Accent colour | `#ff4d4f` | border, chip, buttons, focus ring |
| Overlay dim | 0–0.85 | how dark the area outside the selection gets |
| Panel opacity | 0.55–1 | the whole input bar, so it never hides the text you are reading |
| Panel width | 560–900 px | |
| Gap below selection | 0–80 px | flips above the selection when there is no room |
| Remember panel position | on | drag once, it comes back there; reset button included |
| Input history | 0–20 | `↑`/`↓` inside the panel |
| Target mode | `new` | new / newest / queued / fixed |
| Ask for working directory | **off** | turning it on adds a second confirm step before sending |
| Extra context | OCR / window text / attach image | window-text length cap, default 2000 chars |

Saving a render-affecting value restarts the helper (≈1.5–3 s). The UI then polls the status endpoint and shows the hotkey that is **actually** registered — which may be a fallback if another app owns your combo.

## What the agent receives

```
# 框选直达 · Frame & Send
## 我的任务（用户原话）
fix this error and tell me which file to patch

## 现场上下文（自动采集，不需要再问我要背景）
- time: 2026-12-04T14:32:11.008Z
- region: 500x220 @ (30, 40)
- window: Billing service - nightly build #482 | process pid 9184 | class Chrome_WidgetWin_1
- executable: C:\Program Files\Google\Chrome\Application\chrome.exe
- region screenshot (500x220 @ 30,40) (attached as an image block): …\shot-1.png
- region OCR (local, offline; may contain typos):
  TypeError: Cannot read properties of undefined (reading 'currency')
  at normalizeInvoice (src/billing/invoice.ts:118:24)
- window text (UI Automation, includes scrolled-out content): …

## 输出要求
1. 先一句话给结论，再用中文给细节。
2. 需要改代码或执行命令时直接做，并贴关键输出或 diff 自证。
3. 需要跨应用操作时自己操作。
4. 上下文不足时最多问一个问题。
```

When the framed window *is* DeepSeek Harness itself, the UI-Automation block is skipped on purpose — otherwise the sidebar and every other chat title would be shipped to the model.

## Agent tools

| Tool | Purpose |
|---|---|
| `bounty_capture` | ask the human to frame something, then return task + shot path + window text + OCR |
| `bounty_last` | the exact prompt the agent received last time |
| `bounty_status` | hotkeys, readiness, restart count, targets, last error |

## HTTP routes (debugging)

All on the harness web port (desktop default `http://127.0.0.1:50100`):

| Route | Method | Purpose |
|---|---|---|
| `/frame-and-send/state` | GET | ready, actual hotkeys, restarts, panel settings, last delivery |
| `/frame-and-send/settings` | GET/POST | read/write settings (JSON only, same-origin) |
| `/frame-and-send/targets` | GET | known chats |
| `/frame-and-send/test-hotkey` | POST | really register + unregister a combo |
| `/frame-and-send/capture` | POST | start a capture without touching the keyboard |
| `/frame-and-send/panel-reset` | POST | forget the remembered panel position |
| `/frame-and-send/ui` | GET | read-only diagnostics page |

`/digital-bounty/*` still answers as an alias, so a page loaded before the rename keeps working until you refresh.

## How it works

```
hotkey / header button / /bounty ──► lib/bounty.ps1  (PowerShell + WinForms + Win32)
                                       freeze frame → region → crop → one-line panel
                                       ↓ one JSON line on stdout
lib/host.js  (cordis plugin) ──────────┤  wininfo.ps1 (UI Automation) + ocr.ps1 (Windows OCR), in parallel
                                       │  builds the prompt, stores the PNG as an attachment,
                                       │  createUserMessage → agent.followup on the target chat
lib/client.js (web bundle) ────────────┘  header button, settings section, plugin card, drawer
```

Full protocol, settings schema and file map: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Troubleshooting

| Symptom | Fix |
|---|---|
| Hotkey does nothing | open `/frame-and-send/state`; check `ready` and `lastError`; a big `restarts` means the helper keeps dying — read `%DSH_HOME%\frame-and-send\runs\helper.log` |
| Settings buttons do nothing, saving has no effect | the **host half is still the pre-upgrade process**; restart the harness (or toggle the plugin off/on), then reload the page. Settings shows a yellow banner when it detects this |
| “Actual hotkey” differs from what I typed | another app owns the combo; the helper fell back. *Test hotkey* proves it |
| `Enter` did not send | check whether *Ask for working directory* is on (default off) |
| Panel covers the text | lower panel opacity, drag it, or narrow it |
| Disabling the plugin, or unplugging the drive the repo lived on, leaves the harness unable to start chats | the profile still holds a `file:` dependency outside the profile. Reinstall with 0.3.2+ (`node install.mjs`): it copies the package in and writes no external dependency |
| Double helper / hotkey dead after a crash | the helper has a parent watchdog; if a stale one survives, run `重启DSH.cmd` or end the `bounty.ps1` process |

## Limitations

- **Windows only** — WinForms overlay, UI Automation, `Windows.Media.Ocr`.
- Chromium/Electron apps often expose a single `Document`, so UI-Automation text is the whole window; the region filter then degrades to “whole document” and the prompt says so. Adding `--force-renderer-accessibility` to the target app helps.
- Small-text OCR makes mistakes; the screenshot is authoritative.
- Mixed-DPI multi-monitor uses one overlay across the virtual screen; per-monitor overlays are planned.
- The capture helper is a PowerShell process: the first capture after a cold start costs ≈1–2 s.

## Development

```powershell
node install.mjs && node test/verify-live.mjs   # after any change
node --check lib/host.js
node --check lib/client.js
node test/doctor.mjs                            # install shape
node test/client-smoke.mjs                      # browser half against a stub loader
```

The helper can be driven standalone, without the harness:

```powershell
powershell -STA -File lib/bounty.ps1 -Hotkeys Ctrl+Alt+F12 -NoMutex -OutDir .\runs `
  -Lang en -PanelWidth 720 -PanelOpacity 0.9 -TriggerFile .\trigger
```

## License

MIT — see [LICENSE](LICENSE). No telemetry; the only network traffic is the model call the harness already makes.

中文说明见 [README.zh-CN.md](README.zh-CN.md)。
