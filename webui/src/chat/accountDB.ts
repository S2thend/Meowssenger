import { gcm } from '@noble/ciphers/aes.js'
import hashJs from 'hash.js'
import { newChatId, type Message, type Project } from './types.ts'

export type Cipher = { nonce: Uint8Array; ciphertext: Uint8Array }
type Box<T> = { plain: T } | Cipher
export type Preferences = Record<string, string>
export type Protection = { salt: Uint8Array<ArrayBuffer>; iterations: number; wrapped: Cipher }
export type UserRecord = {
  id: string; name: string; normalized: string; generation: string
  avatar?: string; passwordHint?: string
  protection?: Protection; prefs: Box<Preferences>
}
export type Scope = { id: string; key?: Uint8Array }
export const libraries = ['chats', 'folders', 'references'] as const
export type Library = typeof libraries[number]
type Entry = { id: string; handle?: Blob; name?: string; type?: string; lastModified?: number; pdfIds?: string[]; attachmentId?: string; projectId?: string }
type Row = Pick<Entry, 'pdfIds' | 'attachmentId' | 'projectId'> & { file?: Cipher; owner: string; key: string; data: Box<Entry> }
export const defaultId = 'default'
const encoder = new TextEncoder()
const decoder = new TextDecoder()

export async function passwordKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  if (!crypto.subtle) throw new Error('Password protection requires HTTPS or localhost.')
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations, salt }, base, 256))
}

// Use synchronous authenticated encryption inside IndexedDB request callbacks.
// Awaiting Web Crypto there would let the browser auto-commit a partial update.
export function seal(key: Uint8Array, label: string, data: Uint8Array): Cipher {
  const nonce = crypto.getRandomValues(new Uint8Array(12))
  return { nonce, ciphertext: gcm(key, nonce, encoder.encode(label)).encrypt(data) }
}
export function unseal(key: Uint8Array, label: string, data: Cipher) {
  return gcm(key, data.nonce, encoder.encode(label)).decrypt(data.ciphertext)
}
function pack<T>(scope: Scope, store: string, id: string, value: T): Box<T> {
  if (!scope.key) return { plain: value }
  return seal(scope.key, JSON.stringify([scope.id, store, id]), encoder.encode(JSON.stringify(value)))
}
function unpack<T>(scope: Scope, store: string, id: string, data: Box<T>): T {
  if ('plain' in data && !scope.key) return data.plain
  if ('plain' in data || !scope.key) throw new Error('Invalid record protection.')
  return JSON.parse(decoder.decode(unseal(scope.key, JSON.stringify([scope.id, store, id]), data)))
}
export const packSettings = (scope: Scope, prefs: Preferences) => pack(scope, 'settings', scope.id, prefs)
export const unpackSettings = (scope: Scope, record: UserRecord) => unpack(scope, 'settings', record.id, record.prefs)

function rowKey(store: Library, id: string) {
  // File keys can contain an endpoint and a provider account fingerprint.
  return store === 'references' ? hashJs.sha256().update(id).digest('hex') : id
}
// Old v2 file-picker records contained File objects. Read those immutable
// blobs before opening the conversion transaction. JSON alone loses the bytes.
export async function protectLegacyFile(owner: string, key: Uint8Array, id: string, blob: Blob) {
  return seal(key, JSON.stringify([owner, 'file', id]), new Uint8Array(await blob.arrayBuffer()))
}
export function encode(scope: Scope, store: Library, item: Entry, files?: Map<string, Cipher>): Row {
  const key = rowKey(store, item.id)
  let file: Cipher | undefined
  if (scope.key && item.handle instanceof Blob) {
    file = files?.get(item.id)
    if (!file) throw new Error('Missing file data.')
    item = { ...item, handle: undefined }
  }
  return {
    owner: scope.id, key, file, projectId: item.projectId, attachmentId: item.attachmentId,
    pdfIds: item.pdfIds?.map(id => scope.id + '/' + id),
    data: pack(scope, store, key, item),
  }
}
export function decode<T>(scope: Scope, store: Library, row: Row): T {
  if (row.owner !== scope.id) throw new Error('Invalid record owner.')
  const item = unpack(scope, store, row.key, row.data)
  if (row.file && scope.key) {
    const bytes = unseal(scope.key, JSON.stringify([scope.id, 'file', item.id]), row.file)
    item.handle = new File([new Uint8Array(bytes)], item.name ?? '', { type: item.type, lastModified: item.lastModified })
  }
  return item as T
}

export function pdfAttachmentIds(nodes: (Message | { content: string })[]) {
  const ids = new Set<string>()
  for (const node of nodes) {
    if (!('parts' in node)) continue
    for (const part of node.parts) {
      if (part.type === 'attachment' && !part.payload.omitted && part.payload.mime === 'application/pdf') ids.add(part.payload.id)
    }
  }
  return [...ids]
}

function migrateEntry(store: Library, item: Entry & { tree?: { nodes: Message[] }; files?: Project['files']; fileId?: string }) {
  if (store === 'chats' && !item.pdfIds) item.pdfIds = pdfAttachmentIds(item.tree?.nodes ?? [])
  if (store === 'folders' && !item.pdfIds) item.pdfIds = item.files?.filter(f => f.payload.mime === 'application/pdf').map(f => f.payload.id)
  if (store === 'references' && !item.attachmentId && item.fileId) {
    // v3 used [endpoint, account hash, attachment ID] as the primary key.
    try {
      const parts = JSON.parse(item.id)
      if (Array.isArray(parts) && parts.length === 3 && typeof parts[2] === 'string') item.attachmentId = parts[2]
    } catch { /* Older file-picker entries had standalone IDs. */ }
  }
  return encode({ id: defaultId }, store, item)
}

