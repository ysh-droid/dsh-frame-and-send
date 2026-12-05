/**
 * Install Frame & Send into a DSH profile **as a plugin bundle**, so it shows up
 * under Plugins → installed plugins with an on/off switch.
 *
 *   node install.mjs                          # default profile (DSH_PROFILE_DIR)
 *   node install.mjs --profile D:\dsh-home\profiles\desktop
 *   node install.mjs --link                   # dev: depend on this checkout (file:…) instead of a copy
 *   node install.mjs --legacy-row             # fallback: manual loader row, no bundle entry
 *   node install.mjs --uninstall
 *
 * What it changes (idempotent):
 *   1. copies this package to `<profile>/node_modules/dsh-frame-and-send`
 *   2. adds it to `dsh.profile.bundles` (bundle mode only). **No `file:` dependency is
 *      written by default**: the copy is the install, so unplugging the drive this
 *      checkout lives on cannot break the profile
 *   3. removes any manual `- insert:` row for it from `<profile>/cordis.patch.yml`
 *      (the row now comes from the package's own cordis.patch.yml)
 *   4. cleans up the pre-0.3 package id `dsh-digital-bounty` (directory, dependency,
 *      bundle entry, manual row) so an upgrade cannot load the plugin twice
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const PACKAGE = 'dsh-frame-and-send'
const ENTRY_ID = PACKAGE
const LEGACY_PACKAGES = ['dsh-digital-bounty']
const TAG = '[frame-and-send]'
const SKIP_DIRS = new Set(['node_modules', 'test', 'docs', '.git', '.github', 'dist'])

const argv = process.argv.slice(2)
const uninstall = argv.includes('--uninstall')
const legacyRow = argv.includes('--legacy-row')
const linkMode = argv.includes('--link')
const profileFlag = argv.indexOf('--profile')
const profileDir = profileFlag >= 0 && argv[profileFlag + 1]
  ? resolve(argv[profileFlag + 1])
  : (process.env.DSH_PROFILE_DIR ?? join(process.env.DSH_HOME ?? 'D:\\dsh-home', 'profiles', 'desktop'))

const patchPath = join(profileDir, 'cordis.patch.yml')
const profilePkgPath = join(profileDir, 'package.json')
const modulesDir = join(profileDir, 'node_modules')
const target = join(modulesDir, PACKAGE)

const ROW = [
  '- insert:',
  `    - id: ${ENTRY_ID}`,
  `      name: ${PACKAGE}`,
  '      inject: [ tools ]',
  '      config:',
  '        displayName: 框选直达',
  '        language: zh',
  '        hotkeys: [Alt+Shift+B]',
  "        accent: '#ff4d4f'",
  '        dim: 0.45',
  '        panelOpacity: 0.96',
  '        panelWidth: 660',
  '        panelOffsetY: 12',
  '        panelMemory: true',
  '        inputHistory: 10',
  '        targetMode: new',
  '        askPath: false',
  '        ocr: true',
  '        windowInfo: true',
  '        windowInfoLimit: 2000',
  '        attachImage: true',
  '',
].join('\n')

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
const writeJson = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8')

function fail(message) {
  console.error(`${TAG} ${message}`)
  process.exit(1)
}

/** Drop the manual loader row for one id (if the user ever added one). */
function stripUserRow(id) {
  if (!existsSync(patchPath)) return false
  const text = readFileSync(patchPath, 'utf8')
  const index = text.indexOf(`- insert:\n    - id: ${id}`)
  if (index < 0) return false
  const rest = text.slice(index)
  const end = rest.indexOf('\n- ', 1)
  const block = end >= 0 ? rest.slice(0, end) : rest
  writeFileSync(patchPath, `${text.replace(block, '').trimEnd()}\n`, 'utf8')
  return true
}

/** Remove a pre-0.3 install so the same plugin cannot be composed twice. */
function dropPackage(name) {
  const dir = join(modulesDir, name)
  if (existsSync(dir)) {
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ }
    console.log(`${TAG} removed legacy package dir ${dir}`)
  }
  const pkg = readJson(profilePkgPath)
  let changed = false
  if (pkg.dependencies && pkg.dependencies[name]) { delete pkg.dependencies[name]; changed = true }
  if (Array.isArray(pkg.dsh?.profile?.bundles)) {
    const next = pkg.dsh.profile.bundles.filter((item) => item !== name)
    if (next.length !== pkg.dsh.profile.bundles.length) { pkg.dsh.profile.bundles = next; changed = true }
  }
  if (changed) writeJson(profilePkgPath, pkg)
  if (stripUserRow(name)) console.log(`${TAG} removed legacy loader row for ${name}`)
}

