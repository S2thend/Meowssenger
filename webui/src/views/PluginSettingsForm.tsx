import { useState } from 'react'
import type { Setting } from '../chat/settings'
import { errorMessage } from '../chat/types'
import { useI18n } from '../i18n/useI18n'
import type { PluginConfig, ToolPlugin } from '../plugins/types'

export default function PluginSettingsForm({ plugin, setting }: { plugin: ToolPlugin; setting: Setting<'tools'> }) {
  const { t, feedback } = useI18n()
  const [draft, setDraft] = useState<{ baseline: PluginConfig; value: PluginConfig } | null>(null)
  const [message, setMessage] = useState('')
  const record = setting.record!
  const savedConfig = record.value[plugin.id]
  const value = draft?.value ?? savedConfig
  function edit(field: string, next: string | boolean) {
    setDraft({ baseline: draft?.baseline ?? savedConfig, value: { ...value, [field]: next } })
    setMessage('')
  }
  return <section className="settings-card">
    <h2>{t(plugin.title)}</h2>
    <form className="config-fields" onSubmit={event => {
      event.preventDefault()
      if (!draft) return
      try {
        if (JSON.stringify(draft.baseline) !== JSON.stringify(savedConfig)) {
          throw new Error('Settings changed in another tab. Reload before saving.')
        }
        const saved = setting.save({ ...record.value, [plugin.id]: value }, record.revision)
        setDraft(null)
        setMessage(saved.temporary ? 'Saved for this tab only. Browser storage is unavailable.' : 'Settings saved.')
      } catch (cause) { setMessage(errorMessage(cause)) }
    }}>
      <p>{t(plugin.description)}</p>
      <label className="voice-option"><input type="checkbox" checked={value.enabled}
        onChange={event => edit('enabled', event.target.checked)} />{t(plugin.enableLabel)}</label>
      {plugin.fields.map(field => <label key={field.name}>{t(field.label)}
        <input type={field.type} spellCheck={false} autoComplete={field.type === 'password' ? 'new-password' : 'off'}
          value={String(value[field.name] ?? '')} onChange={event => edit(field.name, event.target.value)} />
      </label>)}
      <div className="config-actions"><button className="primary" type="submit" disabled={!draft}>{t('Save')}</button></div>
      {message && <p role="status">{feedback(message)}</p>}
    </form>
  </section>
}
