import { useRef, useState, type RefObject } from 'react'
import { saveFile } from '../chat/storage'
import { errorMessage, newChatId } from '../chat/types'

import Icon from './Icon'

interface Props {
  temporary: boolean
  model: string
  textarea: RefObject<HTMLTextAreaElement | null>
  value: string
  onChange: (value: string) => void
  busy: boolean
  loading: boolean
  onSend: () => void
  onStop: () => void
}

export default function ChatComposer({ temporary, model, value, onChange, busy, loading, onSend, onStop, textarea }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState('')

  async function attach(selected: File[]) {
    const added = selected.filter(file => !files.some(previous => previous.name === file.name))
    setFiles(previous => [...previous, ...added])
    setError('')
    for (const file of added) {
      try {
        await saveFile(newChatId(), file)
      } catch (cause) {
        setFiles(previous => previous.filter(item => item !== file))
        setError(`Could not save ${file.name}: ${errorMessage(cause)}`)
      }
    }
  }

  return (
    <form className="composer" onSubmit={event => {
      event.preventDefault()
      if (busy) onStop()
      else if (!loading && value.trim()) onSend()
    }}>
      {error && <p role="alert" className="chat-alert">{error}</p>}
      {files.length > 0 && <div className="attachments">{files.map(file => (
        <span key={file.name} className="file-chip">
          <Icon name="attach" size={14} /><span>{file.name}</span>
          <button type="button" aria-label={`Remove ${file.name}`} onClick={() => setFiles(files.filter(item => item !== file))}><Icon name="close" size={13} /></button>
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
        <button type="button" disabled={temporary || loading} aria-label="Attach files" title={temporary ? 'Attachments require saved chat storage' : 'Attach files'} className="icon-button attach" onClick={() => input.current?.click()}><Icon name="attach" /></button>
        <span className="model-label" title={model}><Icon name="chip" size={14} />{model}</span>
        <button className="send-button" title={busy ? 'Stop reply' : 'Send message'} aria-label={busy ? 'Stop' : 'Send'}
          disabled={loading || (!busy && !value.trim())}><Icon name={busy ? 'stop' : 'arrow'} size={19} /></button>
      </div>
    </form>
  )
}
