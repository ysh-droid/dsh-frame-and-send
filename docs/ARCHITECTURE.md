# Architecture

Two halves and a native helper. Everything is local; the only network traffic is the model call the harness already makes.

```
┌──────────────────────────────┐        ┌───────────────────────────────┐
│ lib/host.js (cordis plugin)  │        │ lib/client.js (web bundle)    │
│  settings store, routes,     │◄──────►│  header button, settings UI,  │
│  targets, prompt build,      │  HTTP  │  plugin card, drawer          │
│  attachments, agent.followup │        │  (classic script, no ESM)     │
└──────────────┬───────────────┘        └───────────────────────────────┘
               │ spawn + JSON lines on stdout
               ▼
┌──────────────────────────────┐
│ lib/bounty.ps1 (PowerShell)  │  WinForms overlay, Win32 hotkeys, crop, panel
│  └─ wininfo.ps1 / ocr.ps1    │  UIA text and Windows.Media.Ocr, run in parallel
└──────────────────────────────┘
```

## Process / protocol contract

The host spawns the helper with:

```
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -STA -File lib\bounty.ps1
  -OutDir <dir> -Hotkeys <a,b,c> -Lang <code> -Accent <hex> -Dim <0..0.85>
  -TargetsFile <json> -DefaultCwd <path> [-DefaultTarget <sessionId>] [-AskPath]
  -UiName <string> -PanelOpacity <0.55..1> -PanelWidth <560..900> -PanelOffsetY <0..80>
  -PanelMemory <0|1> -PanelStateFile <json> -InputHistory <0..20> -HistoryFile <json>
  -KeyDispatch -KeyShot -KeyNote -KeyCycle -KeyCycleBack -KeyCancel <chords>
  -TriggerFile <path> -ParentPid <pid>
```

The helper writes **one JSON object per line** to stdout; anything else on stdout is ignored:

| `type` | Payload |
|---|---|
| `ready` | `hotkey`, `hotkeys[]`, `outDir`, `pid`, `lang`, `panel`, `keymap` |
| `bounty` | `task`, `shots[{shot,screen,rect,note}]`, `shot`, `screen`, `rect`, `window`, `cwd`, `targetSessionId`, `targetTitle`, `dir` |
| `cancelled` | — |
| `error` | `error` |
| `duplicate` | another helper already owns `Local\DigitalBountyHelper` |
| `probe` | `hotkey`, `ok`, `error` (only in `-ProbeHotkey` mode) |

Failure handling on the host side: `ready` resets the restart budget, a deliberate stop is not counted as a crash, restarts back off up to 30 attempts, and `lastError` is surfaced in the UI.

## Settings schema (single source of truth: `lib/host.js`)

```js
{
  displayName, language,            // 8 languages, see LANGUAGE_CODES
  hotkeys: ['Alt+Shift+B'], hotkey, // hotkey mirrors hotkeys[0] for old clients
  accent, dim, overlayHint, inputPlaceholder,
  panelOpacity, panelWidth, panelOffsetY, panelMemory, inputHistory,
  targetMode: 'new' | 'auto' | 'queue' | 'session', targetSessionId, askPath,
  ocr, windowInfo, windowInfoLimit, attachImage,
  outDir, cwd,
  keymap: { dispatch, shot, note, cycle, cycleBack, cancel },
}
```

`normalizeSettings()` clamps numbers, validates enums, drops unknown keys and returns `warnings[]`. `POST /settings` is patch-shaped: only the fields in the body change.

## Prompt shape

```
# 框选直达 · Frame & Send
## 我的任务（用户原话）
<your line>

## 现场上下文（自动采集，不需要再问我要背景）
- time / region / window / executable / url / selected text
- shot 1/3 (attached as an image block): C:\...\shot-1.png
  - note for shot 1/3: …
- region OCR (local, offline; may contain typos)
- window text (UI Automation, includes scrolled-out content)   ← skipped when the window is DSH itself

## 输出要求
1..4
```

Headings and requirements come from the locale table; the task line is never translated.

## Files

| File | Role |
|---|---|
| `lib/host.js` | cordis plugin: settings, routes, target resolution, prompt, attachments, agent tools, `/bounty` |
| `lib/client.js` | browser half: `conversation.session.header.actions`, `settings.section`, `settings.plugins.tab`, `shell.overlay` |
| `lib/bounty.ps1` | overlay, hotkeys, crop, panel, input history, JSON protocol |
| `lib/wininfo.ps1` | foreground window metadata + UI Automation text (region-filtered) |
| `lib/ocr.ps1` | Windows.Media.Ocr with 2× upscale and CJK normalisation |
| `install.mjs` | copies into the profile, registers the bundle, removes legacy loader rows |
| `cordis.patch.yml` | the single loader row with default config |

## Security notes

- All routes are exact-path handlers on the local DSH web server; `POST` requires `content-type: application/json` and a same-origin `Origin` when present.
- The helper never executes anything it captures; it only writes PNG/JSON into the output directory.
- Captured pixels and text go only to the agent message the user triggered.
