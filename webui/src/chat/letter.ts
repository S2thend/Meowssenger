import { readPreference, writePreference } from './localUsers.ts'

export const letterCats = ['huajuan', 'momo', 'tiaotiao'] as const
export type LetterCat = typeof letterCats[number]
export type LetterEdit = { sunday: boolean; short: boolean }
export type SavedLetters = Partial<Record<LetterCat, LetterEdit>>
const key = 'meow-example-bookstore-v1'

export function savedLetters() {
  const raw = readPreference(key)
  const items: SavedLetters = {}
  if (raw) {
    try {
      const parsed = JSON.parse(raw)
      for (const id of letterCats) {
        const item = parsed[id]
        if (typeof item?.sunday === 'boolean' && typeof item.short === 'boolean') {
          items[id] = { sunday: item.sunday, short: item.short }
        }
      }
    } catch { /* Damaged example data must not prevent opening the library. */ }
  }
  return { raw, items }
}

export async function saveLetters(items: SavedLetters, previous: string | null) {
  const raw = JSON.stringify(items)
  await writePreference(key, raw, previous)
  return { raw, items }
}
