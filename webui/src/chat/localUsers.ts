import { newChatId } from './types.ts'
import { decode, defaultId, defaultUserRecord, encode, libraries, library, openDatabase, packSettings, passwordKey, protectLegacyFile, seal, transaction, unpackSettings, unseal,
  type Cipher, type TransactionAction, type Library, type Preferences, type Protection, type Scope, type UserRecord } from './accountDB.ts'

export type LocalUser = { id: string; name: string; protected: boolean; avatar?: string; passwordHint?: string }
type Profile = { avatar?: string; bio?: string; passwordHint?: string }
export const maxBio = 500
export const maxHint = 120
const bioKey = 'meow-profile-bio'
type Session = Scope & { lifetime: AbortController; db: IDBDatabase; generation: string; prefs: Preferences }
let session: Session | undefined
let database: IDBDatabase | undefined
let channel: BroadcastChannel | undefined
const stale = 'Local user changed. Sign in again.'
const duplicate = 'That user name is already taken.'
const wrong = 'Incorrect password.'
const defaultNames = ['Default user', '默认用户']
function validAvatar(value: string) {
  return value.length <= 128 * 1024 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
}
// The picker may only see the public fields. A bio lives in private preferences.
function summary(user: UserRecord): LocalUser {
  const result: LocalUser = { id: user.id, name: user.name, protected: !!user.protection }
  if (user.avatar && validAvatar(user.avatar)) result.avatar = user.avatar
  if (user.protection && user.passwordHint) result.passwordHint = user.passwordHint
  return result
}
export function readBio() { return session?.prefs[bioKey] ?? '' }
function profileFields(profile: Profile, password: string, previous = '') {
  const { avatar, bio = '' } = profile
  const passwordHint = password ? profile.passwordHint?.trim() : undefined
  if (avatar && !validAvatar(avatar)) throw new Error('Choose a valid avatar image.')
  if (bio.length > maxBio) throw new Error('The introduction is too long.')
  if (passwordHint) {
    if (passwordHint.length > maxHint) throw new Error('The password hint is too long.')
    const normalize = (text: string) => text.normalize('NFKC').trim().toLowerCase()
    if ([password, previous].some(secret => normalize(secret) && normalize(passwordHint).includes(normalize(secret)))) {
      throw new Error('Choose a hint that does not contain your password.')
    }
  }
  return { avatar: avatar || undefined, passwordHint: passwordHint || undefined }
}
function withBio(prefs: Preferences, bio?: string) {
  if (bio !== undefined) {
    if (bio.trim()) prefs[bioKey] = bio.trim()
    else delete prefs[bioKey]
  }
  return prefs
}

