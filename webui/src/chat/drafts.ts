import type { AttachmentPart } from './types.ts'

export type Draft = { text: string; files: AttachmentPart[]; reading: boolean }
const blank: Draft = { text: '', files: [], reading: false }

// One instance per mounted account. Neither unsubmitted text nor local file
// bytes belong in localStorage, backups, account transfers or chat search.
export function createDrafts() {
  const values = new Map<string, Draft>()
  const listeners = new Set<() => void>()
  function get(id: string) { return values.get(id) ?? blank }
  function clear(id: string) {
    if (values.delete(id)) listeners.forEach(fn => fn())
  }
  function change(id: string, patch: Partial<Draft>) {
    const next = { ...get(id), ...patch }
    if (!next.text && !next.files.length && !next.reading) return clear(id)
    values.set(id, next)
    listeners.forEach(fn => fn())
  }
  function subscribe(fn: () => void) {
    listeners.add(fn)
    return () => { listeners.delete(fn) }
  }
  return { get, change, clear, subscribe, has: (id: string) => values.has(id), hasAny: () => values.size > 0 }
}
