# Changelog

All notable changes to this plugin. The package id is `dsh-frame-and-send` since 0.3.0; the product name became Frame & Send (框选直达) in 0.2.0.

## 0.3.2 — 2026-12-05

### Fixed
- **A `file:` dependency on removable media could stop the whole harness from booting.** `install.mjs` used to write `"dsh-frame-and-send": "file:E:/…"` into the profile, so the profile depended on the drive the checkout lived on. Unplugging that drive (or removing the folder) left the harness unable to resolve a profile dependency — new chats and the agent failed. Installing is now **self-contained**: the copy in `node_modules/` *is* the install and no `file:` dependency is written. `--link` keeps the old behaviour for development.
- Turning the plugin off no longer leaves a dangling dependency behind; the legacy `dsh-digital-bounty` dependency, bundle entry and folder are removed on install.
- `test/doctor.mjs` accepts the self-contained layout (and warns when a dependency points at an external path).

## 0.3.1 — 2026-12-05

### Fixed
- **Installing from inside the profile could delete its own source.** When `install.mjs` runs from the already-installed package, it used to remove the target directory and then copy the package onto itself. It now detects that case and only registers the bundle.
- The copy filter used hard-coded `\` separators, so `test/`, `docs/`, `node_modules/` and `.git/` were only skipped on Windows-style paths; it now compares path segments and also skips `dist/` and packed archives.
- `bounty_capture` never opened the overlay: it only waited for a hotkey press, so a call could sit there doing nothing. It now waits for the helper to be ready (up to 10 s) and triggers a capture itself.

### Changed
- `dsh.install` and the README now point at the **`v0.3.1` tag** instead of `refs/heads/main`, so an install resolves to a reviewed, immutable snapshot.

## 0.3.0 — 2026-12-04

### Added
- **Eight UI languages**: 简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch. The language follows through the capture panel, the prompt sections and the settings UI; unknown codes fall back to English (host) / English (UI).
- `dsh.install` metadata (`tarball` / `zip` / `git`) so the plugin can be installed straight from this repository.
- `POST /digital-bounty/test-hotkey` — registers a combo for real and reports whether it is free.
- `POST /digital-bounty/capture` — starts a capture without pressing the hotkey.
- `POST /digital-bounty/panel-reset` — forgets the remembered panel position.
- `-ProbeHotkey` helper mode and `-TriggerFile` polling (the two endpoints above are built on them).
- Stale-host detection in the settings UI: a banner plus a list of fields the old host discarded.

### Changed
- The sidebar entry is gone; the compact entry is now the crosshair button in the chat header, left of **More**. It captures on click; right-click opens settings.
- The settings drawer follows the host theme tokens (`--dsw-alias-*`) instead of hard-coded dark colours.
- Prompt window-text is skipped when the framed window is DSH itself, and the cap is configurable (default 2000 chars).

## 0.2.0 — 2026-12-04

### Added
- Key recorder: click, press the combo, done. Up to three hotkeys, plus a recorder for each in-panel key (send / another shot / note / next target / previous target / cancel).
- Panel opacity, width, offset and remembered position; input history on `↑`/`↓`.
- `bounty_status`, `bounty_last`, `bounty_capture` agent tools (they had never registered before — the tool schemas were invalid).
- Parent-process watchdog in the helper, so a crashed host cannot orphan the mutex and hotkey.

### Changed
- Renamed from “Digital Bounty / 数字通缉令” to **Frame & Send / 框选直达**.
- “Ask for working directory” is off by default; sending no longer has a hidden second confirmation step.
- Empty input is rejected instead of silently sending a default task.
- `T` / `A` no longer hijack typing; they are `Ctrl+T` / `Ctrl+A`.
- One screen capture per selection (the frozen frame is reused), and the full-screen reference is downscaled to 1600 px.
- OCR: 2× upscale, CJK space normalisation, and an 8 s total deadline.
- Settings writes are JSON-only and same-origin, with enum/type validation.

### Fixed
- Hotkeys without a modifier were accepted (typing `B` registered a global `B`).
- The helper stopped for good after eight restarts, and saving the same settings could not revive it.
- Placeholder text in the capture panel never appeared (missing `EnableVisualStyles`).
- `-Lang en` was ignored because of a PowerShell variable-shadowing bug.

## 0.1.0 — 2026-12-03

- First working version: `Alt+Shift+B`, freeze-frame region selection, one-line panel, JSON hand-off, screenshot + UIA + OCR into the chat.