function nameFields(input: string, id: string) {
  const name = input.trim()
  const normalized = name.normalize('NFKC').toLowerCase()
  if ((!name && id !== defaultId) || name.length > 48) throw new Error('Enter a user name of up to 48 characters.')
  if (defaultNames.some(label => label.toLowerCase() === normalized)) throw new Error(duplicate)
  return { name, normalized }
}
function accountError(error: unknown): never {
  if (error instanceof DOMException && error.name === 'ConstraintError') throw new Error(duplicate)
  throw error
}
async function protect(id: string, password: string, key: Uint8Array): Promise<Protection> {
  if (!password.trim()) throw new Error('Enter a password.')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iterations = 600000
  const kek = await passwordKey(password, salt, iterations)
  try { return { salt, iterations, wrapped: seal(kek, id, key) } } finally { kek.fill(0) }
}
async function verify(user: UserRecord, password: string) {
  if (!user.protection) return
  if (!password) throw new Error(wrong)
  const { salt, iterations, wrapped } = user.protection
  const kek = await passwordKey(password, salt, iterations)
  try { return unseal(kek, user.id, wrapped) } catch { throw new Error(wrong) } finally { kek.fill(0) }
}
function db() {
  if (!database) throw new Error('Chat storage is unavailable')
  return database
}
export async function openAccounts() {
  database ??= await openDatabase()
  return listUsers()
}
export function listUsers() {
  return transaction<LocalUser[]>(db(), [], 'readonly', (tx, watch, done) => {
    watch<UserRecord[]>(tx.objectStore('users').getAll(), users =>
      done(users.map(summary).sort((a, b) => a.id === defaultId ? -1 : b.id === defaultId ? 1 : a.name.localeCompare(b.name))))
  })
}
function getUser(id: string) {
  return transaction<UserRecord>(db(), [], 'readonly', (tx, watch, done) => {
    watch(tx.objectStore('users').get(id), user => {
      if (!user) throw new Error(stale)
      done(user)
    })
  })
}
function notify(type: 'lock' | 'settings' | 'users', id: string) {
  channel?.postMessage({ type, id })
}
export function lockUser(broadcast = false) {
  if (session && broadcast) notify('lock', session.id)
  session?.lifetime.abort(new Error(stale))
  session?.key?.fill(0)
  session = undefined
  temporarySettings.clear()
}
export function closeAccounts() {
  lockUser()
  database?.close()
  database = undefined
}
export async function unlockUser(id: string, password: string) {
  if (session) throw new Error(stale)
  const record = await getUser(id)
  const key = await verify(record, password)
  const scope = { id, key }
  const current = await getUser(id)
  if (session || current.generation !== record.generation) throw new Error(stale)
  session = { ...scope, lifetime: new AbortController(), db: db(), generation: current.generation, prefs: unpackSettings(scope, current) }
  return summary(current)
}
// Deleting the last account leaves an empty database. Creating a fresh
// default user is explicit, never a side effect of opening the picker.
export async function createDefaultUser() {
  if (session) throw new Error(stale)
  await transaction<void>(db(), [], 'readwrite', (tx, watch) => {
    const users = tx.objectStore('users')
    watch(users.getKey(defaultId), existing => {
      if (existing !== undefined) throw new Error('A default user already exists.')
      users.add(defaultUserRecord())
    })
  })
  notify('users', defaultId)
  return unlockUser(defaultId, '')
}

async function newUser(name: string, password: string, profile: Profile) {
  const id = newChatId()
  const fields = { ...nameFields(name, id), ...profileFields(profile, password) }
  const key = password ? crypto.getRandomValues(new Uint8Array(32)) : undefined
  const protection = key && await protect(id, password, key)
  const record = { id, ...fields, generation: newChatId(), protection }
  return { record, key }
}

export async function createUser(name: string, password: string, profile: Profile = {}) {
  if (session) throw new Error(stale)
  const { record, key } = await newUser(name, password, profile)
  const prefs = withBio({}, profile.bio)
  const scope = { id: record.id, key }
  const user: UserRecord = { ...record, prefs: packSettings(scope, prefs) }
  await transaction<void>(db(), [], 'readwrite', tx => tx.objectStore('users').add(user)).catch(accountError)
  notify('users', user.id)
  session = { ...scope, lifetime: new AbortController(), db: db(), generation: user.generation, prefs }
  return summary(user)
}

function active() {
  if (!session) throw new Error(stale)
  return session
}
export function sessionId() { return session?.id }
function checked<T>(current: Session, stores: readonly Library[], mode: IDBTransactionMode,
  action: (record: UserRecord, ...args: Parameters<TransactionAction<T>>) => void,
  signal?: AbortSignal) {
  const generation = current.generation
  return transaction<T>(current.db, stores, mode, (tx, watch, done) => {
    watch<UserRecord>(tx.objectStore('users').get(current.id), record => {
      if (!record || session !== current || record.generation !== generation) throw new Error(stale)
      action(record, tx, watch, done)
    })
  }, signal, current.lifetime.signal)
}
type Context<T> = {
  store: (name: Library) => ReturnType<typeof library>
  tx: IDBTransaction
  owner: string
  done: (value: T) => void
}
export async function withLibrary<T = void>(stores: readonly Library[], mode: IDBTransactionMode,
  action: (context: Context<T>) => void, signal?: AbortSignal) {
  const current = active()
  return checked<T>(current, stores, mode, (_, tx, watch, done) => {
    action({ tx, done, owner: current.id, store: name => library(tx, watch, current, name) })
  }, signal)
}

async function authorizeEdit(current: Session, password: string) {
  const before = await getUser(current.id)
  if (before.generation !== current.generation) throw new Error(stale)
  const verified = await verify(before, password)
  verified?.fill(0)
  return before
}

