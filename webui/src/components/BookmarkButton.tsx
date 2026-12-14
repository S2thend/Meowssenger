import { useState } from 'react'
import { errorMessage } from '../chat/types'
import { useI18n } from '../i18n/useI18n'
import Icon from './Icon'

export default function BookmarkButton({ saved, onChange, disabled = false, labeled }: {
  saved: boolean; onChange: (save: boolean) => Promise<void>; disabled?: boolean; labeled?: boolean
}) {
  const { t, feedback } = useI18n()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const label = saved ? t('Remove bookmark') : t('Save to My works')
  async function toggle() {
    setPending(true)
    setError('')
    try { await onChange(!saved) }
    catch (cause) { setError(errorMessage(cause)) }
    finally { setPending(false) }
  }
  return <>
    <button type="button" className="bookmark-button" disabled={pending || disabled} aria-pressed={saved}
      title={label} aria-label={label} onClick={toggle}><Icon name="bookmark" size={16} />{labeled && label}</button>
    {error && <span role="alert" className="chat-alert">{feedback(error)}</span>}
  </>
}
