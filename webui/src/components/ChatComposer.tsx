import { useRef, useState, type RefObject } from 'react'
import { isDeepSeekFlash, readAttachment } from '../chat/attachments'
import { errorMessage, type AttachmentPart } from '../chat/types'

import type { UploadProgress } from '../chat/upload-progress'
import AttachmentThumbnail from './AttachmentThumbnail'
import Icon from './Icon'

interface Props {
  temporary: boolean
  progress: UploadProgress | null
  model: string
  textarea: RefObject<HTMLTextAreaElement | null>
  value: string
  onChange: (value: string) => void
  busy: boolean
  loading: boolean
  onSend: (files: AttachmentPart[], accepted: () => void) => void
  onStop: () => void
}

export default function ChatComposer({ model, temporary, progress, value, onChange, busy, loading, onSend, onStop, textarea }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<AttachmentPart[]>([])
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')

  const canSend = !loading && !reading && (Boolean(value.trim()) || files.length > 0)

  async function attach(selected: File[]) {
    if (!selected.length) return
    setReading(true)
    setError('')
    try {
      const added: AttachmentPart[] = []
      const errors: string[] = []
      for (const file of selected) {
        try { added.push(await readAttachment(file)) }
        catch (cause) { errors.push(file.name + ': ' + errorMessage(cause)) }
      }
      setFiles(previous => [...previous, ...added])
      setError(errors.join(' '))
    } finally { setReading(false) }
  }

  return (
    <form className="composer" onSubmit={event => {
      event.preventDefault()
      if (busy) onStop()
      else if (canSend) onSend(files, () => {
        setFiles([])
        setError('')
      })
    }}>
      {error && <p role="alert" className="chat-alert">{error}</p>}
      {isDeepSeekFlash(model) && files.some(file => file.payload.mime === 'application/pdf') &&
        <p className="run-notice">DeepSeek parses PDFs when you send and charges per page. {temporary ? 'Files expire after 24 hours.' : 'Uploaded files stay in your DeepSeek account until deleted.'}</p>}
      {progress && <div className="attachment-transfer">
        <span role="status">{progress.phase === 'parsing' ? 'Parsing' : 'Uploading'} {progress.filename}…</span>
        {progress.phase === 'uploading' && <>
          <span aria-hidden="true">{progress.percent !== undefined && progress.percent + '%'}</span>
          <progress max={100} value={progress.percent} aria-label={'Uploading ' + progress.filename} />
        </>}
      </div>}
      {reading && <p role="status">Reading attachments…</p>}
      {files.length > 0 && <div className="attachments">{files.map(({ payload: file }) => (
        <span key={file.id} className="file-chip">
          <AttachmentThumbnail file={file} /><span>{file.name}</span>
          <button type="button" aria-label={`Remove ${file.name}`} disabled={busy} onClick={() => setFiles(previous => previous.filter(item => item.payload.id !== file.id))}><Icon name="close" size={13} /></button>
        </span>
      ))}</div>}
      <textarea ref={textarea} aria-label="Message" rows={2} value={value}
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            event.currentTarget.form?.requestSubmit()
          }
        }}
        placeholder={busy ? 'Waiting for a reply…' : 'Message Meowssenger…'} disabled={busy || loading} />
      <div className="composer-tools">
        <input ref={input} type="file" multiple hidden onChange={event => {
          const selected = Array.from(event.currentTarget.files ?? [])
          event.currentTarget.value = ''
          void attach(selected)
        }} />
        <button type="button" disabled={busy || loading || reading} aria-label="Attach files" title="Attach text, images, or PDFs" className="icon-button attach" onClick={() => input.current?.click()}><Icon name="attach" /></button>
        <span className="model-label" title={model}><Icon name="chip" size={14} />{model}</span>
        <button className="send-button" title={busy ? 'Stop reply' : 'Send message'} aria-label={busy ? 'Stop' : 'Send'}
          disabled={!busy && !canSend}><Icon name={busy ? 'stop' : 'arrow'} size={19} /></button>
      </div>
    </form>
  )
}
