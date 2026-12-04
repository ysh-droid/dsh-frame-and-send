const mod = await import('file:///D:/dsh-home/profiles/desktop/node_modules/dsh-frame-and-send/lib/host.js').catch(e => { console.log('IMPORT ERR', e.message); process.exit(1) })
const registered = []
const ctx = {
  logger: () => ({ info: (m) => console.log('info', m), warn: (m) => console.log('warn', m), error: (m) => console.log('error', m), debug: () => {} }),
  effect: (fn, label) => { try { const d = fn(); if (typeof d === 'function') registered.push(label) } catch (e) { console.log('EFFECT ERR', label, e.message) } },
  tools: { register: (t) => console.log('tool', t.name) },
  get: (name) => {
    if (name === 'webServer') return { register: (r) => { console.log('route', r.path); return () => {} } }
    if (name === 'agents') return { list: () => [] }
    if (name === 'attachments') return null
    if (name === 'commands') return { register: (c) => { console.log('command', c.name); return () => {} } }
    return undefined
  },
}
try { mod.apply(ctx, {}); console.log('APPLY OK') } catch (e) { console.log('APPLY ERR:', e.stack) }
process.exit(0)
