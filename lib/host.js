/**
 * Digital Bounty (数字通缉令) — a DeepSeek Harness plugin.
 *
 * 框一下，说一句，Agent 干活。
 *
 * Host half:
 *   1. Runs the native capture helper (`lib/bounty.ps1`): global hotkey
 *      (Alt+Shift+B), freeze-frame region selector, one-line task box, and a
 *      Tab-cycled target picker.
 *   2. Enriches each bounty (UI Automation window text, local offline OCR,
 *      window list) and delivers one user message — screenshot attached as a
 *      real image block — to the chosen conversation.
 *   3. Owns the settings store, the target list (live agents + the persisted
 *      corpus from `sessionQuery`), model-facing tools and the `/bounty` command.
 *
 * @module dsh-frame-and-send
 */
import { execFile, spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const name = 'frame-and-send'
const inject = ['tools']

const HERE = dirname(fileURLToPath(import.meta.url))
const BOUNTY_PS1 = join(HERE, 'bounty.ps1')
const WININFO_PS1 = join(HERE, 'wininfo.ps1')
const OCR_PS1 = join(HERE, 'ocr.ps1')

const API_PREFIX = '/frame-and-send'
const LEGACY_PREFIX = '/digital-bounty'
const STATE_ROUTE = `${API_PREFIX}/state`
const SETTINGS_ROUTE = `${API_PREFIX}/settings`
const TARGETS_ROUTE = `${API_PREFIX}/targets`

const POWERSHELL = join(
  process.env.SystemRoot ?? 'C:\\Windows',
  'System32',
  'WindowsPowerShell',
  'v1.0',
  'powershell.exe',
)

const DSH_HOME = process.env.DSH_HOME ?? join(homedir(), '.dsh')
const DATA_ROOT = join(DSH_HOME, 'frame-and-send')
const LEGACY_DATA_ROOT = join(DSH_HOME, 'digital-bounty')
const RUN_ROOT = join(DATA_ROOT, 'runs')
const SETTINGS_PATH = join(DATA_ROOT, 'settings.json')
const TARGETS_PATH = join(DATA_ROOT, 'targets.json')
const PANEL_STATE_PATH = join(DATA_ROOT, 'panel-pos.json')
const HISTORY_PATH = join(DATA_ROOT, 'input-history.json')
const TRIGGER_PATH = join(DATA_ROOT, 'trigger')

const DISPLAY_NAME = '框选直达'
const DISPLAY_NAME_EN = 'Frame & Send'

/** 从旧数据目录搬一次（settings / targets / panel 位置 / 输入历史），只补缺不覆盖。 */
function migrateLegacyData() {
  try {
    if (!existsSync(LEGACY_DATA_ROOT)) return
    mkdirSync(DATA_ROOT, { recursive: true })
    for (const file of ['settings.json', 'targets.json', 'panel-pos.json', 'input-history.json']) {
      const from = join(LEGACY_DATA_ROOT, file)
      const to = join(DATA_ROOT, file)
      if (existsSync(from) && !existsSync(to)) copyFileSync(from, to)
    }
  } catch { /* migration is best-effort */ }
}

const DOC_LIMIT = 6000
const OCR_LIMIT = 4000
const TARGET_LIMIT = 30

const LOCALES = {
  zh: {
    overlayHint: '框选要直达的区域 · Esc 取消',
    inputPlaceholder: '说一句：查这个报错并修复 / 把这图表的数据提取成 CSV',
    panelTitle: '框选直达',
    promptTitle: '# 框选直达 · Frame & Send',
    enterHint: 'Enter 派发 · Ctrl+T 再截一张 · Ctrl+A 加备注 · Tab 换对话 · Esc 取消',
    targetChip: '目标：',
    noTarget: '（默认：新建对话）',
    taskHeading: '## 我的任务（用户原话）',
    contextHeading: '## 现场上下文（自动采集，不需要再问我要背景）',
    requirementsTitle: '## 输出要求',
    requirements: [
      '1. 先一句话给结论，再用中文给细节。',
      '2. 需要改代码或执行命令时直接做，并贴关键输出或 diff 自证，不要只给建议。',
      '3. 需要跨应用操作时自己操作，不要让我复述背景。',
      '4. 上下文不足时最多问一个问题，其余情况直接推进。',
    ],
    defaultTask: '看看这块内容，说明它是什么、我接下来该做什么。',
  },
  en: {
    overlayHint: 'Frame the area to send · Esc to cancel',
    inputPlaceholder: 'Say one line: fix this error / extract this chart to CSV',
    panelTitle: 'Frame & Send',
    promptTitle: '# Frame & Send · 框选直达',
    enterHint: 'Enter send · Ctrl+T another shot · Ctrl+A note · Tab switch chat · Esc cancel',
    targetChip: 'Target: ',
    noTarget: '(default: new chat)',
    taskHeading: '## Task (the human’s own words)',
    contextHeading: '## Scene (captured automatically — no need to re-ask me)',
    requirementsTitle: '## Requirements',
    requirements: [
      '1. Conclusion first, details after; answer in the user’s language.',
      '2. Change code or run commands yourself, and paste the key output or diff as proof.',
      '3. Operate across applications yourself; do not ask me to restate the background.',
      '4. Ask at most one question when context is missing; otherwise make progress.',
    ],
    defaultTask: 'Tell me what this is and what I should do next.',
  },
  'zh-TW': {
    overlayHint: '框選要直送的區域 · Esc 取消',
    inputPlaceholder: '說一句：查這個錯誤並修好 / 把這張圖表的資料匯出成 CSV',
    panelTitle: '框選直送',
    promptTitle: '# 框選直送 · Frame & Send',
    enterHint: 'Enter 送出 · Ctrl+T 再截一張 · Ctrl+A 加備註 · Tab 換對話 · Esc 取消',
    targetChip: '目標：',
    noTarget: '（預設：新對話）',
    taskHeading: '## 我的任務（使用者原話）',
    contextHeading: '## 現場脈絡（自動擷取，不需要再問我背景）',
    requirementsTitle: '## 輸出要求',
    requirements: [
      '1. 先用一句話給結論，再補充細節。',
      '2. 需要改程式碼或執行指令時直接做，並貼出關鍵輸出或 diff 佐證。',
      '3. 需要跨應用程式操作時自己動手，不要讓我重述背景。',
      '4. 脈絡不足時最多問一個問題，其餘直接推進。',
    ],
    defaultTask: '看看這塊內容，說明它是什麼、我接下來該做什麼。',
  },
  ja: {
    overlayHint: '送りたい範囲を選択 · Esc でキャンセル',
    inputPlaceholder: 'ひとこと：このエラーを調べて直して / このグラフを CSV にして',
    panelTitle: 'フレーム送信',
    promptTitle: '# Frame & Send · フレーム送信',
    enterHint: 'Enter 送信 · Ctrl+T もう1枚 · Ctrl+A メモ · Tab チャット切替 · Esc キャンセル',
    targetChip: '送信先：',
    noTarget: '（既定：新しいチャット）',
    taskHeading: '## タスク（ユーザーの言葉）',
    contextHeading: '## 状況（自動取得。背景を聞き返さなくてよい）',
    requirementsTitle: '## 出力要件',
    requirements: [
      '1. 結論を一行、その後に詳細を。',
      '2. コード変更やコマンド実行は自分で行い、要点の出力や diff を貼る。',
      '3. アプリをまたぐ操作も自分で行う。背景の復唱を求めない。',
      '4. 情報不足なら質問は最大1つ、それ以外は進める。',
    ],
    defaultTask: 'この範囲が何かを説明し、次に何をすべきか教えて。',
  },
  ko: {
    overlayHint: '보낼 영역을 선택 · Esc 취소',
    inputPlaceholder: '한 줄로: 이 오류를 찾아 고쳐줘 / 이 차트를 CSV로 뽑아줘',
    panelTitle: '영역 전송',
    promptTitle: '# Frame & Send · 영역 전송',
    enterHint: 'Enter 전송 · Ctrl+T 한 장 더 · Ctrl+A 메모 · Tab 대화 전환 · Esc 취소',
    targetChip: '대상: ',
    noTarget: '(기본: 새 대화)',
    taskHeading: '## 작업 (사용자 원문)',
    contextHeading: '## 현장 맥락 (자동 수집, 배경을 다시 묻지 말 것)',
    requirementsTitle: '## 출력 요구',
    requirements: [
      '1. 결론을 한 줄로 먼저, 그다음 세부 내용.',
      '2. 코드 수정이나 명령 실행은 직접 하고 핵심 출력이나 diff를 붙인다.',
      '3. 앱을 넘나드는 조작도 직접 한다. 배경을 다시 요구하지 않는다.',
      '4. 맥락이 부족하면 질문은 최대 하나, 나머지는 진행한다.',
    ],
    defaultTask: '이 영역이 무엇인지 설명하고 다음에 뭘 해야 하는지 알려줘.',
  },
  es: {
    overlayHint: 'Selecciona la zona a enviar · Esc para cancelar',
    inputPlaceholder: 'Una frase: corrige este error / pasa este gráfico a CSV',
    panelTitle: 'Enviar zona',
    promptTitle: '# Frame & Send · Enviar zona',
    enterHint: 'Enter enviar · Ctrl+T otra captura · Ctrl+A nota · Tab cambiar chat · Esc cancelar',
    targetChip: 'Destino: ',
    noTarget: '(por defecto: chat nuevo)',
    taskHeading: '## Tarea (palabras del usuario)',
    contextHeading: '## Contexto (capturado automáticamente; no vuelvas a pedirlo)',
    requirementsTitle: '## Requisitos de salida',
    requirements: [
      '1. Primero la conclusión en una línea, después los detalles.',
      '2. Cambia el código o ejecuta los comandos tú mismo y pega la salida clave o el diff.',
      '3. Opera entre aplicaciones tú mismo; no me pidas repetir el contexto.',
      '4. Si falta contexto, una sola pregunta como máximo; si no, avanza.',
    ],
    defaultTask: 'Dime qué es esto y qué debería hacer ahora.',
  },
  fr: {
    overlayHint: 'Sélectionnez la zone à envoyer · Esc pour annuler',
    inputPlaceholder: 'Une phrase : corrige cette erreur / convertis ce graphique en CSV',
    panelTitle: 'Envoyer la zone',
    promptTitle: '# Frame & Send · Envoyer la zone',
    enterHint: 'Entrée envoyer · Ctrl+T autre capture · Ctrl+A note · Tab changer de chat · Esc annuler',
    targetChip: 'Cible : ',
    noTarget: '(par défaut : nouveau chat)',
    taskHeading: '## Tâche (mots de l’utilisateur)',
    contextHeading: '## Contexte (capturé automatiquement — inutile de le redemander)',
    requirementsTitle: '## Exigences de sortie',
    requirements: [
      '1. La conclusion en une ligne, puis les détails.',
      '2. Modifie le code ou lance les commandes toi-même et colle la sortie clé ou le diff.',
      '3. Agis aussi entre les applications ; ne me demande pas de répéter le contexte.',
      '4. S’il manque du contexte, une seule question au maximum ; sinon avance.',
    ],
    defaultTask: 'Dis-moi ce que c’est et ce que je devrais faire ensuite.',
  },
  de: {
    overlayHint: 'Bereich zum Senden auswählen · Esc zum Abbrechen',
    inputPlaceholder: 'Ein Satz: diesen Fehler beheben / dieses Diagramm als CSV',
    panelTitle: 'Bereich senden',
    promptTitle: '# Frame & Send · Bereich senden',
    enterHint: 'Enter senden · Strg+T weitere Aufnahme · Strg+A Notiz · Tab Chat wechseln · Esc abbrechen',
    targetChip: 'Ziel: ',
    noTarget: '(Standard: neuer Chat)',
    taskHeading: '## Aufgabe (O-Ton des Nutzers)',
    contextHeading: '## Kontext (automatisch erfasst – nicht erneut nachfragen)',
    requirementsTitle: '## Ausgabeanforderungen',
    requirements: [
      '1. Erst die Schlussfolgerung in einer Zeile, dann Details.',
      '2. Code ändern oder Befehle selbst ausführen und die Kernausgabe bzw. den Diff zeigen.',
      '3. Auch app-übergreifend selbst handeln; nicht nach dem Kontext fragen.',
      '4. Bei fehlendem Kontext höchstens eine Frage, sonst weiterarbeiten.',
    ],
    defaultTask: 'Sag mir, was das ist und was ich als Nächstes tun soll.',
  },
}

const SETTINGS_DEFAULTS = {
  displayName: DISPLAY_NAME,
  language: 'zh', // zh | en
  hotkeys: ['Alt+Shift+B'], // 1..3，每个都要带修饰键
  hotkey: 'Alt+Shift+B', // legacy 镜像 = hotkeys[0]
  accent: '#ff4d4f',
  dim: 0.45,
  overlayHint: '',
  inputPlaceholder: '',

  panelOpacity: 0.96,
  panelWidth: 660,
  panelOffsetY: 12,
  panelMemory: true,
  inputHistory: 10,

  targetMode: 'new', // new（默认，新建对话）| auto | queue | session
  targetSessionId: '',
  askPath: false, // 派发前询问工作目录（默认关）

  ocr: true,
  windowInfo: true,
  windowInfoLimit: 2000,
  attachImage: true,
  outDir: '',
  cwd: '',

  keymap: {
    dispatch: 'Enter',
    shot: 'Ctrl+T',
    note: 'Ctrl+A',
    cycle: 'Tab',
    cycleBack: 'Shift+Tab',
    cancel: 'Esc',
  },
}

const MODIFIERS = ['Ctrl', 'Alt', 'Shift', 'Win']
const LANGUAGE_CODES = ['zh', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de']

/** 把各种写法收敛到 LANGUAGE_CODES 里的一个；认不出就 undefined。 */
function normalizeLanguage(value) {
  if (typeof value !== 'string') return undefined
  const raw = value.trim()
  if (raw === '') return undefined
  const lower = raw.toLowerCase().replace(/_/g, '-')
  if (lower === 'zh' || lower === 'zh-cn' || lower === 'zh-hans' || lower === 'zh-sg') return 'zh'
  if (lower === 'zh-tw' || lower === 'zh-hant' || lower === 'zh-hk' || lower === 'zh-mo') return 'zh-TW'
  if (lower === 'en' || lower.startsWith('en-')) return 'en'
  if (lower === 'ja' || lower.startsWith('ja-')) return 'ja'
  if (lower === 'ko' || lower.startsWith('ko-')) return 'ko'
  if (lower === 'es' || lower.startsWith('es-')) return 'es'
  if (lower === 'fr' || lower.startsWith('fr-')) return 'fr'
  if (lower === 'de' || lower.startsWith('de-')) return 'de'
  return LANGUAGE_CODES.find((code) => code.toLowerCase() === lower)
}
const MAIN_KEY = '[A-Z0-9]|F(?:[1-9]|1[0-9]|2[0-4])|Enter|Esc|Tab|Up|Down|Left|Right|Space|Backspace'
const HOTKEY_RE = new RegExp(`^(?:${MODIFIERS.join('|')})(?:\\+(?:${MODIFIERS.join('|')}))*\\+(?:${MAIN_KEY})$`, 'i')
const KEY_RE = new RegExp(`^(?:(?:${MODIFIERS.join('|')})(?:\\+(?:${MODIFIERS.join('|')}))*\\+)?(?:${MAIN_KEY})$`, 'i')

const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const clampNumber = (value, min, max, fallback) => {
  const number = Number(value)
  return Number.isFinite(number) ? clamp(number, min, max) : fallback
}
const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

/** 热键必须带至少一个修饰键（纯 `B` 会把全系统 B 抢走）。 */
const validHotkey = (value) => typeof value === 'string' && HOTKEY_RE.test(value.trim())
const validKey = (value) => typeof value === 'string' && KEY_RE.test(value.trim())
/** `ctrl+shift+b` → `Ctrl+Shift+B`。 */
const canonicalCombo = (value) => String(value).trim()
  .split('+')
  .map((part) => {
    const word = part.trim()
    const lower = word.toLowerCase()
    if (lower === 'ctrl' || lower === 'control') return 'Ctrl'
    if (lower === 'alt') return 'Alt'
    if (lower === 'shift') return 'Shift'
    if (lower === 'win' || lower === 'meta') return 'Win'
    if (lower === 'esc' || lower === 'escape') return 'Esc'
    if (lower === 'enter' || lower === 'return') return 'Enter'
    if (lower === 'tab') return 'Tab'
    if (lower === 'space') return 'Space'
    if (lower === 'up') return 'Up'
    if (lower === 'down') return 'Down'
    return word.toUpperCase()
  })
  .join('+')
const cleanHotkeys = (list, fallback) => {
  const input = Array.isArray(list) ? list : []
  const seen = new Set()
  const hotkeys = []
  for (const item of input) {
    if (!validHotkey(item)) continue
    const key = canonicalCombo(item)
    if (seen.has(key)) continue
    seen.add(key)
    hotkeys.push(key)
    if (hotkeys.length >= 3) break
  }
  return hotkeys.length > 0 ? hotkeys : [fallback]
}

/**
 * 把任意来源（磁盘 / loader config / POST patch）压成合法设置。
 * 返回 { settings, warnings }；非法字段被跳过并记一条 warning。
 */
function normalizeSettings(input, base = SETTINGS_DEFAULTS) {
  const source = isPlainObject(input) ? input : {}
  const warnings = []
  const next = { ...base }
  const hotkeysInput = Array.isArray(source.hotkeys)
    ? source.hotkeys
    : (typeof source.hotkey === 'string' && source.hotkey.trim() ? [source.hotkey] : base.hotkeys)
  next.hotkeys = cleanHotkeys(hotkeysInput, base.hotkey || 'Alt+Shift+B')
  if (Array.isArray(source.hotkeys) && source.hotkeys.length > 0) {
    for (const item of source.hotkeys) {
      if (!validHotkey(item)) warnings.push(`hotkey 需要至少一个修饰键: ${JSON.stringify(item)}`)
    }
  }
  next.hotkey = next.hotkeys[0]

  if (source.language !== undefined) {
    const language = normalizeLanguage(source.language)
    if (language !== undefined) next.language = language
    else warnings.push(`language 不支持: ${JSON.stringify(source.language)}（可用 ${LANGUAGE_CODES.join(' / ')}）`)
  }
  if (source.displayName !== undefined) {
    if (typeof source.displayName === 'string' && source.displayName.trim()) next.displayName = source.displayName.trim().slice(0, 40)
    else warnings.push('displayName 不能为空')
  }
  if (source.accent !== undefined) {
    if (typeof source.accent === 'string' && /^#[0-9a-f]{6}$/i.test(source.accent.trim())) next.accent = source.accent.trim()
    else warnings.push(`accent 需要 #rrggbb: ${JSON.stringify(source.accent)}`)
  }
  if (source.dim !== undefined) next.dim = clampNumber(source.dim, 0, 0.85, base.dim)
  if (source.panelOpacity !== undefined) next.panelOpacity = clampNumber(source.panelOpacity, 0.55, 1, base.panelOpacity)
  if (source.panelWidth !== undefined) next.panelWidth = Math.round(clampNumber(source.panelWidth, 560, 900, base.panelWidth))
  if (source.panelOffsetY !== undefined) next.panelOffsetY = Math.round(clampNumber(source.panelOffsetY, 0, 80, base.panelOffsetY))
  if (source.inputHistory !== undefined) next.inputHistory = Math.round(clampNumber(source.inputHistory, 0, 20, base.inputHistory))
  if (source.windowInfoLimit !== undefined) next.windowInfoLimit = Math.round(clampNumber(source.windowInfoLimit, 200, 6000, base.windowInfoLimit))
  for (const key of ['panelMemory', 'askPath', 'ocr', 'windowInfo', 'attachImage']) {
    if (source[key] !== undefined) {
      if (typeof source[key] === 'boolean') next[key] = source[key]
      else warnings.push(`${key} 需要布尔值`)
    }
  }
  if (source.targetMode !== undefined) {
    if (['new', 'auto', 'queue', 'session'].includes(source.targetMode)) next.targetMode = source.targetMode
    else warnings.push(`targetMode 不支持: ${JSON.stringify(source.targetMode)}`)
  }
  for (const key of ['targetSessionId', 'overlayHint', 'inputPlaceholder', 'outDir', 'cwd']) {
    if (source[key] !== undefined) {
      if (typeof source[key] === 'string') next[key] = source[key].slice(0, 1024)
      else warnings.push(`${key} 需要字符串`)
    }
  }
  const keymap = { ...(isPlainObject(base.keymap) ? base.keymap : SETTINGS_DEFAULTS.keymap) }
  if (isPlainObject(source.keymap)) {
    for (const key of Object.keys(SETTINGS_DEFAULTS.keymap)) {
      const value = source.keymap[key]
      if (value === undefined) continue
      if (validKey(value)) keymap[key] = canonicalCombo(value)
      else warnings.push(`keymap.${key} 无法解析: ${JSON.stringify(value)}`)
    }
  }
  next.keymap = keymap
  return { settings: next, warnings }
}

const locale = (settings) => LOCALES[settings.language] ?? LOCALES.zh

function readJsonFile(path, fallback) {
  try {
    return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    return fallback
  }
}

function loadSettings(loaderConfig) {
  const merged = { ...(loaderConfig ?? {}), ...readJsonFile(SETTINGS_PATH, {}) }
  return normalizeSettings(merged, SETTINGS_DEFAULTS).settings
}

function saveSettings(settings) {
  try {
    mkdirSync(DATA_ROOT, { recursive: true })
    writeFileSync(SETTINGS_PATH, `${JSON.stringify(settings, null, 2)}\n`, 'utf8')
    return true
  } catch {
    return false
  }
}

function runHelper(script, args, timeoutMs = 20_000) {
  return new Promise((resolve) => {
    execFile(
      POWERSHELL,
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA', '-File', script, ...args],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8' },
      (error, stdout, stderr) => {
        const line = String(stdout ?? '').trim().split(/\r?\n/).filter(Boolean).pop() ?? ''
        if (!line) {
          resolve({ ok: false, error: String(error?.message ?? stderr ?? 'empty output') })
          return
        }
        try { resolve(JSON.parse(line)) } catch { resolve({ ok: false, error: `unparsable helper output: ${line.slice(0, 200)}` }) }
      },
    )
  })
}

function clip(text, limit) {
  const value = String(text ?? '')
  return value.length > limit ? `${value.slice(0, limit)}\n…(truncated, ${value.length} chars)` : value
}

/** 目标窗口就是 DSH 自己时，UIA 会把侧栏和别的会话标题一起塞进 prompt —— 只留 OCR。 */
function isSelfWindow(w) {
  const title = String(w?.title ?? '')
  const exe = String(w?.exe ?? '').toLowerCase()
  return title === 'DeepSeek Harness' || title.includes(' — DeepSeek Harness') || exe.includes('deepseek harness')
}

function buildPrompt(bounty, windowInfo, ocr, settings) {
  const L = locale(settings)
  const w = windowInfo ?? {}
  const lines = []
  lines.push(L.promptTitle ?? '# 框选直达 · Frame & Send')
  lines.push('')
  lines.push(L.taskHeading)
  lines.push(bounty.task && String(bounty.task).trim() ? String(bounty.task).trim() : L.defaultTask)
  lines.push('')
  lines.push(L.contextHeading)
  lines.push(`- time: ${bounty.at ?? new Date().toISOString()}`)
  if (bounty.rect) lines.push(`- region: ${bounty.rect.width}x${bounty.rect.height} @ (${bounty.rect.x}, ${bounty.rect.y})`)
  const title = w.title || bounty.window?.title || '(untitled)'
  const pid = w.pid || bounty.window?.pid || '?'
  lines.push(`- window: ${title} | process pid ${pid} | class ${w.className || bounty.window?.className || '?'}`)
  if (w.exe) lines.push(`- executable: ${w.exe}`)
  if (w.bounds) lines.push(`- window rect: ${w.bounds.w}x${w.bounds.h} @ (${w.bounds.x}, ${w.bounds.y})`)
  if (w.url) lines.push(`- url: ${w.url}`)
  if (w.selection) lines.push(`- selected text: ${clip(w.selection, 800)}`)
  const shots = Array.isArray(bounty.shots) && bounty.shots.length > 0
    ? bounty.shots
    : [{ shot: bounty.shot, screen: bounty.screen, rect: bounty.rect, note: "" }]
  shots.forEach((item, index) => {
    const label = shots.length > 1 ? `shot ${index + 1}/${shots.length}` : "region screenshot"
    const rectText = item.rect ? ` (${item.rect.width}x${item.rect.height} @ ${item.rect.x},${item.rect.y})` : ""
    lines.push(`- ${label}${rectText} (attached as an image block): ${item.shot}`)
    if (item.note) lines.push(`  - note for ${label}: ${item.note}`)
    if (item.screen && shots.length === 1) lines.push(`- full-screen reference: ${item.screen}`)
  })
  if (ocr?.text) {
    lines.push('- region OCR (local, offline; may contain typos):')
    lines.push('```')
    lines.push(clip(ocr.text, OCR_LIMIT))
    lines.push('```')
  }
  if (w.documentText && !isSelfWindow(w)) {
    lines.push('- window text (UI Automation, includes scrolled-out content):')
    lines.push('```')
    lines.push(clip(w.documentText, settings.windowInfoLimit ?? DOC_LIMIT))
    lines.push('```')
  }
  if (w.windows?.length) {
    lines.push('')
    lines.push('## Windows currently open')
    for (const item of w.windows.slice(0, 15)) lines.push(`- ${item.title} — ${item.process}`)
  }
  lines.push('')
  lines.push(L.requirementsTitle)
  for (const line of L.requirements) lines.push(line)
  return lines.join('\n')
}

function apply(ctx, loaderConfig) {
  migrateLegacyData()
  try {
    mkdirSync(DATA_ROOT, { recursive: true })
    mkdirSync(RUN_ROOT, { recursive: true })
  } catch { /* ignore */ }

  const state = {
    settings: loadSettings(loaderConfig),
    helper: null,
    helperPid: null,
    ready: false,
    hotkey: '',
    hotkeys: [],
    lastError: '',
    lastBounty: null,
    history: [],
    waiters: [],
    resumed: new Map(),
    targets: [],
    restartTimer: null,
    restarts: 0,
    stopping: false,
    disposed: false,
    startedAt: new Date().toISOString(),
  }

  const outDir = () => (typeof state.settings.outDir === 'string' && state.settings.outDir.trim()
    ? state.settings.outDir.trim()
    : RUN_ROOT)

  const log = (level, message) => {
    try {
      const sink = typeof ctx.logger === 'function' ? ctx.logger(name) : undefined
      if (sink && typeof sink[level] === 'function') sink[level](message)
      else if (process.env.DSH_FRAME_AND_SEND_DEBUG === '1') console.log(`[frame-and-send] ${message}`)
    } catch { /* logging must never throw */ }
  }

  /* --------------------------------------------------------------- targets */

  function agentList() {
    const agents = ctx.get('agents')
    if (agents === undefined || agents === null) return []
    try { return agents.list?.() ?? [] } catch { return [] }
  }

  function agentTitle(agent) {
    const events = Array.isArray(agent?.session?.events) ? agent.session.events : []
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const event = events[i]
      if (event?.type !== 'session/title') continue
      const title = event.data?.title
      if (typeof title === 'string' && title.trim()) return title.trim().slice(0, 60)
    }
    for (const event of events) {
      if (event?.type !== 'user/message') continue
      const content = event.data?.message?.content ?? event.data?.content ?? []
      if (!Array.isArray(content)) continue
      const text = content.filter((block) => block?.type === 'text').map((block) => block.text).join(' ')
      if (typeof text === 'string' && text.trim()) return text.trim().replace(/\s+/g, ' ').slice(0, 60)
    }
    return `session ${String(agent?.id ?? '').slice(-8)}`
  }

  function agentBusy(agent) {
    const status = agent?.status
    return typeof status === 'string' && status !== 'idle' && status !== 'disposed'
  }

  function agentActivity(agent) {
    const events = Array.isArray(agent?.session?.events) ? agent.session.events : []
    const last = events[events.length - 1]
    return typeof last?.seq === 'number' ? last.seq : 0
  }

  /** 从任意形状的 title snapshot 里挖出字符串标题。 */
  function pickTitleString(value, depth = 0) {
    if (typeof value === 'string') return value.trim()
    if (value === null || value === undefined || depth > 3) return ''
    if (Array.isArray(value)) {
      for (const item of value) {
        const found = pickTitleString(item, depth + 1)
        if (found) return found
      }
      return ''
    }
    if (typeof value === 'object') {
      for (const key of ['title', 'snapshot', 'value', 'data', 'result']) {
        if (key in value) {
          const found = pickTitleString(value[key], depth + 1)
          if (found) return found
        }
      }
    }
    return ''
  }

  /** Live conversations first (busy, then most active), then the persisted corpus. */
  async function refreshTargets() {
    const agents = agentList()
    const live = agents
      .map((agent) => ({
        id: String(agent.id ?? ''),
        title: agentTitle(agent),
        busy: agentBusy(agent),
        live: true,
        activity: agentActivity(agent),
      }))
      .sort((a, b) => (Number(b.busy) - Number(a.busy)) || (b.activity - a.activity))

    const sessionQuery = ctx.get('sessionQuery')
    const corpusTitles = new Map()
    const offline = []

    if (sessionQuery !== undefined && sessionQuery !== null && typeof sessionQuery.listSessions === 'function') {
      try {
        const records = await sessionQuery.listSessions()
        const liveIds = new Set(live.map((item) => item.id))
        const allIds = records.map((record) => String(record?.header?.id ?? '')).filter((id) => id.length > 0)
        const offlineIds = allIds.filter((id) => !liveIds.has(id)).slice(0, TARGET_LIMIT)
        const wanted = [...live.map((item) => item.id), ...offlineIds].filter((id) => id.length > 0)
        if (wanted.length > 0 && typeof sessionQuery.readTitleSnapshots === 'function') {
          const observations = await sessionQuery.readTitleSnapshots(wanted)
          for (let i = 0; i < wanted.length; i += 1) {
            const title = pickTitleString(observations[i])
            if (title) corpusTitles.set(wanted[i], title.slice(0, 60))
          }
        }
        for (const id of offlineIds) {
          offline.push({
            id,
            title: corpusTitles.get(id) ?? `session ${id.slice(-8)}`,
            busy: false,
            live: false,
          })
        }
      } catch (error) {
        log('debug', `target corpus failed: ${String(error?.message ?? error)}`)
      }
    }

    for (const item of live) {
      const fromCorpus = corpusTitles.get(item.id)
      if (fromCorpus) item.title = fromCorpus
    }

    state.targets = [...live, ...offline].map(({ id, title, busy, live: isLive }) => ({ id, title, busy, live: isLive }))
    return state.targets
  }
  const targets = () => state.targets

  async function syncTargetsFile() {
    try {
      await refreshTargets()
      writeFileSync(TARGETS_PATH, `${JSON.stringify(state.targets, null, 2)}\n`, 'utf8')
    } catch (error) {
      log('debug', `syncTargetsFile failed: ${String(error?.message ?? error)}`)
    }
  }

  function pickAgent(explicitId) {
    const list = agentList()
    if (!list.length) return undefined
    const byId = (id) => list.find((agent) => String(agent.id) === String(id))
    if (explicitId) {
      const exact = byId(explicitId)
      if (exact !== undefined) return exact
    }
    const settings = state.settings
    if (settings.targetMode === 'session' && settings.targetSessionId) {
      const chosen = byId(settings.targetSessionId)
      if (chosen !== undefined) return chosen
    }
    if (settings.targetMode === 'queue') {
      const busy = list.find((agent) => agentBusy(agent))
      if (busy !== undefined) return busy
    }
    return list[0]
  }

  /** 新会话必须落在同一个工作区，否则 DSH 侧栏按 cwd 找不到它（session/not-found）。 */
  function currentCwd() {
    if (typeof state.settings.cwd === 'string' && state.settings.cwd.trim()) return state.settings.cwd.trim()
    for (const agent of agentList()) {
      const cwd = agent?.session?.header?.cwd
      if (typeof cwd === 'string' && cwd.trim()) return cwd.trim()
    }
    try {
      return process.cwd()
    } catch {
      return ''
    }
  }

  /** 默认目标 = 新建对话：拿一个新的 session/agent，把通缉令当它的第一条消息。 */
  async function createConversation(cwdOverride) {
    const agents = ctx.get('agents')
    if (agents === undefined || agents === null || typeof agents.create !== 'function') {
      throw new Error('this deployment has no agent factory: cannot start a new conversation')
    }
    const { SessionId } = await import('@deepseek-ai/dsh-session')
    const { randomUUID } = await import('node:crypto')
    const sessionId = SessionId(`session-${randomUUID()}`)
    const cwd = (typeof cwdOverride === 'string' && cwdOverride.trim()) ? cwdOverride.trim() : currentCwd()
    // A new agent must carry provider/model explicitly, otherwise its first turn fails.
    const template = agentList().find((agent) => agent?.options?.provider && agent?.options?.model)?.options
    if (template === undefined) throw new Error('no provider/model to inherit: open any conversation in DSH first')
    const agentOptions = { ...template }
    const handle = await agents.create({ sessionId, meta: cwd ? { cwd } : undefined, agentOptions })
    log('info', `created conversation ${sessionId} with ${agentOptions.provider}/${agentOptions.model}`)
    state.resumed.set(String(sessionId), handle.agent)
    void syncTargetsFile()
    return handle.agent
  }

  /** A chosen target may be a persisted conversation: resume it before delivering. */
  async function resolveAgent(targetId) {
    if (!targetId) return undefined
    const live = agentList().find((agent) => String(agent.id) === String(targetId))
    if (live !== undefined) return live
    const agents = ctx.get('agents')
    if (agents === undefined || agents === null || typeof agents.resume !== 'function') return undefined
    if (state.resumed.has(String(targetId))) return state.resumed.get(String(targetId))
    try {
      const handle = await agents.resume({ resumeSessionId: targetId })
      state.resumed.set(String(targetId), handle.agent)
      log('info', `resumed session ${targetId}`)
      void syncTargetsFile()
      return handle.agent
    } catch (error) {
      throw new Error(`无法打开目标会话 ${String(targetId).slice(-8)}: ${String(error?.message ?? error)}`)
    }
  }

  /* -------------------------------------------------------------- delivery */

  async function enrich(payload) {
    const hwnd = payload.window?.hwnd ?? 0
    const rect = payload.rect
    const winArgs = ['-Hwnd', String(hwnd), '-MaxNodes', '300', '-MaxMs', '1800', '-DocLimit', String(state.settings.windowInfoLimit ?? DOC_LIMIT)]
    if (rect && Number.isFinite(Number(rect.x))) {
      winArgs.push('-Rect', `${rect.x},${rect.y},${rect.width},${rect.height}`)
    }
    const [winInfo, ocr] = await Promise.all([
      state.settings.windowInfo === false
        ? Promise.resolve({ ok: false, error: 'disabled' })
        : runHelper(WININFO_PS1, winArgs, 9000),
      state.settings.ocr === false
        ? Promise.resolve({ ok: false, error: 'disabled' })
        : runHelper(OCR_PS1, ['-Path', payload.shot], 20_000),
    ])
    return {
      windowInfo: winInfo?.ok ? winInfo : { ...(payload.window ?? {}), error: winInfo?.error ?? 'unavailable' },
      ocr: ocr?.ok ? ocr : { text: '' },
    }
  }

  async function deliver(bounty, enriched) {
    let agent
    if (bounty.targetSessionId) {
      agent = (await resolveAgent(bounty.targetSessionId)) ?? pickAgent(bounty.targetSessionId)
    } else if (state.settings.targetMode === 'new') {
      agent = await createConversation(bounty.cwd)
      bounty.createdSession = String(agent.id ?? '')
    } else {
      agent = pickAgent(undefined)
    }
    if (agent === undefined) throw new Error('no agent available — open a session in DSH first')
    const prompt = buildPrompt(bounty, enriched.windowInfo, enriched.ocr, state.settings)
    const content = [{ type: 'text', text: prompt }]

    const shotList = Array.isArray(bounty.shots) && bounty.shots.length > 0
      ? bounty.shots
      : (bounty.shot ? [{ shot: bounty.shot }] : [])
    if (state.settings.attachImage !== false) {
      const attachments = ctx.get('attachments')
      if (attachments !== undefined && attachments !== null) {
        for (const item of shotList) {
          if (!item || !item.shot || !existsSync(item.shot)) continue
          try {
            const ref = await attachments.saveImage({
              data: new Uint8Array(readFileSync(item.shot)),
              mediaType: 'image/png',
              name: basename(item.shot),
            })
            content.push({ type: 'image', attachment: ref })
          } catch (error) {
            log('warn', `attachment save failed: ${String(error?.message ?? error)}`)
          }
        }
      }
    }

    const { createUserMessage } = await import('@deepseek-ai/dsh-llm')
    const message = createUserMessage({ content, source: { kind: 'user' } })
    agent.followup(message)
    return { agentId: String(agent.id ?? ''), agentTitle: agentTitle(agent), prompt, chars: prompt.length }
  }

  async function handleBounty(payload) {
    const bounty = {
      task: String(payload.task ?? ''),
      shot: String(payload.shot ?? ''),
      screen: String(payload.screen ?? ''),
      dir: String(payload.dir ?? ''),
      rect: payload.rect,
      window: payload.window ?? {},
      shots: Array.isArray(payload.shots) ? payload.shots : [],
      cwd: typeof payload.cwd === 'string' ? payload.cwd : '',
      targetSessionId: typeof payload.targetSessionId === 'string' ? payload.targetSessionId : '',
      at: new Date().toISOString(),
    }
    try {
      const enriched = await enrich(bounty)
      bounty.windowInfo = enriched.windowInfo
      bounty.ocr = enriched.ocr
      const delivered = await deliver(bounty, enriched)
      bounty.deliveredTo = delivered.agentId
      bounty.deliveredTitle = delivered.agentTitle
      bounty.promptChars = delivered.chars
      bounty.prompt = delivered.prompt
      state.lastBounty = bounty
      state.history = [bounty, ...state.history].slice(0, 10)
      state.lastError = ''
      log('info', `delivered task=${JSON.stringify(bounty.task)} chars=${delivered.chars} agent=${delivered.agentId}`)
      return { ok: true, bounty }
    } catch (error) {
      bounty.error = String(error?.message ?? error)
      state.lastError = bounty.error
      state.lastBounty = bounty
      log('error', `bounty failed: ${bounty.error}`)
      return { ok: false, bounty, error: bounty.error }
    } finally {
      void syncTargetsFile()
      for (const waiter of state.waiters.splice(0)) {
        try { waiter(bounty) } catch { /* ignore */ }
      }
    }
  }

  /* ---------------------------------------------------------------- helper */

  function startHelper(delayMs = 0) {
    stopHelper()
    if (process.env.DIGITAL_BOUNTY_NO_HELPER === '1') {
      state.lastError = 'helper disabled by DIGITAL_BOUNTY_NO_HELPER (test hook)'
      return
    }
    if (delayMs > 0) {
      state.restartTimer = setTimeout(() => startHelper(0), delayMs)
      return
    }
    if (process.platform !== 'win32') {
      state.lastError = 'frame-and-send needs Windows (WinForms + UI Automation)'
      return
    }
    const settings = state.settings
    try { writeFileSync(TARGETS_PATH, `${JSON.stringify(state.targets, null, 2)}\n`, 'utf8') } catch { /* ignore */ }

    const keymap = { ...SETTINGS_DEFAULTS.keymap, ...(settings.keymap ?? {}) }
    const args = [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA',
      '-File', BOUNTY_PS1,
      '-OutDir', outDir(),
      '-Hotkeys', (Array.isArray(settings.hotkeys) && settings.hotkeys.length > 0 ? settings.hotkeys : [settings.hotkey || 'Alt+Shift+B']).join(','),
      '-Lang', normalizeLanguage(settings.language) ?? 'zh',
      '-Accent', settings.accent || '#ff4d4f',
      '-Dim', String(Math.max(0, Math.min(0.85, Number(settings.dim ?? 0.45)))),
      '-TargetsFile', TARGETS_PATH,
      '-DefaultCwd', currentCwd(),
      '-PanelOpacity', String(clamp(Number(settings.panelOpacity ?? 0.96), 0.55, 1)),
      '-PanelWidth', String(Math.round(clamp(Number(settings.panelWidth ?? 660), 560, 900))),
      '-PanelOffsetY', String(Math.round(clamp(Number(settings.panelOffsetY ?? 12), 0, 80))),
      '-PanelMemory', settings.panelMemory === false ? '0' : '1',
      '-PanelStateFile', PANEL_STATE_PATH,
      '-InputHistory', String(Math.round(clamp(Number(settings.inputHistory ?? 10), 0, 20))),
      '-HistoryFile', HISTORY_PATH,
      '-KeyDispatch', keymap.dispatch,
      '-KeyShot', keymap.shot,
      '-KeyNote', keymap.note,
      '-KeyCycle', keymap.cycle,
      '-KeyCycleBack', keymap.cycleBack,
      '-KeyCancel', keymap.cancel,
      '-TriggerFile', TRIGGER_PATH,
      '-ParentPid', String(process.pid),
    ]
    if (typeof settings.overlayHint === 'string' && settings.overlayHint.trim()) args.push('-HintText', settings.overlayHint.trim())
    if (typeof settings.inputPlaceholder === 'string' && settings.inputPlaceholder.trim()) args.push('-Placeholder', settings.inputPlaceholder.trim())
    // 只有用户改过显示名才覆盖面板标题；否则让助手的语言表决定（8 种语言各自的标题）
    if (typeof settings.displayName === 'string' && settings.displayName.trim() && settings.displayName.trim() !== DISPLAY_NAME) {
      args.push('-UiName', settings.displayName.trim())
    }
    if (settings.askPath === true && settings.targetMode === 'new') args.push('-AskPath')
    if (settings.targetMode === 'session' && settings.targetSessionId) args.push('-DefaultTarget', settings.targetSessionId)

    let child
    try {
      child = spawn(POWERSHELL, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      state.lastError = `helper spawn failed: ${String(error?.message ?? error)}`
      log('error', state.lastError)
      return
    }
    state.stopping = false
    state.helper = child
    state.helperPid = child.pid ?? null

    const generation = state.helperGeneration = (state.helperGeneration ?? 0) + 1
    let buffer = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      buffer += chunk
      let index
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index).trim()
        buffer = buffer.slice(index + 1)
        if (!line) continue
        let payload
        try { payload = JSON.parse(line) } catch { continue }
        if (payload.type === 'ready') {
          state.ready = true
          state.restarts = 0
          state.hotkey = String(payload.hotkey ?? '')
          state.hotkeys = Array.isArray(payload.hotkeys) && payload.hotkeys.length > 0
            ? payload.hotkeys.map((item) => String(item))
            : (state.hotkey ? [state.hotkey] : [])
          log('info', `helper ready, hotkeys=${state.hotkeys.join(',') || '(none)'}`)
        } else if (payload.type === 'bounty') {
          void handleBounty(payload)
        } else if (payload.type === 'error') {
          state.lastError = String(payload.error ?? 'helper error')
          log('error', `helper error: ${state.lastError}`)
        } else if (payload.type === 'cancelled') {
          log('info', 'capture cancelled')
        } else if (payload.type === 'duplicate') {
          log('warn', 'duplicate helper refused to start (mutex)')
          state.lastError = '同一个助手已在运行（互斥量），稍后会自动重试'
        }
      }
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk) => {
      const text = String(chunk).trim()
      if (text) log('debug', `helper stderr: ${text.slice(0, 400)}`)
    })
    child.on('exit', (code) => {
      if (generation !== state.helperGeneration) return
      state.ready = false
      state.helper = null
      if (state.stopping) {
        state.stopping = false
        log('info', `helper stopped code=${code}`)
        return
      }
      log('warn', `helper exited code=${code}`)
      state.restarts += 1
      if (state.disposed || state.restarts > 30) {
        state.lastError = `捕获助手已停止（第 ${state.restarts} 次退出），保存设置或重启 DSH 可恢复`
        return
      }
      const backoff = Math.min(1500 * state.restarts, 15000)
      state.restartTimer = setTimeout(() => { if (!state.disposed) startHelper(0) }, backoff)
    })
  }

  function stopHelper() {
    const child = state.helper
    state.helper = null
    state.ready = false
    state.stopping = true
    if (state.restartTimer !== null && state.restartTimer !== undefined) {
      clearTimeout(state.restartTimer)
      state.restartTimer = null
    }
    if (child === null || child === undefined) return
    try { child.kill() } catch { /* ignore */ }
    if (process.platform === 'win32' && child.pid) {
      try { spawn(`taskkill /pid ${child.pid} /T /F`, { shell: true, windowsHide: true, stdio: 'ignore' }) } catch { /* ignore */ }
    }
  }

  function snapshot() {
    return {
      ok: true,
      ready: state.ready,
      hotkey: state.hotkey,
      hotkeys: state.hotkeys,
      restarts: state.restarts,
      language: state.settings.language,
      displayName: state.settings.displayName,
      outDir: outDir(),
      helperPid: state.helperPid,
      startedAt: state.startedAt,
      lastError: state.lastError,
      panel: {
        opacity: state.settings.panelOpacity,
        width: state.settings.panelWidth,
        offsetY: state.settings.panelOffsetY,
        memory: state.settings.panelMemory,
      },
      settings: state.settings,
      targets: state.targets,
      lastBounty: state.lastBounty === null ? null : {
        task: state.lastBounty.task,
        at: state.lastBounty.at,
        rect: state.lastBounty.rect,
        shot: state.lastBounty.shot,
        shots: Array.isArray(state.lastBounty.shots)
          ? state.lastBounty.shots.map((item) => ({ shot: item.shot, rect: item.rect, note: item.note ?? '' }))
          : [],
        promptPreview: typeof state.lastBounty.prompt === 'string' ? state.lastBounty.prompt.slice(0, 400) : '',
        deliveredTo: state.lastBounty.deliveredTo,
        deliveredTitle: state.lastBounty.deliveredTitle,
        promptChars: state.lastBounty.promptChars,
        error: state.lastBounty.error,
      },
      recent: state.history.map((item) => ({
        task: item.task,
        at: item.at,
        deliveredTo: item.deliveredTo,
        deliveredTitle: item.deliveredTitle,
      })),
    }
  }

  /* ------------------------------------------------------------- lifecycle */

  ctx.effect(() => {
    startHelper(0)
    void syncTargetsFile()
    return () => {
      state.disposed = true
      stopHelper()
    }
  }, 'frame-and-send helper lifecycle')

  ctx.effect(() => {
    const timer = setInterval(() => { void syncTargetsFile() }, 15000)
    const refresh = () => { void syncTargetsFile() }
    try {
      ctx.on('agent/created', refresh)
      ctx.on('agent/disposed', refresh)
    } catch { /* older context without events */ }
    return () => {
      clearInterval(timer)
      try {
        ctx.off?.('agent/created', refresh)
        ctx.off?.('agent/disposed', refresh)
      } catch { /* ignore */ }
    }
  }, 'frame-and-send target refresh')

  /* ----------------------------------------------------------------- tools */

  const registerTool = (definition) => {
    try { ctx.tools.register(definition) } catch (error) {
      log('error', `tool registration failed: ${String(error?.message ?? error)}`)
    }
  }

  registerTool({
    name: 'bounty_status',
    description: 'Report the 框选直达 (Frame & Send) capture helper state: hotkeys, language, readiness, targets and last error.',
    parameters: {},
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } }, required: ['ok'] },
      render: (_args, value) => [{
        type: 'text',
        text: value.ready
          ? `框选直达 ready — hotkeys ${(value.hotkeys ?? []).join(' / ') || value.hotkey || '(unregistered)'}, lang ${value.language}, ${value.targets?.length ?? 0} target(s)`
          : `框选直达 not ready — ${value.lastError || 'capture helper stopped'}`,
      }],
    },
    async execute() {
      if (state.ready !== true && state.helper === null) startHelper(0)
      return snapshot()
    },
  })

  registerTool({
    name: 'bounty_last',
    description: 'Return the most recent 框选直达 prompt (the exact text an agent received) and its screenshot path.',
    parameters: {},
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        properties: {
          ok: { type: 'boolean' },
          prompt: { type: 'string' },
          hotkey: { type: 'string' },
          error: { type: 'string' },
        },
        required: ['ok'],
      },
      render: (_args, value) => [{
        type: 'text',
        text: value.ok ? `Last bounty → ${value.prompt?.slice(0, 300) ?? '(empty)'}` : `No bounty captured yet (hotkey ${value.hotkey || 'unregistered'}).`,
      }],
    },
    execute() {
      const last = state.lastBounty
      if (last === null || last === undefined) return { ok: false, error: 'no bounty captured yet', hotkey: state.hotkey }
      return {
        ok: true,
        hotkey: state.hotkey,
        prompt: last.prompt ?? buildPrompt(last, last.windowInfo ?? {}, last.ocr ?? { text: '' }, state.settings),
      }
    },
  })

  registerTool({
    name: 'bounty_capture',
    description:
      'Open the 框选直达 overlay on the human’s screen (global hotkey, one-line task box, Ctrl+T another shot, Ctrl+A note, Tab to pick the target chat), ' +
      'wait for them to frame a region, then return the captured scene: task text, screenshot path, foreground window text and local OCR text.',
    parameters: {
      timeoutSeconds: { type: 'integer', description: 'How long to wait for the human to frame something (default 180).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        properties: {
          ok: { type: 'boolean' },
          task: { type: 'string' },
          shot: { type: 'string' },
          prompt: { type: 'string' },
          error: { type: 'string' },
        },
        required: ['ok'],
      },
      render: (_args, value) => [{
        type: 'text',
        text: value.ok
          ? `Bounty captured — task ${JSON.stringify(value.task || '')} → ${value.shot}`
          : `Bounty capture unavailable: ${value.error ?? 'unknown error'}`,
      }],
    },
    async execute(args) {
      if (state.ready !== true) {
        if (state.helper === null) startHelper(0)
        const readyBy = Date.now() + 10_000
        while (state.ready !== true && Date.now() < readyBy) await new Promise((resolve) => setTimeout(resolve, 200))
        if (state.ready !== true) return { ok: false, error: state.lastError || 'capture helper is not running yet' }
      }
      // Open the overlay for the human instead of only waiting for a hotkey press.
      try { writeFileSync(TRIGGER_PATH, String(Date.now()), 'utf8') } catch { /* ignore */ }
      const seconds = Number(args?.timeoutSeconds ?? 180)
      const timeoutMs = Math.min(600_000, Math.max(15_000, Math.round(seconds * 1000)))
      const bounty = await new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), timeoutMs)
        state.waiters.push((value) => { clearTimeout(timer); resolve(value) })
      })
      if (bounty === null) return { ok: false, error: `timed out after ${Math.round(timeoutMs / 1000)}s waiting for the human to frame a region` }
      if (bounty.error) return { ok: false, error: bounty.error }
      return {
        ok: true,
        task: bounty.task,
        shot: bounty.shot,
        prompt: bounty.prompt ?? buildPrompt(bounty, bounty.windowInfo ?? {}, bounty.ocr ?? { text: '' }, state.settings),
      }
    },
  })

  /* ---------------------------------------------------------------- routes */

  const webServer = ctx.get('webServer')
  if (webServer !== undefined && webServer !== null) {
    const json = (res, code, value) => {
      res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      res.end(JSON.stringify(value))
    }
    const safe = (res, fn) => {
      try { fn() } catch (error) {
        log('error', `route failed: ${String(error?.message ?? error)}`)
        try { json(res, 500, { ok: false, error: String(error?.message ?? error) }) } catch { /* ignore */ }
      }
    }
    /** 新前缀注册两份：`/frame-and-send/*` 与迁移期的 `/digital-bounty/*` 别名。 */
    const registerRoute = (path, handler, attempt = 0) => {
      const paths = path.startsWith(API_PREFIX) ? [path, `${LEGACY_PREFIX}${path.slice(API_PREFIX.length)}`] : [path]
      for (const target of paths) {
        try {
          ctx.effect(() => webServer.register({ kind: 'exact', path: target, handler }), `frame-and-send route ${target}`)
        } catch (error) {
          if (attempt < 6) {
            setTimeout(() => registerRoute(path, handler, attempt + 1), 250)
            continue
          }
          log('error', `route ${target} registration failed: ${String(error?.message ?? error)}`)
        }
      }
    }

    const UI_HTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>框选直达 · 诊断</title>
<style>
:root{color-scheme:dark}
body{margin:0;background:#0f1017;color:#e8eefc;font:14px/1.6 "Segoe UI","Microsoft YaHei",sans-serif}
.wrap{max-width:760px;margin:32px auto;padding:20px 24px;border:1px solid rgba(255,255,255,.1);border-radius:16px;background:linear-gradient(180deg,#171926,#12131b)}
h1{font-size:16px;margin:0 0 4px}
.sub{color:#8e97ad;font-size:12px;margin-bottom:18px}
.kv{display:grid;grid-template-columns:150px 1fr;gap:6px 12px;margin-bottom:16px}
.k{color:#8e97ad}
.ok{color:#43d67f}.err{color:#ff7a80}
pre{margin:12px 0 0;padding:12px;background:#0b0c12;border:1px solid rgba(255,255,255,.08);border-radius:10px;color:#9aa3b8;font-size:11.5px;max-height:320px;overflow:auto;white-space:pre-wrap}
</style></head><body><div class="wrap">
<h1>框选直达 · 诊断</h1>
<div class="sub">只读。设置请到 DSH 的「设置 → 框选直达」或侧栏 🎯 抽屉里改；本页只用于排障。</div>
<div class="kv" id="kv"></div>
<pre id="raw"></pre>
</div><script>
async function load(){
  const s = await (await fetch('/frame-and-send/state',{cache:'no-store'})).json()
  const rows = [
    ['状态', s.ready ? '<span class=ok>就绪</span>' : '<span class=err>未就绪</span>'],
    ['实际热键', (s.hotkeys||[]).join(' / ') || s.hotkey || '(未注册)'],
    ['重启次数', String(s.restarts ?? 0)],
    ['错误', s.lastError || '—'],
    ['输出目录', s.outDir || '—'],
    ['助手 pid', String(s.helperPid ?? '—')],
    ['目标会话', String((s.targets||[]).length)]
  ]
  document.getElementById('kv').innerHTML = rows.map(r => '<div class=k>'+r[0]+'</div><div>'+r[1]+'</div>').join('')
  document.getElementById('raw').textContent = JSON.stringify({settings:s.settings,lastBounty:s.lastBounty},null,2)
}
load(); setInterval(load, 3000)
</script></body></html>`

    registerRoute(`${API_PREFIX}/ui`, (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      res.end(UI_HTML)
    })

    /** JSON POST 只接受同源 + application/json：避免任意网页用 text/plain 表单改设置。 */
    const guardedPost = (req, res, handler) => {
      const type = String(req.headers['content-type'] ?? '').toLowerCase()
      if (!type.startsWith('application/json')) {
        json(res, 415, { ok: false, error: 'content-type must be application/json' })
        return
      }
      const origin = req.headers.origin
      if (typeof origin === 'string' && origin && origin !== `http://${req.headers.host}` && origin !== `https://${req.headers.host}`) {
        json(res, 403, { ok: false, error: 'origin not allowed' })
        return
      }
      let body = ''
      let bytes = 0
      req.on('data', (chunk) => {
        bytes += chunk.length
        if (bytes > 200_000) { req.destroy(); return }
        body += chunk
      })
      req.on('error', () => { try { json(res, 400, { ok: false, error: 'request aborted' }) } catch { /* ignore */ } })
      req.on('end', () => {
        if (bytes > 200_000) { try { json(res, 413, { ok: false, error: 'payload too large' }) } catch { /* ignore */ } return }
        let patch
        try { patch = JSON.parse(body || '{}') } catch { json(res, 400, { ok: false, error: 'invalid json' }); return }
        safe(res, () => handler(isPlainObject(patch) ? patch : {}))
      })
    }

    registerRoute(STATE_ROUTE, (_req, res) => safe(res, () => json(res, 200, snapshot())))
    registerRoute(TARGETS_ROUTE, (_req, res) => safe(res, () => json(res, 200, { ok: true, targets: state.targets })))

    registerRoute(SETTINGS_ROUTE, (req, res) => {
      if (req.method === 'GET') {
        safe(res, () => json(res, 200, { ok: true, settings: state.settings, targets: state.targets, defaults: SETTINGS_DEFAULTS }))
        return
      }
      if (req.method !== 'POST') { json(res, 405, { ok: false, error: 'method not allowed' }); return }
      guardedPost(req, res, (patch) => {
        if (patch.targetMode !== undefined && !['new', 'auto', 'queue', 'session'].includes(patch.targetMode)) {
          json(res, 400, { ok: false, error: 'targetMode 只支持 new/auto/queue/session' })
          return
        }
        if (patch.language !== undefined && normalizeLanguage(patch.language) === undefined) {
          json(res, 400, { ok: false, error: `language 不支持，可用 ${LANGUAGE_CODES.join(' / ')}` })
          return
        }
        if (Array.isArray(patch.hotkeys) && patch.hotkeys.length > 0 && !patch.hotkeys.some((item) => validHotkey(item))) {
          json(res, 400, { ok: false, error: '热键至少要带一个修饰键（Ctrl/Alt/Shift/Win），例如 Alt+Shift+B' })
          return
        }
        const before = state.settings
        const { settings: next, warnings } = normalizeSettings({ ...before, ...patch }, before)
        state.settings = next
        const saved = saveSettings(next)
        const restartKeys = [
          'hotkeys', 'hotkey', 'language', 'accent', 'dim', 'overlayHint', 'inputPlaceholder',
          'panelOpacity', 'panelWidth', 'panelOffsetY', 'panelMemory', 'inputHistory',
          'keymap', 'targetMode', 'targetSessionId', 'askPath', 'displayName', 'outDir', 'cwd',
        ]
        const needsRestart = restartKeys.some((key) => JSON.stringify(before[key]) !== JSON.stringify(next[key]))
        if (needsRestart) {
          state.restarts = 0
          startHelper(700)
        } else if (state.helper === null) {
          // 助手已经停了：即使没有渲染项变化也尝试拉起（否则「原样保存」救不回来）
          state.restarts = 0
          startHelper(0)
        }
        void syncTargetsFile()
        json(res, 200, { ok: true, saved, restarted: needsRestart, settings: state.settings, warnings })
      })
    })

    registerRoute(`${API_PREFIX}/test-hotkey`, (req, res) => {
      if (req.method !== 'POST') { json(res, 405, { ok: false, error: 'method not allowed' }); return }
      guardedPost(req, res, async (patch) => {
        const hotkey = String(patch.hotkey ?? '').trim()
        if (!validHotkey(hotkey)) {
          json(res, 400, { ok: false, hotkey, error: '热键至少要带一个修饰键（Ctrl/Alt/Shift/Win）' })
          return
        }
        const result = await runHelper(BOUNTY_PS1, ['-ProbeHotkey', hotkey, '-NoMutex'], 15_000)
        json(res, 200, {
          ok: result?.ok === true,
          hotkey: String(result?.hotkey ?? hotkey),
          error: result?.ok === true ? '' : String(result?.error ?? 'probe failed'),
        })
      })
    })

    registerRoute(`${API_PREFIX}/capture`, (req, res) => {
      if (req.method !== 'POST') { json(res, 405, { ok: false, error: 'method not allowed' }); return }
      guardedPost(req, res, () => {
        if (state.ready !== true) {
          if (state.helper === null) startHelper(0)
          json(res, 503, { ok: false, error: state.lastError || '捕获助手未就绪' })
          return
        }
        try {
          mkdirSync(DATA_ROOT, { recursive: true })
          writeFileSync(TRIGGER_PATH, String(Date.now()), 'utf8')
          json(res, 200, { ok: true })
        } catch (error) {
          json(res, 500, { ok: false, error: String(error?.message ?? error) })
        }
      })
    })

    registerRoute(`${API_PREFIX}/panel-reset`, (req, res) => {
      if (req.method !== 'POST') { json(res, 405, { ok: false, error: 'method not allowed' }); return }
      guardedPost(req, res, () => {
        try { rmSync(PANEL_STATE_PATH, { force: true }) } catch { /* ignore */ }
        json(res, 200, { ok: true })
      })
    })

  }

  /* --------------------------------------------------------------- command */

  const commands = ctx.get('commands')
  if (commands !== undefined && commands !== null) {
    try {
      ctx.effect(() => commands.register({
        name: 'bounty',
        description: '框选屏幕任意区域，说一句就直接派给当前会话（框选直达）',
        handler: async () => {
          if (state.ready !== true && state.helper === null) startHelper(0)
          await refreshTargets()
          const hotkeys = (state.hotkeys.length > 0 ? state.hotkeys : state.settings.hotkeys).join(' / ')
          try { writeFileSync(TRIGGER_PATH, String(Date.now()), 'utf8') } catch { /* ignore */ }
          return {
            kind: 'success',
            text: `框选直达已就绪：${hotkeys} 框选 → 说一句 → Enter（已同时触发一次框选）。Ctrl+T 再截一张 · Ctrl+A 加备注 · Tab 换目标（共 ${state.targets.length} 个会话；默认模式 ${state.settings.targetMode}）。`,
          }
        },
      }), 'frame-and-send /bounty command')
    } catch (error) {
      log('warn', `command registration failed: ${String(error?.message ?? error)}`)
    }
  }
}

export { apply, inject, name }
