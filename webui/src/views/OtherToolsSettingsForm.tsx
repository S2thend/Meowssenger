import { useState } from 'react'
import type { Setting } from '../chat/settings'
import { errorMessage } from '../chat/types'
import { useI18n } from '../i18n/useI18n'

export default function OtherToolsSettingsForm({ setting }: { setting: Setting<'tools'> }) {
  const { t, feedback } = useI18n()
  const [draft, setDraft] = useState<typeof setting.record>(null)
  const [message, setMessage] = useState('')
  const { value, revision } = draft ?? setting.record!
  const { amap } = value
  function edit(change: Partial<typeof amap>) {
    setDraft({ revision, value: { ...value, amap: { ...amap, ...change } } })
    setMessage('')
  }
  return <form className="config-fields" onSubmit={event => {
    event.preventDefault()
    try {
      const saved = setting.save(value, revision)
      setDraft(null)
      setMessage(saved.temporary ? 'Saved for this tab only. Browser storage is unavailable.' : 'Settings saved.')
    } catch (cause) { setMessage(errorMessage(cause)) }
  }}>
    <p>{t('Compare travel times and look up public transit transfers in chat.')}</p>
    <label className="voice-option"><input type="checkbox" checked={amap.enabled}
      onChange={event => edit({ enabled: event.target.checked })} />{t('Enable route planning')}</label>
    <label>{t('Amap Web Service API key')}
      <input type="password" spellCheck={false} autoComplete="new-password" value={amap.apiKey}
        onChange={event => edit({ apiKey: event.target.value })} />
    </label>
    <div className="config-actions"><button className="primary" type="submit" disabled={!draft}>{t('Save')}</button></div>
    {message && <p role="status">{feedback(message)}</p>}
  </form>
}