const legacyKeys = ['meow-theme', 'meow-language', 'meow-model-id', 'meow-model-port',
  ...['model', 'tools', 'asr', 'mcp'].map(name => 'meow-settings-v1-' + name)]

export function defaultUserRecord(prefs: Preferences = {}): UserRecord {
  return { id: defaultId, name: '', normalized: '', generation: newChatId(), prefs: { plain: prefs } }
}

function upgrade(db: IDBDatabase, tx: IDBTransaction) {
  const users = db.createObjectStore('users', { keyPath: 'id' })
  users.createIndex('normalized', 'normalized', { unique: true })
  const prefs: Preferences = {}
  for (const key of legacyKeys) {
    try {
      const saved = localStorage.getItem(key)
      if (saved != null) prefs[key] = saved
    } catch { /* Some browser contexts have IndexedDB but no localStorage. */ }
  }
  users.add(defaultUserRecord(prefs))
  const previous = { chats: 'chatHistory', folders: 'projects', references: 'files' }
  for (const name of libraries) {
    const store = db.createObjectStore(name, { keyPath: ['owner', 'key'] })
    store.createIndex('owner', 'owner')
    if (name === 'chats') store.createIndex('projectId', ['owner', 'projectId'])
    if (name === 'references') store.createIndex('attachmentId', ['owner', 'attachmentId'])
    else store.createIndex('pdfIds', 'pdfIds', { multiEntry: true })
    const old = previous[name]
    if (!db.objectStoreNames.contains(old)) continue
    const rows = tx.objectStore(old).openCursor()
    rows.onsuccess = () => {
      const cursor = rows.result
      if (!cursor) return db.deleteObjectStore(old)
      store.add(migrateEntry(name, cursor.value))
      cursor.continue()
    }
  }
  return prefs
}

export function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('MeowssengerDB', 6)
    let migrated: Preferences = {}
    let blocked = false
    request.onupgradeneeded = () => {
      if (blocked) return request.transaction!.abort()
      migrated = upgrade(request.result, request.transaction!)
    }
    request.onblocked = () => {
      blocked = true
      reject(new Error('Close other Meowssenger tabs and try again.'))
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => db.close()
      // Only retire the old storage after the upgrade has committed.
      for (const [key, value] of Object.entries(migrated)) {
        try {
          if (localStorage.getItem(key) === value) localStorage.removeItem(key)
        } catch { /* Storage may be disabled. */ }
      }
      resolve(db)
    }
  })
}

// Keep transaction errors (including decryption failures) observable to callers.
type Watch = <T>(request: IDBRequest<T>, action: (value: T) => void) => void
export type TransactionAction<T> = (tx: IDBTransaction, watch: Watch, done: (value: T) => void) => void
export function transaction<T>(db: IDBDatabase, stores: readonly Library[], mode: IDBTransactionMode,
  start: TransactionAction<T>, ...signals: (AbortSignal | undefined)[]) {
  return new Promise<T>((resolve, reject) => {
    for (const signal of signals) signal?.throwIfAborted()
    const tx = db.transaction(['users', ...stores], mode)
    let value: T
    let failure: unknown
    function abort() { try { tx.abort() } catch { /* Already finished. */ } }
    for (const signal of signals) signal?.addEventListener('abort', abort, { once: true })
    tx.onabort = () => {
      for (const signal of signals) signal?.removeEventListener('abort', abort)
      reject(failure ?? signals.find(signal => signal?.aborted)?.reason ?? tx.error ?? new Error('The chat or project changed. Reopen it and try again.'))
    }
    tx.oncomplete = () => {
      for (const signal of signals) signal?.removeEventListener('abort', abort)
      resolve(value)
    }
    function guard(fn: () => void) {
      try { fn() } catch (cause) { failure = cause; abort() }
    }
    const watch: Watch = (request, action) => { request.onsuccess = () => guard(() => action(request.result)) }
    guard(() => start(tx, watch, result => { value = result }))
  })
}

export function library(tx: IDBTransaction, watch: Watch, scope: Scope, name: Library) {
  const store = tx.objectStore(name)
  const key = (id: string) => [scope.id, rowKey(name, id)]
  return {
    get<T>(id: string, callback: (item: T | undefined) => void) {
      watch(store.get(key(id)), row => callback(row && decode<T>(scope, name, row)))
    },
    require(id: string) { watch(store.getKey(key(id)), found => { if (!found) tx.abort() }) },
    put<T extends Entry>(item: T) { store.put(encode(scope, name, item)) },
    add<T extends Entry>(item: T) { store.add(encode(scope, name, item)) },
    remove(id: string) { store.delete(key(id)) },
    each<T>(callback: (item: T) => void, projectId?: string) {
      const rows = projectId ? store.index('projectId').openCursor([scope.id, projectId]) : store.index('owner').openCursor(scope.id)
      watch(rows, cursor => {
        if (!cursor) return
        callback(decode<T>(scope, name, cursor.value))
        cursor.continue()
      })
    },
  }
}
