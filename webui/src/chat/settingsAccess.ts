import { readPreference, writePreference, type PreferenceGuard } from './localUsers.ts'
import { newChatId } from './types.ts'

// A fresh grant per opt-in. This key is intentionally absent from configKeys,
// so copying or importing settings cannot enable the feature for someone else.
export const assistanceKey = 'meow-settings-assistance-v1'

export function observeSettingsGrant(onChange: () => void) {
  const refresh = (event: StorageEvent) => { if (!event.key || event.key === assistanceKey) onChange() }
  window.addEventListener('storage', refresh)
  return () => window.removeEventListener('storage', refresh)
}

export function settingsGrant() {
  const value = readPreference(assistanceKey)
  return value && /^[a-f0-9]{32}$/.test(value) ? value : null
}

export async function allowSettingsAssistance(enabled: boolean) {
  const previous = readPreference(assistanceKey)
  if (Boolean(settingsGrant()) === enabled) return
  await writePreference(assistanceKey, enabled ? newChatId() : 'off', previous)
  if (typeof window !== 'undefined') window.dispatchEvent(new StorageEvent('storage', { key: assistanceKey }))
}

export function checkSettingsGrant(grant: string): PreferenceGuard {
  if (!grant || grant !== settingsGrant()) throw new Error('Settings assistance is no longer allowed.')
  return { name: assistanceKey, expected: grant }
}
