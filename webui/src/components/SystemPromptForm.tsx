import { useRef, useState } from 'react'
import type { Setting } from '../chat/settings'
import { maxPromptName, presetPrompts, promptOptions, type PromptSettings, type SystemPrompt } from '../chat/systemPrompts'
import { errorMessage, newChatId } from '../chat/types'
import { useI18n } from '../i18n/useI18n'
import Icon from './Icon'

type Draft = SystemPrompt & { revision: string | null }

export default function SystemPromptForm({ setting, onClose }: { setting: Setting<'prompts'>; onClose?: () => void }) {
  const { locale, t, feedback } = useI18n()
  const { value, revision } = setting.record!
  const options = promptOptions(value, locale)
  const active = options.find(option => option.id === value.activeId)!
  const [draft, setDraft] = useState<Draft>()
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const nameField = useRef<HTMLInputElement>(null)
  const removal = useRef<HTMLDialogElement>(null)
  const current = draft ?? active
  const preset = presetPrompts(locale).find(item => item.id === current.id)
  const adding = !current.id
  const changed = preset && (current.name !== preset.name || current.text !== preset.text)

  function edit(next?: SystemPrompt) {
    setMessage('')
    setError('')
    setDraft(next && { ...next, revision: draft ? draft.revision : revision })
  }

  async function save(next: PromptSettings, expected = revision) {
    setPending(true)
    setMessage('')
    setError('')
    try {
      const saved = await setting.save(next, expected)
      setDraft(undefined)
      setMessage(saved.temporary ? 'Saved for this tab only. Browser storage is unavailable.' : 'Settings saved.')
    } catch (cause) { setError(errorMessage(cause)) }
    finally { setPending(false) }
  }

  function submit() {
    if (!draft) return
    const id = draft.id || newChatId()
    const entry = { id, name: draft.name, text: draft.text }
    const entries = value.entries.slice()
    const index = entries.findIndex(item => item.id === id)
    if (preset && !changed) {
      if (index >= 0) entries.splice(index, 1)
    } else if (index < 0) entries.push(entry)
    else entries[index] = entry
    void save({ activeId: id, entries }, draft.revision)
  }

  return <section className="settings-card prompt-settings">
    <header>
      <h2>{t('System prompts')}</h2>
      <button type="button" className="config-button" disabled={!!draft || pending} onClick={() => {
        edit({ id: '', name: '', text: '' })
        nameField.current?.focus()
      }}><Icon name="new" size={15} />{t('Add prompt')}</button>
      {onClose && <button type="button" className="icon-button" aria-label={t('Close')} onClick={onClose}><Icon name="close" /></button>}
    </header>
    <p>{t('Select a prompt to use it from the next reply in all chats and voice calls for this user.')}</p>
    <div className="prompt-options" role="group" aria-label={t('Switch system prompt')}>
      {options.map(option => <button type="button" key={option.id} aria-pressed={option.id === value.activeId}
        title={option.name} disabled={!!draft || pending} onClick={() => {
          if (option.id !== value.activeId) void save({ ...value, activeId: option.id })
        }}>
        <Icon name="cat" size={21} />
        <strong>{option.name}</strong><small>{option.trait}</small>
      </button>)}
    </div>
    <form className="config-fields" onSubmit={event => { event.preventDefault(); submit() }}>
      <label>{t('Display name')}
        <input ref={nameField} required maxLength={maxPromptName} autoComplete="off" disabled={pending}
          value={current.name} onChange={event => edit({ ...current, name: event.target.value })} />
      </label>
      <label>{t('System prompt')}
        <textarea rows={6} required disabled={pending} placeholder={t('Describe how the assistant should respond.')}
          value={current.text} onChange={event => edit({ ...current, text: event.target.value })} />
      </label>
      <p>{t('The model receives the prompt text. The display name only labels replies.')}</p>
      <div className="config-actions">
        <button className="primary" type="submit" disabled={!draft || pending}>{adding ? t('Save and use') : t('Save')}</button>
        {draft && <button type="button" className="config-button" disabled={pending} onClick={() => edit()}>{t('Cancel')}</button>}
        {preset && changed && <button type="button" className="config-button" disabled={pending} onClick={() => edit(preset)}>{t('Restore preset')}</button>}
        {!draft && !preset && <button type="button" className="config-button prompt-delete" disabled={pending}
          onClick={() => removal.current?.showModal()}>{t('Delete prompt')}</button>}
        {message && <p role="status">{feedback(message)}</p>}
      </div>
      {error && <p role="alert">{feedback(error)}</p>}
    </form>
    <dialog key={setting.revision} ref={removal} className="leave-dialog" aria-label={t('Delete prompt')}>
      <p>{t('Delete “{name}” and switch to “{fallback}”? Previous replies will stay in your chats.', { name: active.name, fallback: options[0].name })}</p>
      <div className="leave-actions">
        <button type="button" autoFocus onClick={() => removal.current?.close()}>{t('Cancel')}</button>
        <button type="button" className="delete-confirm" onClick={() => {
          removal.current?.close()
          void save({ activeId: options[0].id, entries: value.entries.filter(item => item.id !== active.id) })
        }}>{t('Delete prompt')}</button>
      </div>
    </dialog>
  </section>
}
