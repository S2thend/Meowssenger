import { useI18n } from '../i18n/useI18n'
import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction, type RefObject } from 'react'
import { isDeepSeekFlash, readAttachment } from '../chat/attachments'
import { errorMessage, type AttachmentPart } from '../chat/types'

import type { UploadProgress } from '../chat/upload-progress'
import AttachmentThumbnail from './AttachmentThumbnail'
import Icon from './Icon'
import HoldToTalk from './HoldToTalk'
import type { AsrSettings, Setting } from '../chat/settings'
import { promptOptions } from '../chat/systemPrompts'
import SystemPromptForm from './SystemPromptForm'

interface Props {
  suggestion?: string
  temporary: boolean
  progress: UploadProgress | null
  modelId: string
  prompts: Setting<'prompts'>
  assistantName: string
  settings?: AsrSettings
  voiceRevision: string
  callButton: ReactNode
  textarea: RefObject<HTMLTextAreaElement | null>
  value: string
  onChange: Dispatch<SetStateAction<string>>
  busy: boolean
  loading: boolean
  onSend: (files: AttachmentPart[], accepted: () => void) => void
  onStop: () => void
}

export default function ChatComposer({ modelId, prompts, assistantName, settings, voiceRevision, callButton, suggestion, temporary, progress, value, onChange, busy, loading, onSend, onStop, textarea }: Props) {
  const { t, feedback, locale } = useI18n()
  const promptDialog = useRef<HTMLDialogElement>(null)
  const [managingPrompts, setManagingPrompts] = useState(false)
  const [switching, setSwitching] = useState(false)
  const [promptNotice, setPromptNotice] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<AttachmentPart[]>([])
  const [reading, setReading] = useState(false)
  const [errors, setErrors] = useState<{ name: string; message: string }[]>([])

  const [voice, setVoice] = useState(false)
  const voiceMode = voice && settings?.endpoint && !busy && !loading
  function resumeTyping() {
    setVoice(false)
    requestAnimationFrame(() => textarea.current?.focus())
  }

  const canSend = !voiceMode && !loading && !reading && !switching && (Boolean(value.trim()) || files.length > 0)

  useEffect(() => {
    if (managingPrompts) promptDialog.current?.showModal()
  }, [managingPrompts])

  async function switchPrompt(activeId: string) {
    const record = prompts.record
    if (!record) return
    setPromptNotice('')
    if (!activeId) {
      setManagingPrompts(true)
      return
    }
    setSwitching(true)
    try {
      const saved = await prompts.save({ ...record.value, activeId }, record.revision)
      if (saved.temporary) setPromptNotice('Saved for this tab only. Browser storage is unavailable.')
    } catch (cause) { setPromptNotice(errorMessage(cause)) }
    finally { setSwitching(false) }
  }

  async function attach(selected: File[]) {
    if (!selected.length) return
    setReading(true)
    setErrors([])
    try {
      const added: AttachmentPart[] = []
      const failed: typeof errors = []
      for (const file of selected) {
        try { added.push(await readAttachment(file)) }
        catch (cause) { failed.push({ name: file.name, message: errorMessage(cause) }) }
      }
      setFiles(previous => [...previous, ...added])
      setErrors(failed)
    } finally { setReading(false) }
  }

  return (<>
    <dialog className="prompt-dialog" ref={promptDialog} aria-label={t('System prompts')} onClose={event => {
      if (event.target === event.currentTarget) setManagingPrompts(false)
    }}>
      {managingPrompts && prompts.record && <SystemPromptForm setting={prompts} onClose={() => promptDialog.current?.close()} />}
    </dialog>
    {(promptNotice || prompts.error) && <p role="status" className="chat-alert">{feedback(promptNotice || prompts.error)}</p>}
    <form className="composer" onSubmit={event => {
      event.preventDefault()
      if (busy) onStop()
      else if (canSend) onSend(files, () => {
        setFiles([])
        setErrors([])
      })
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
          <button type="button" aria-label={t('Remove {name}', { name: file.name })} disabled={busy} onClick={() => setFiles(previous => previous.filter(item => item.payload.id !== file.id))}><Icon name="close" size={13} /></button>
        </span>
      ))}</div>}
      {voiceMode && settings ? <HoldToTalk key={voiceRevision} settings={settings} onTranscript={text => {
        onChange(previous => previous + (previous && !/\s$/.test(previous) ? '\n' : '') + text)
        resumeTyping()
      }} /> : <textarea ref={textarea} aria-label={t('Message')} rows={2} value={value}
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            event.currentTarget.form?.requestSubmit()
          }
        }}
        placeholder={busy ? t('Waiting for a reply…') : (suggestion || t('Message {name}…', { name: assistantName }))} disabled={busy || loading} />}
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
        {prompts.record && <label className="prompt-picker" title={t('Switch system prompt') + ' · ' + assistantName}>
          <Icon name="cat" size={17} /><span>{assistantName}</span><Icon name="right" size={12} />
          <select value={prompts.record.value.activeId} disabled={busy || switching} aria-label={t('Switch system prompt')}
            onChange={event => void switchPrompt(event.target.value)}>
            {promptOptions(prompts.record.value, locale).map(option =>
              <option key={option.id} value={option.id}>{option.name} · {option.trait}</option>)}
            <option value="">{t('Manage prompts…')}</option>
          </select>
        </label>}
        <span className="model-label" title={modelId}><Icon name="chip" size={14} /><span>{modelId}</span></span>
        {!voiceMode && callButton}
        <button className="send-button" title={busy ? t('Stop reply') : t('Send message')} aria-label={busy ? t('Stop') : t('Send')}
          disabled={!busy && !canSend}><Icon name={busy ? 'stop' : 'arrow'} size={19} /></button>
      </div>
    </form>
    {suggestion && !voiceMode && !value && <button type="button" className="suggested-reply" onClick={() => {
      onChange(suggestion)
      textarea.current?.focus()
    }}><span>{t('Suggested reply')}</span> {suggestion}</button>}
  </>)
}
