import { IDBFactory } from 'fake-indexeddb'
import { closeAccounts, openAccounts, unlockUser } from '../src/chat/localUsers.ts'

export async function localFixture(t, { prepare, legacy = new Map() } = {}) {
  const factory = new IDBFactory()
  const local = { getItem: key => legacy.get(key) ?? null, removeItem: key => legacy.delete(key) }
  for (const [name, value] of Object.entries({ indexedDB: factory, localStorage: local, location: { protocol: 'https:' } })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { configurable: true, value })
    t.after(() => { if (original) Object.defineProperty(globalThis, name, original); else delete globalThis[name] })
  }
  t.after(closeAccounts)
  await prepare?.(factory)
  await openAccounts()
  await unlockUser('default', '')
  return factory
}
