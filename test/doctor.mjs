/**
 * 离线体检：不开 DSH、不联网，检查「插件是否被 profile 当成 bundle 正确认领」。
 *
 *   node test/doctor.mjs
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const PKG_ROOT = resolve(HERE, '..')
const PACKAGE = 'dsh-frame-and-send'
const profileDir = process.env.DSH_PROFILE_DIR ?? join(process.env.DSH_HOME ?? 'D:\\dsh-home', 'profiles', 'desktop')

const rows = []
const ok = (name, detail = '') => { rows.push({ name, ok: true }); console.log(`  ok   ${name}${detail ? ` — ${detail}` : ''}`) }
const bad = (name, detail = '') => { rows.push({ name, ok: false }); console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`) }
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''))
const readText = (p) => readFileSync(p, 'utf8').replace(/^\uFEFF/, '')

/* profile + package.json */
const profilePkgPath = join(profileDir, 'package.json')
let profilePkg = null
if (existsSync(profilePkgPath)) {
  try {
    profilePkg = readJson(profilePkgPath)
    ok('profile package.json', profileDir)
  } catch (error) {
    bad('profile package.json', String(error?.message ?? error))
  }
} else bad('profile package.json', 'missing')

/* bundle membership */
if (profilePkg) {
  const bundles = profilePkg.dsh?.profile?.bundles ?? []
  bundles.includes(PACKAGE)
    ? ok('dsh.profile.bundles 登记', '已安装插件列表靠这个')
    : bad('dsh.profile.bundles 登记', `缺 ${PACKAGE}（插件页不会出现开关）`)
  const dep = profilePkg.dependencies?.[PACKAGE]
  if (!dep) ok('自包含安装', 'node_modules 里的副本即安装，没有 file: 依赖')
  else ok('profile 依赖声明', `${dep}（若指向外部磁盘，拔盘后 harness 会起不来）`)
}

/* user patch layer：不能有同 id 的手动行（否则重复插入） */
const patchPath = join(profileDir, 'cordis.patch.yml')
if (existsSync(patchPath)) {
  const text = readText(patchPath)
  const manual = (text.match(new RegExp(`- id: ${PACKAGE}`, 'g')) ?? []).length
  manual === 0
    ? ok('用户 patch 层无重复行', '行来自 bundle patch')
    : bad('用户 patch 层无重复行', `${manual} 处手动行，会与 bundle 重复`)
  const strayEmpty = /^\s*\[\]\s*$/m.test(text) && text.trim().length > 4
  if (strayEmpty) bad('patch YAML 形态', '出现孤立 `[]`')
  else ok('patch YAML 形态')
} else bad('cordis.patch.yml', 'missing')

/* installed copy */
const installed = join(profileDir, 'node_modules', PACKAGE)
if (existsSync(join(installed, 'package.json'))) {
  ok('profile 内包目录', installed)
  try {
    const pkg = JSON.parse(readText(join(installed, 'package.json')))
    pkg.dsh?.client ? ok('browser 半区声明', `platform=${pkg.dsh.client.platform}`) : bad('browser 半区声明', '缺 dsh.client')
    pkg.dsh?.bundle?.patch ? ok('bundle patch 声明', pkg.dsh.bundle.patch) : bad('bundle patch 声明', '缺 dsh.bundle.patch')
  } catch (error) {
    bad('包内 package.json 可解析', String(error?.message ?? error))
  }
  const bundlePatch = existsSync(join(installed, 'cordis.patch.yml')) ? readText(join(installed, 'cordis.patch.yml')) : ''
  bundlePatch.includes(`- id: ${PACKAGE}`)
    ? ok('包内 bundle patch 有 loader 行')
    : bad('包内 bundle patch 有 loader 行', '行缺失，bundle 不会加载插件')
} else bad('profile 内包目录', '用 node install.mjs 安装')

/* imports */
try {
  const mod = await import(`file:///${join(PKG_ROOT, 'lib', 'host.js').replace(/\\/g, '/')}`)
  mod.apply && mod.inject && mod.name === 'frame-and-send'
    ? ok('host 模块可导入', `inject=${JSON.stringify(mod.inject)}`)
    : bad('host 模块导出', Object.keys(mod).join(','))
} catch (error) {
  bad('host 模块可导入', String(error?.message ?? error))
}
try {
  await import(`file:///${join(PKG_ROOT, 'lib', 'client.js').replace(/\\/g, '/')}`)
  ok('client 包可被 Node 导入')
} catch (error) {
  bad('client 包可被 Node 导入', String(error?.message ?? error))
}

for (const file of ['bounty.ps1', 'wininfo.ps1', 'ocr.ps1']) {
  existsSync(join(PKG_ROOT, 'lib', file)) ? ok(`助手脚本 ${file}`) : bad(`助手脚本 ${file}`, 'missing')
}

const failed = rows.filter((r) => !r.ok)
console.log('')
console.log(`共 ${rows.length} 项，通过 ${rows.length - failed.length} 项，失败 ${failed.length} 项`)
process.exit(failed.length === 0 ? 0 : 1)