export async function deleteUser(confirmation: string, password: string) {
  const current = active()
  const before = await authorizeEdit(current, password)
  const matches = before.name ? confirmation === before.name : before.id === defaultId && defaultNames.includes(confirmation)
  if (!matches) throw new Error('The user name does not match.')
  await checked<void>(current, libraries, 'readwrite', (record, tx, watch) => {
    if (record.generation !== before.generation) throw new Error(stale)
    for (const name of libraries) {
      const store = tx.objectStore(name)
      watch(store.index('owner').openKeyCursor(current.id), cursor => {
        if (!cursor) return
        store.delete(cursor.primaryKey)
        cursor.continue()
      })
    }
    tx.objectStore('users').delete(current.id)
  })
  if (current === session) lockUser()
  notify('users', current.id)
}

// undefined keeps the password, an explicit empty string removes protection.
export async function updateUser(name: string, password: string, replacement?: string, profile: Profile = {}) {
  const current = active()
  const fields = nameFields(name, current.id)
  const before = await authorizeEdit(current, password)
  const visible = profileFields({
    avatar: before.avatar, passwordHint: replacement === undefined ? before.passwordHint : undefined, ...profile,
  }, replacement ?? password, password)
  const key = replacement === undefined ? current.key : replacement ? current.key ?? crypto.getRandomValues(new Uint8Array(32)) : undefined
  const protection = replacement === undefined ? before.protection : key && await protect(current.id, replacement, key)
  const next = { id: current.id, key }
  const rewrite = !!current.key !== !!key
  const files = new Map<string, Cipher>()
  if (rewrite && key && current.id === defaultId) {
    const blobs = new Map<string, Blob>()
    await checked<void>(current, ['references'], 'readonly', (_, tx, watch) => {
      library(tx, watch, current, 'references').each<{ id: string; handle?: Blob }>(item => {
        if (item.handle instanceof Blob) blobs.set(item.id, item.handle)
      })
    })
    for (const [id, file] of blobs) files.set(id, await protectLegacyFile(current.id, key, id, file))
  }
  const generation = newChatId()
  const result = await checked<UserRecord>(current, rewrite ? libraries : [], 'readwrite', (record, tx, watch, done) => {
    if (record.generation !== before.generation) throw new Error(stale)
    // Rewrap the data key on password changes. Enabling or disabling protection
    // rewrites all the user's records and settings in this single transaction.
    if (rewrite) for (const name of libraries) {
      watch(tx.objectStore(name).index('owner').openCursor(current.id), cursor => {
        if (!cursor) return
        cursor.update(encode(next, name, decode(current, name, cursor.value), files))
        cursor.continue()
      })
    }
    const prefs = withBio(unpackSettings(current, record), profile.bio)
    const updated = { ...record, ...fields, ...visible, protection, generation, prefs: packSettings(next, prefs) }
    tx.objectStore('users').put(updated)
    done(updated)
  }).catch(accountError)
  if (session !== current) throw new Error(stale)
  if (!key) current.key?.fill(0)
  Object.assign(current, { key, generation, prefs: unpackSettings(next, result) })
  notify('users', current.id)
  return summary(result)
}

const temporarySettings = new Map<string, string>()
export function readPreference(name: string) {
  if (session) return session.prefs[name] ?? null
  if (database) return null
  return temporarySettings.get(name) ?? null
}
export type PreferenceGuard = { name: string; expected: string }
type PreferenceEdit = { name: string; value: string; expected?: string | null }

export function writePreference(name: string, value: string, expected?: string | null, guard?: PreferenceGuard) {
  return writePreferences([{ name, value, expected }], guard)
}

// A confirmation can race with a revocation or another settings editor. Check
// both the permission and all field revisions in the same write transaction.
export async function writePreferences(edits: PreferenceEdit[], guard?: PreferenceGuard) {
  function check(read: (name: string) => string | null) {
    if (guard && read(guard.name) !== guard.expected) throw new Error('Settings assistance is no longer allowed.')
    for (const { name, expected } of edits) {
      if (expected !== undefined && read(name) !== expected) throw new Error('Settings changed in another tab. Reload before saving.')
    }
  }
  if (!session) {
    if (database) throw new Error(stale)
    check(readPreference)
    for (const { name, value } of edits) temporarySettings.set(name, value)
    return true
  }
  const current = session
  const prefs = await checked<Preferences>(current, [], 'readwrite', (record, tx, _watch, done) => {
    const latest = unpackSettings(current, record)
    check(name => latest[name] ?? null)
    for (const { name, value } of edits) latest[name] = value
    tx.objectStore('users').put({ ...record, prefs: packSettings(current, latest) })
    done(latest)
  })
  if (current === session) {
    if (guard) syncPreferences(current, prefs)
    else current.prefs = prefs
    notify('settings', current.id)
  }
  return false
}

