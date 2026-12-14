import { useI18n } from '../i18n/useI18n'
import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction, type RefObject } from 'react'
import { isDeepSeekFlash, readAttachment } from '../chat/attachments'
import { errorMessage, type AttachmentPart } from '../chat/types'

import AttachmentThumbnail from './AttachmentThumbnail'
import Icon from './Icon'
import HoldToTalk from './HoldToTalk'
import type { AsrSettings } from '../chat/settings'
import type { useChat } from '../chat/useChat'
import type { Draft } from '../chat/drafts'
import CatFace from './CatFace'
import { promptOptions } from '../chat/systemPrompts'
import SystemPromptForm from './SystemPromptForm'
import SpeakerPicker from './SpeakerPicker'

interface Props {
  suggestion?: string
  chat: ReturnType<typeof useChat>
  modelId: string
  configured: boolean
  onModel: () => void
  settings?: AsrSettings
  voiceRevision: string
  callButton: ReactNode
  textarea: RefObject<HTMLTextAreaElement | null>
  draft: Draft
  onChange: Dispatch<SetStateAction<string>>
  onSend: (accepted: () => void) => void
}

export default function ChatComposer({ chat, modelId, configured, onModel, settings, voiceRevision, callButton, suggestion, draft, onChange, onSend, textarea }: Props) {
  const { id, busy, loading, temporary, prompts, drafts, persona, uploadProgress: progress } = chat
  const { text: value, files, reading } = draft
  const assistantName = persona.name
  const shortName = Array.from(assistantName).slice(0, 12).join('')
  const { t, feedback, locale } = useI18n()
  const promptDialog = useRef<HTMLDialogElement>(null)
  const [managingPrompts, setManagingPrompts] = useState(false)
  const [mention, setMention] = useState<'button' | 'typed'>()
  const input = useRef<HTMLInputElement>(null)
  const [errors, setErrors] = useState<{ name: string; message: string }[]>([])

  const [voice, setVoice] = useState(false)
  const voiceMode = voice && settings?.endpoint && !busy && !loading
  function resumeTyping() {
    setVoice(false)
    requestAnimationFrame(() => textarea.current?.focus())
  }

  const canSend = !voiceMode && !loading && !reading && (!configured || Boolean(value.trim()) || files.length > 0)

  useEffect(() => {
    if (managingPrompts) promptDialog.current?.showModal()
  }, [managingPrompts])

  async function attach(selected: File[]) {
    if (!selected.length) return
    drafts.change(id, { reading: true })
    setErrors([])
    try {
      const added: AttachmentPart[] = []
      const failed: typeof errors = []
      for (const file of selected) {
        try { added.push(await readAttachment(file)) }
        catch (cause) { failed.push({ name: file.name, message: errorMessage(cause) }) }
      }
      const latest = drafts.get(id)
      if (latest.reading) drafts.change(id, { files: [...latest.files, ...added] })
      setErrors(failed)
    } finally { drafts.change(id, { reading: false }) }
  }

  return (<>
    {mention && prompts.record && <SpeakerPicker chat={chat} onClose={() => { setMention(undefined); resumeTyping() }}
      onChoose={(catId, group) => {
        chat.pickCat(catId, chat.pending?.fresh, group)
        if (mention === 'typed' && drafts.get(id).text === '@') onChange('')
        setMention(undefined)
        resumeTyping()
      }} />}
    <dialog className="prompt-dialog" ref={promptDialog} aria-label={t('System prompts')} onClose={event => {
      if (event.target === event.currentTarget) setManagingPrompts(false)
    }}>
      {managingPrompts && prompts.record && <SystemPromptForm setting={prompts} onClose={() => promptDialog.current?.close()} />}
    </dialog>
    {prompts.error && <p role="status" className="chat-alert">{feedback(prompts.error)}</p>}
    <form className="composer" onSubmit={event => {
      event.preventDefault()
      if (busy) chat.stop()
      else if (canSend && !configured) onModel()
      else if (canSend) onSend(() => setErrors([]))
    }}>
      {errors.map(({ name, message }, index) => <p key={index} role="alert" className="chat-alert">{name} · {feedback(message)}</p>)}
      {isDeepSeekFlash(modelId) && files.some(file => file.payload.mime === 'application/pdf') &&
        <p className="run-notice">{t('DeepSeek parses PDFs when you send and charges per page.')} {temporary ? t('Files expire after 24 hours.') : t('Uploaded files stay in your DeepSeek account until deleted.')}</p>}
      {progress && <div className="attachment-transfer">
        <span role="status">{t(progress.phase === 'parsing' ? 'Parsing {name}…' : 'Uploading {name}…', { name: progress.filename })}</span>
        {progress.phase === 'uploading' && <>
          <span aria-hidden="true">{progress.percent !== undefined && progress.percent + '%'}</span>
          <progress max={100} value={progress.percent} aria-label={t('Uploading {name}…', { name: progress.filename })} />
        </>}
      </div>}
      {reading && <p role="status">{t('Reading attachments…')}</p>}
      {files.length > 0 && <div className="attachments">{files.map(({ payload: file }) => (
        <span key={file.id} className="file-chip">
          <AttachmentThumbnail file={file} /><span>{file.name}</span>
          <button type="button" aria-label={t('Remove {name}', { name: file.name })} disabled={busy} onClick={() => drafts.change(id, { files: files.filter(item => item.payload.id !== file.id) })}><Icon name="close" size={13} /></button>
        </span>
      ))}</div>}
      {voiceMode && settings ? <HoldToTalk key={voiceRevision} settings={settings} onTranscript={text => {
        onChange(previous => previous + (previous && !/\s$/.test(previous) ? '\n' : '') + text)
        resumeTyping()
      }} /> : <div className="composer-line"><textarea ref={textarea} aria-label={t('Message')} rows={2} value={value}
        onChange={event => {
          const input = event.nativeEvent as InputEvent
          const next = event.target.value
          onChange(next)
          // Only an explicit selection binds a speaker. A pasted mention
          // or text inside a quote is never a routing instruction.
          if (!value && next === '@' && input.inputType === 'insertText' && !input.isComposing && prompts.record) setMention('typed')
        }}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            event.currentTarget.form?.requestSubmit()
          }
        }}
        placeholder={busy ? t('Waiting for a reply…') : t('Message {name}…', { name: shortName })} disabled={busy || loading} />
        {prompts.record && <button type="button" className="mention-trigger" aria-label={t('Choose a cat to reply in the group')}
          aria-haspopup="dialog" disabled={busy || loading} title={t('Choose a cat to reply in the group')}
          onClick={() => setMention('button')}>@</button>}
      </div>}
      <div className="composer-tools">
        <input ref={input} type="file" multiple hidden onChange={event => {
          const selected = Array.from(event.currentTarget.files ?? [])
          event.currentTarget.value = ''
          void attach(selected)
        }} />
        <button type="button" disabled={busy || loading || reading} aria-label={t('Attach files')} title={t('Attach text, images, or PDFs')} className="icon-button attach" onClick={() => input.current?.click()}><Icon name="attach" /></button>
        {settings?.endpoint && <button type="button" className="icon-button attach" disabled={busy || loading}
          aria-label={voiceMode ? t('Switch to typing') : t('Switch to voice input')}
          title={voiceMode ? t('Switch to typing') : t('Switch to voice input')}
          onClick={() => voiceMode ? resumeTyping() : setVoice(true)}>
          <Icon name={voiceMode ? 'keyboard' : 'microphone'} />
        </button>}
        {prompts.record && <label className="prompt-picker" title={t('Switch cat in this chat') + ' · ' + assistantName}>
          <CatFace id={persona.id} /><span>{chat.group && '@'}{assistantName}</span><Icon name="right" size={12} />
          <select value={persona.id} disabled={busy || loading} aria-label={t('Switch cat in this chat')}
            onChange={event => {
              const value = event.target.value
              if (!value) setManagingPrompts(true)
              else if (value === '@') setMention('button')
              else if (value === '@single') chat.pickCat(persona.id, chat.pending?.fresh, false)
              else chat.pickCat(value, chat.pending?.fresh)
            }}>
            {promptOptions(prompts.record.value, locale).map(option =>
              <option key={option.id} value={option.id}>{option.name} · {option.trait}</option>)}
            <option value="@">{'@ ' + t('Choose who replies')}</option>
            {chat.group && <option value="@single">{t('Switch to single cat')}</option>}
            <option value="">{t('Manage prompts…')}</option>
          </select>
        </label>}
        {configured && <button type="button" className="model-label" title={t('Switch model') + ' · ' + modelId}
          aria-label={t('Switch model') + ' · ' + modelId} disabled={busy} onClick={onModel}>
          <Icon name="chip" size={15} /><span>{modelId}</span><Icon name="down" size={12} />
        </button>}
        {!voiceMode && callButton}
        {!configured && !busy ? <button type="submit" className="connect-button primary" disabled={!canSend}>
          {t('Connect model')}
        </button> : <button className="send-button" title={busy ? t('Stop reply') : t('Send message')} aria-label={busy ? t('Stop') : t('Send')}
          disabled={!busy && !canSend}><Icon name={busy ? 'stop' : 'arrow'} size={19} /></button>}
      </div>
    </form>
    {suggestion && !voiceMode && !drafts.has(id) && <button type="button" className="suggested-reply" onClick={() => {
      onChange(suggestion)
      textarea.current?.focus()
    }}><span>{t('Suggested reply')}</span> {suggestion}</button>}
  </>)
}
