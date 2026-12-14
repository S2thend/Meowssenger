import { useState } from 'react'
import { allowSettingsAssistance } from '../chat/settingsAccess'
import { errorMessage } from '../chat/types'
import { useI18n } from '../i18n/useI18n'
import Icon from './Icon'
import Modal from './Modal'
import './SettingsAssistance.css'

export function AssistanceToggle({ enabled }: { enabled: boolean }) {
  const { t, feedback } = useI18n()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function change(value: boolean) {
    setError('')
    setPending(true)
    try { await allowSettingsAssistance(value) }
    catch (cause) { setError(errorMessage(cause)) }
    finally { setPending(false) }
  }
  return <div className="assistance-toggle">
    <label>
      {t('Allow AI to help with settings')}
      <input type="checkbox" role="switch" checked={enabled} disabled={pending} onChange={e => void change(e.target.checked)} />
    </label>
    <p>{t('In saved text chats, cats can check feature switches and offer a form. Only you can confirm changes. Keep keys out of chat.')}</p>
    {error && <p role="alert">{feedback(error)}</p>}
  </div>
}

export function AssistanceGuide({ enabled, onClose, onExample, onSettings }: {
  enabled: boolean; onClose: () => void; onExample?: (prompt: string) => void; onSettings: () => void
}) {
  const { t } = useI18n()
  return <Modal className="assist-guide" title={t('AI settings help')} onClose={onClose}>
    <div className="sheet-body">
      <AssistanceToggle enabled={enabled} />
      {enabled && <div className="assist-examples">
        <p>{onExample ? t('Try a question. You can edit it before sending.') : t('Ask for a change in your own message. Your draft is still here.')}</p>
        {onExample && [t('Help me set up voice calls.'), t('Make Momo my default cat.'), t('Switch to dark mode.')].map(text =>
          <button key={text} onClick={() => onExample(text)}>{text}<Icon name="right" size={15} /></button>)}
      </div>}
      <p className="action-note">{t('Requires a model that supports tools. You can always change settings yourself.')}</p>
      <button className="config-button" onClick={onSettings}>{t('Open settings')}</button>
    </div>
  </Modal>
}