// Explicitly enumerate portable settings. Profile fields and future private
// preferences must never be copied just because they share the same store.
export const configKeys = ['meow-language', 'meow-theme', 'meow-model-id', 'meow-model-port',
  'meow-settings-v1-model', 'meow-settings-v1-asr', 'meow-settings-v1-tools', 'meow-settings-v1-mcp', 'meow-settings-v1-prompts'] as const
export type Configuration = Record<typeof configKeys[number], string | null>
function configuration(prefs: Preferences): Configuration {
  return Object.fromEntries(configKeys.map(key => [key, prefs[key] ?? null])) as Configuration
}
function applySettings(prefs: Preferences, values: Configuration) {
  for (const key of configKeys) {
    const value = values[key]
    if (value === null) delete prefs[key]
    else prefs[key] = value
  }
  return prefs
}

export async function copyUserSettings(name: string, password: string, profile: Profile = {}) {
  const source = active()
  const { record, key } = await newUser(name, password, profile)
  try {
    await checked<void>(source, [], 'readwrite', (original, tx) => {
      const values = configuration(unpackSettings(source, original))
      const prefs = withBio(applySettings({}, values), profile.bio)
      tx.objectStore('users').add({ ...record, prefs: packSettings({ id: record.id, key }, prefs) })
    }).catch(accountError)
    notify('users', record.id)
    return record.name
  } finally { key?.fill(0) }
}

// Bind a preview to its unlocked session and the exact configuration it showed.
// Confirm in one transaction, retaining any unrelated preferences.
export async function configurationSnapshot() {
  const current = active()
  const values = await checked<Configuration>(current, [], 'readonly', (record, _tx, _watch, done) => {
    done(configuration(unpackSettings(current, record)))
  })
  const signal = current.lifetime.signal
  async function replace(next: Configuration) {
    const prefs = await checked<Preferences>(current, [], 'readwrite', (record, tx, _watch, done) => {
      const latest = unpackSettings(current, record)
      if (configKeys.some(key => (latest[key] ?? null) !== values[key])) {
        throw new Error('Settings changed in another tab. Reload before saving.')
      }
      applySettings(latest, next)
      tx.objectStore('users').put({ ...record, prefs: packSettings(current, latest) })
      done(latest)
    })
    signal.throwIfAborted()
    syncPreferences(current, prefs)
    notify('settings', current.id)
  }
  return { values, signal, replace }
}

function syncPreferences(current: Session, next: Preferences) {
  const previous = current.prefs
  current.prefs = next
  if (typeof window === 'undefined') return
  for (const key of new Set([...Object.keys(next), ...Object.keys(previous)])) {
    if (previous[key] !== next[key]) window.dispatchEvent(new StorageEvent('storage', { key }))
  }
}

// Only signal changes across tabs. Never broadcast credentials or decrypted values.
export function observeUsers(onLock: () => void, onListChanged: () => void) {
  let bus: BroadcastChannel | undefined
  try { bus = new BroadcastChannel('meow-local-users') } catch { /* Recheck on focus instead. */ }
  channel = bus
  async function refresh() {
    const current = session
    if (!current) return onListChanged()
    try {
      const record = await getUser(current.id)
      if (current !== session) return
      if (record.generation !== current.generation) return onLock()
      syncPreferences(current, unpackSettings(current, record))
    } catch { if (session === current) onLock() }
  }
  if (bus) bus.onmessage = ({ data }) => {
    if (!session) onListChanged()
    else if (session.id === data.id) {
      if (data.type === 'lock') onLock()
      else void refresh()
    }
  }
  window.addEventListener('focus', refresh)
  window.addEventListener('pageshow', refresh)
  return () => {
    bus?.close()
    channel = undefined
    window.removeEventListener('focus', refresh)
    window.removeEventListener('pageshow', refresh)
  }
}
