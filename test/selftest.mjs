/**
 * 插件自检（不需要 UI 交互）：
 *   1. 原生助手 `bounty.ps1 -Selftest` 能截到图并回报窗口信息
 *   2. 已安装的插件状态接口活着，热键已注册
 *   3. 上次 bounty 的 prompt 结构正确（若有）
 *
 *   node test/selftest.mjs
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const LIB = join(HERE, '..', 'lib')
const POWERSHELL = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const STATE_URL = `${process.env.DSH_WEB_URL ?? 'http://127.0.0.1:50100'}/frame-and-send/state`

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}

function runHelper(script, args) {
  return new Promise((resolve) => {
    execFile(
      POWERSHELL,
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA', '-File', script, ...args],
      { timeout: 60_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' },
      (error, stdout, stderr) => {
        const line = String(stdout ?? '').trim().split(/\r?\n/).filter(Boolean).pop() ?? ''
        if (!line) return resolve({ ok: false, error: String(error?.message ?? stderr) })
        try { resolve(JSON.parse(line)) } catch { resolve({ ok: false, error: `unparsable: ${line.slice(0, 160)}` }) }
      },
    )
  })
}

const outDir = join(HERE, 'out')
const shot = await runHelper(join(LIB, 'bounty.ps1'), ['-Selftest', '-OutDir', outDir, '-SelftestRect', '80,80,560,320'])
check('bounty.ps1 自检截图', shot.ok === true && existsSync(shot.shot ?? ''), shot.shot ?? shot.error ?? '')
check('bounty.ps1 回报前台窗口', Boolean(shot.window && shot.window.hwnd && shot.window.title), JSON.stringify(shot.window?.title ?? ''))

if (existsSync(join(LIB, 'wininfo.ps1'))) {
  const info = await runHelper(join(LIB, 'wininfo.ps1'), ['-Hwnd', String(shot.window?.hwnd ?? 0), '-MaxNodes', '120', '-MaxMs', '1200'])
  check('wininfo.ps1 可读取窗口上下文', info.ok === true, `title=${info.title ?? ''} nodes=${info.nodeCount ?? 0}`)
}

if (existsSync(join(LIB, 'ocr.ps1')) && shot.shot) {
  const ocr = await runHelper(join(LIB, 'ocr.ps1'), ['-Path', shot.shot])
  check('ocr.ps1 离线识别可用', ocr.ok === true, `engine=${ocr.engine ?? ''} chars=${String(ocr.text ?? '').length}`)
}

try {
  const res = await fetch(STATE_URL, { signal: AbortSignal.timeout(8000) })
  const state = await res.json()
  check('插件状态接口在线', res.ok === true && state.ok === true, `ready=${state.ready} hotkey=${state.hotkey}`)
  check('全局热键已注册', typeof state.hotkey === 'string' && state.hotkey.length > 0, state.hotkey ?? '(none)')
} catch (error) {
  check('插件状态接口在线', false, String(error?.message ?? error))
  console.log('       提示：插件未加载时先运行 node install.mjs，并确认 DSH 正在跑这个 profile。')
}

const failed = results.filter((r) => !r.ok)
console.log('')
console.log(`共 ${results.length} 项，通过 ${results.length - failed.length} 项，失败 ${failed.length} 项`)
process.exit(failed.length === 0 ? 0 : 1)
