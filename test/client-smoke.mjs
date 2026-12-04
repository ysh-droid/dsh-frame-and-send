/**
 * 客户端半区冒烟测试（不需要浏览器）：
 * 用假的 window.__ModuleLoader__ + 假 React 跑一遍 factory，确认三个插槽都注册成功。
 *
 *   node test/client-smoke.mjs
 */
const registered = []

const fakeReact = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  Fragment: Symbol('Fragment'),
  useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
  useEffect: () => {},
  useCallback: (fn) => fn,
  useMemo: (fn) => fn(),
  useRef: (init) => ({ current: init }),
  useId: () => 'id',
}

globalThis.window = {
  __ModuleLoader__: {
    load(config) {
      const mod = config.factory((name) => {
        if (name === 'react') return fakeReact
        throw new Error(`unexpected require: ${name}`)
      })
      if (!mod || typeof mod.apply !== 'function') throw new Error('factory did not return { apply }')
      const ctx = {
        slots: {
          inject(key, fn) {
            if (typeof fn !== 'function') throw new Error('slots.inject expects a function')
            return fn()
          },
          register(meta, component) {
            registered.push({ slot: meta.name, id: meta.id, component: typeof component })
            return () => {}
          },
        },
      }
      mod.apply(ctx)
      console.log('  ok   module loaded', { name: config.id, exports: Object.keys(mod).join(',') })
    },
  },
}

await import(`file:///E:/ai/digital-bounty-dsh-plugin/lib/client.js`)

const expected = ['conversation.session.header.actions', 'settings.section', 'settings.plugins.tab']
const found = registered.map((r) => r.slot)
let failed = 0
for (const slot of expected) {
  if (found.includes(slot)) console.log(`  ok   slot ${slot}`)
  else { console.log(`  FAIL slot ${slot} 未注册`); failed++ }
}
for (const reg of registered) {
  if (reg.component !== 'function') { console.log(`  FAIL ${reg.slot} 组件类型 ${reg.component}`); failed++ }
}
console.log('')
console.log(`共 ${expected.length + registered.length} 项检查，失败 ${failed} 项`)
process.exit(failed === 0 ? 0 : 1)
