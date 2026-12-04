/**
 * 线上自检：确认插件已经装进正在跑的 DSH（不启动任何 UI）。
 *
 *   node test/verify-live.mjs
 *   DSH_WEB_URL=http://127.0.0.1:50100 node test/verify-live.mjs
 *
 * 端口取 DSH_WEB_URL（桌面版默认 50100）；插件路由就挂在 DSH 的 web 端口上。
 */
const base = process.env.DSH_WEB_URL ?? 'http://127.0.0.1:50100'
const results = []

function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}

async function getJson(path) {
  const res = await fetch(base + path, { signal: AbortSignal.timeout(8000) })
  const text = await res.text()
  let body
  try { body = JSON.parse(text) } catch { body = { raw: text.slice(0, 200) } }
  return { status: res.status, body }
}

try {
  const state = await getJson('/frame-and-send/state')
  check('状态接口', state.status === 200 && state.body.ok === true, `http ${state.status}`)
  check('捕获助手就绪', state.body.ready === true, `hotkeys=${(state.body.hotkeys ?? []).join('/') || state.body.hotkey || '-'} helper=${state.body.helperPid ?? '-'}`)
  check('热键至少一个', Array.isArray(state.body.hotkeys) ? state.body.hotkeys.length > 0 : typeof state.body.hotkey === 'string' && state.body.hotkey.length > 0, (state.body.hotkeys ?? [state.body.hotkey]).join(' / '))
  check('语言设置', typeof state.body.language === 'string', state.body.language ?? '')
  check('目标会话列表', Array.isArray(state.body.targets), `${state.body.targets?.length ?? 0} 个`)
  check('面板设置已下发', typeof state.body.panel?.opacity === 'number', JSON.stringify(state.body.panel ?? null))
  check('最近一次框选', state.body.lastBounty !== null, state.body.lastBounty?.deliveredTitle ?? '(none)')
} catch (error) {
  check('状态接口', false, String(error?.message ?? error))
}

try {
  const settings = await getJson('/frame-and-send/settings')
  const s = settings.body.settings ?? {}
  check('设置读取', settings.status === 200 && settings.body.ok === true, JSON.stringify(s).slice(0, 120))
  check('设置含 hotkeys/keymap/panel', Array.isArray(s.hotkeys) && typeof s.keymap === 'object' && typeof s.panelOpacity === 'number', `hotkeys=${(s.hotkeys ?? []).join('/')}`)
} catch (error) {
  check('设置读取', false, String(error?.message ?? error))
}

try {
  const targets = await getJson('/frame-and-send/targets')
  check('目标会话接口', targets.status === 200 && Array.isArray(targets.body.targets), `${targets.body.targets?.length ?? 0} 个`)
} catch (error) {
  check('目标会话接口', false, String(error?.message ?? error))
}

try {
  const res = await fetch(`${base}/frame-and-send/ui`, { signal: AbortSignal.timeout(8000) })
  check('诊断页可打开', res.status === 200, `http ${res.status}`)
} catch (error) {
  check('诊断页可打开', false, String(error?.message ?? error))
}

/* 说明：浏览器半区的槽位注册无法从 HTTP 判断（/plugins 路由按 rev 分发，裸路径 404 是正常的）。
   真正的验证方式是打开 GUI 看侧栏 🎯 与「设置 → 框选直达」；这里只确认 settings 接口带 defaults。 */
try {
  const settings = await getJson('/frame-and-send/settings')
  check('设置接口带 defaults（旧版没有）', settings.body.defaults !== undefined, settings.body.defaults === undefined ? '请重启 DSH 加载新宿主半区' : 'ok')
} catch (error) {
  check('设置接口带 defaults', false, String(error?.message ?? error))
}

const failed = results.filter((r) => !r.ok)
console.log('')
console.log(`共 ${results.length} 项，通过 ${results.length - failed.length} 项，失败 ${failed.length} 项`)
if (failed.length) {
  console.log('提示：宿主半区是启动时从 profile 的 node_modules 读取的 —— 改完代码要重装并重启 DSH：')
  console.log('  node install.mjs && 重启DSH.cmd')
}
process.exit(failed.length === 0 ? 0 : 1)
