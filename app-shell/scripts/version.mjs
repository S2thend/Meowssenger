import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const dir = resolve(import.meta.dirname, '..')
const read = path => readFileSync(resolve(dir, path), 'utf8')
const pkg = JSON.parse(read('package.json'))
const lock = JSON.parse(read('package-lock.json'))
const tauri = JSON.parse(read('src-tauri/tauri.conf.json'))
const cargo = read('src-tauri/Cargo.toml')
const cargoLock = read('src-tauri/Cargo.lock')
const crate = /(name = "meowssenger"\r?\nversion = ")([^"]+)"/
const next = process.argv[2]
const version = next ?? tauri.version

// Stable three-part versions keep Android versionCode and Windows installer versions ordered.
if (!/^(0|[1-9]\d?)\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/.test(version)
    || Number(version.split('.')[1]) > 255 || version === '0.0.0') {
  throw new Error('Expected a numeric version such as 0.28.0 (major 0–99, minor 0–255, patch 0–999).')
}
const current = [pkg.version, lock.version, lock.packages[''].version, tauri.version,
  cargo.match(crate)?.[2], cargoLock.match(crate)?.[2]]
if (current.some(v => !v)) throw new Error('Missing version field in app-shell')
if (next) {
  const write = (path, value) => writeFileSync(resolve(dir, path), value)
  const json = (path, value) => write(path, JSON.stringify(value, null, 2) + '\n')
  pkg.version = lock.version = lock.packages[''].version = tauri.version = next
  json('package.json', pkg)
  json('package-lock.json', lock)
  json('src-tauri/tauri.conf.json', tauri)
  const update = source => source.replace(crate, (_, prefix) => prefix + next + '"')
  write('src-tauri/Cargo.toml', update(cargo))
  write('src-tauri/Cargo.lock', update(cargoLock))
} else if (current.some(v => v !== version)) {
  throw new Error('Version mismatch. Run node app-shell/scripts/version.mjs ' + version)
}
console.log('v' + version)
