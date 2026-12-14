import { useRef, useState } from 'react'
import type { Setting } from '../chat/settings'
import { groupInstructions, maxPromptName, presetPrompts, promptOptions, type PromptSettings, type SystemPrompt } from '../chat/systemPrompts'
import { errorMessage, newChatId } from '../chat/types'
import { useI18n } from '../i18n/useI18n'
import Icon from './Icon'
import CatFace from './CatFace'

type Draft = SystemPrompt & { revision: string | null }

export default function SystemPromptForm({ setting, onClose }: { setting: Setting<'prompts'>; onClose?: () => void }) {
  const { locale, t, feedback } = useI18n()
  const { value, revision } = setting.record!
  const options = promptOptions(value, locale)
  const active = options.find(option => option.id === value.activeId)!
  const [draft, setDraft] = useState<Draft>()
  const [shared, setShared] = useState<{ text: string; revision: string | null }>()
  const [sharedMessage, setSharedMessage] = useState('')
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const editor = useRef<HTMLDetailsElement>(null)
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

  async function save(next: PromptSettings, expected = revision, savingShared = false) {
    setPending(true)
    setMessage('')
    setError('')
    setSharedMessage('')
    try {
      const saved = await setting.save(next, expected)
      if (savingShared) {
        setShared(undefined)
        setSharedMessage(saved.temporary ? 'Saved for this tab only. Browser storage is unavailable.'
          : saved.value.additionalInstructions ? 'Shared instructions saved.' : 'Shared instructions cleared.')
        return
      }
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
    void save({ ...value, activeId: id, entries }, draft.revision)
  }

  return <section className="settings-card prompt-settings">
    <header>
      <h2>{t('Default cat')}</h2>
      <button type="button" className="config-button" disabled={!!draft || !!shared || pending} onClick={() => {
        edit({ id: '', name: '', text: '' })
        if (editor.current) editor.current.open = true
        nameField.current?.focus()
      }}><Icon name="new" size={15} />{t('New cat')}</button>
      {onClose && <button type="button" className="icon-button" aria-label={t('Close')} onClick={onClose}><Icon name="close" /></button>}
    </header>
    <p>{t('Choose a default for new chats. Existing branches keep their own cat. Editing a prompt changes future replies from that cat.')}</p>
    <div className="prompt-options" role="group" aria-label={t('Switch system prompt')}>
      {options.map(option => <button type="button" key={option.id} aria-pressed={option.id === value.activeId}
        title={option.name} disabled={!!draft || !!shared || pending} onClick={() => {
          if (option.id !== value.activeId) void save({ ...value, activeId: option.id })
        }}>
        <CatFace id={option.id} size={29} />
        <strong>{option.name}</strong><small>{option.trait}</small>
      </button>)}
    </div>
    <details className="config-disclosure cat-editor" ref={editor} open={!!onClose}>
      <summary>{adding ? t('New cat') : t('Edit {name}', { name: active.name })}<span>{t('System prompt')}</span></summary>
      <form className="config-fields cat-form" onSubmit={event => { event.preventDefault(); submit() }}>
        <label>{t('Display name')}
          <input ref={nameField} required maxLength={maxPromptName} autoComplete="off" disabled={pending || !!shared}
            value={current.name} onChange={event => edit({ ...current, name: event.target.value })} />
        </label>
        <label>{t('System prompt')}
          <textarea rows={6} required disabled={pending || !!shared} placeholder={t('Describe how the assistant should respond.')}
            value={current.text} onChange={event => edit({ ...current, text: event.target.value })} />
        </label>
        <p>{t('Single-cat mode uses the full system prompt. In groups the current cat’s profile accompanies the latest question. The app chooses the speaker.')}</p>
        <div className="config-actions">
          <button className="primary" type="submit" disabled={!draft || pending}>{adding ? t('Save as default') : t('Save')}</button>
          {draft && <button type="button" className="config-button" disabled={pending} onClick={() => edit()}>{t('Cancel')}</button>}
          {preset && changed && <button type="button" className="config-button" disabled={pending || !!shared} onClick={() => edit(preset)}>{t('Restore preset')}</button>}
          {!draft && !preset && <button type="button" className="config-button prompt-delete" disabled={pending || !!shared}
            onClick={() => removal.current?.showModal()}>{t('Delete prompt')}</button>}
        </div>
      </form>
    </details>
    {message && <p role="status">{feedback(message)}</p>}
    {!shared && error && <p role="alert">{feedback(error)}</p>}
    <div className="shared-prompts">
      <details className="config-disclosure">
        <summary><Icon name="lock" size={14} />{t('Group rules')}<span>{t('Read only')}</span></summary>
        <p>{t('Group rules are fixed. You can add shared preferences below or edit each cat separately.')}</p>
        <blockquote>{groupInstructions(locale)}</blockquote>
      </details>
      <details className="config-disclosure" open={!!value.additionalInstructions || !!sharedMessage}>
        <summary>{t('Additional instructions')}<span>{t('Personalize all cats')}</span></summary>
        <form className="config-fields" onSubmit={event => {
          event.preventDefault()
          if (shared) void save({ ...value, additionalInstructions: shared.text }, shared.revision, true)
        }}>
          <p>{t('Optional preferences for all cats in this account, including voice calls. Leave blank to remove. Sent to your chat provider.')}</p>
          <textarea rows={3} aria-label={t('Additional instructions')} placeholder={t('For example, reply in Chinese and lead with the conclusion.')}
            disabled={pending || !!draft} value={shared?.text ?? value.additionalInstructions ?? ''}
            onChange={event => {
              setShared({ text: event.target.value, revision: shared ? shared.revision : revision })
              setSharedMessage('')
              setError('')
            }} />
          <div className="config-actions">
            <button className="primary" type="submit" disabled={!shared || pending}>{t('Save instructions')}</button>
            {shared && <button className="config-button" type="button" disabled={pending} onClick={() => { setShared(undefined); setError('') }}>{t('Cancel')}</button>}
            {sharedMessage && <p role="status">{feedback(sharedMessage)}</p>}
          </div>
          {shared && error && <p role="alert">{feedback(error)}</p>}
        </form>
      </details>
    </div>
    <dialog key={setting.revision} ref={removal} className="leave-dialog" aria-label={t('Delete prompt')}>
      <p>{t('Delete “{name}” and switch to “{fallback}”? Previous replies will stay in your chats.', { name: active.name, fallback: options[0].name })}</p>
      <div className="leave-actions">
        <button type="button" autoFocus onClick={() => removal.current?.close()}>{t('Cancel')}</button>
        <button type="button" className="delete-confirm" onClick={() => {
          removal.current?.close()
          void save({ ...value, activeId: options[0].id, entries: value.entries.filter(item => item.id !== active.id) })
        }}>{t('Delete prompt')}</button>
      </div>
    </dialog>
  </section>
}