if (!existsSync(profileDir)) fail(`profile directory not found: ${profileDir}`)
if (!existsSync(profilePkgPath)) fail(`profile package.json not found: ${profilePkgPath}`)

/* ---------------------------------------------------------------- uninstall */

if (uninstall) {
  dropPackage(PACKAGE)
  console.log(`${TAG} uninstalled (restart DSH to take effect)`)
  process.exit(0)
}

/* ------------------------------------------------------------------ install */

const SAME_DIR = resolve(HERE) === resolve(target)

mkdirSync(modulesDir, { recursive: true })
if (!SAME_DIR) {
  if (existsSync(target)) {
    try { rmSync(target, { recursive: true, force: true }) } catch { /* ignore */ }
  }
  try {
    cpSync(HERE, target, {
      recursive: true,
      filter: (src) => {
        const rel = relative(HERE, src)
        if (rel === '') return true
        const [head] = rel.split(sep)
        if (SKIP_DIRS.has(head)) return false
        return !/\.(tgz|zip)$/i.test(rel)
      },
    })
    console.log(`${TAG} installed to ${target}`)
  } catch (error) {
    fail(`copy failed: ${String(error?.message ?? error)}`)
  }
} else {
  // Running from the installed package itself: never copy a directory onto itself.
  console.log(`${TAG} already installed in place (${target}); registering only`)
}

// The loader JSON.parses the package manifest; a BOM would disable the whole row.
try {
  const targetPkg = join(target, 'package.json')
  const raw = readFileSync(targetPkg, 'utf8').replace(/^\uFEFF/, '')
  writeFileSync(targetPkg, `${JSON.stringify(JSON.parse(raw), null, 2)}\n`, 'utf8')
} catch (error) {
  console.warn(`${TAG} package.json normalization skipped: ${String(error?.message ?? error)}`)
}

for (const legacy of LEGACY_PACKAGES) dropPackage(legacy)

const pkg = readJson(profilePkgPath)
pkg.dependencies = pkg.dependencies ?? {}
// Self-contained by default: the profile keeps a real copy under node_modules and **no**
// `file:` dependency pointing back at the checkout. A dependency on removable media
// (E:\...) makes the whole harness fail to boot once that drive is gone.
if (linkMode) {
  pkg.dependencies[PACKAGE] = `file:${HERE.replace(/\\/g, '/')}`
  console.log(`${TAG} linked dependency: file:${HERE}`)
} else {
  delete pkg.dependencies[PACKAGE]
}
for (const legacy of LEGACY_PACKAGES) delete pkg.dependencies[legacy]

pkg.dsh = pkg.dsh ?? {}
pkg.dsh.profile = pkg.dsh.profile ?? {}
const bundles = pkg.dsh.profile.bundles ?? []
if (legacyRow) {
  pkg.dsh.profile.bundles = bundles.filter((name) => name !== PACKAGE)
} else if (!bundles.includes(PACKAGE)) {
  bundles.push(PACKAGE)
  pkg.dsh.profile.bundles = bundles
}
writeJson(profilePkgPath, pkg)
console.log(`${TAG} profile package.json: ${linkMode ? `linked file:${HERE}` : 'self-contained copy (no file: dependency)'}, ${legacyRow ? 'bundle entry skipped (legacy row mode)' : 'added to dsh.profile.bundles'}`)

// The package-local patch must carry the insert row — that row is what loads the plugin.
const pkgPatchPath = join(target, 'cordis.patch.yml')
if (existsSync(pkgPatchPath)) {
  const current = readFileSync(pkgPatchPath, 'utf8')
  if (!current.includes(`- id: ${ENTRY_ID}`)) {
    writeFileSync(pkgPatchPath, ROW, 'utf8')
    console.log(`${TAG} wrote the package bundle patch`)
  }
}

// In bundle mode the profile must not carry the same row again.
if (!legacyRow) {
  if (stripUserRow(ENTRY_ID)) console.log(`${TAG} removed the manual loader row from the profile patch`)
} else {
  const text = existsSync(patchPath) ? readFileSync(patchPath, 'utf8') : ''
  if (!text.includes(`- id: ${ENTRY_ID}`)) {
    const trimmed = text.trimEnd()
    const base = trimmed === '[]' ? '' : `${trimmed}\n`
    writeFileSync(patchPath, `${base}${ROW}`, 'utf8')
    console.log(`${TAG} wrote the manual loader row (legacy row mode)`)
  }
}

console.log('')
console.log('  Done. Restart DeepSeek Harness, then:')
console.log('    · Plugins → installed plugins lists dsh-frame-and-send (with a switch)')
console.log('    · Plugins page shows the Frame & Send card')
console.log('    · Settings → Frame & Send, or the crosshair button in the chat header')
console.log('    · Alt+Shift+B → frame → one line → Enter')
