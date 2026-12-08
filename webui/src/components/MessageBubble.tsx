import { memo, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import AttachmentThumbnail from './AttachmentThumbnail'
import Icon from './Icon'
import { spokenText } from '../chat/tts'
import { messageText } from '../chat/types'
import type { MessageNode } from '../chat/messageTree'

import type { Artifact } from '../chat/artifacts'

interface ArtifactActions {
  artifacts: Map<string, Artifact>
  onArtifact: (id: string) => void
}

function Reasoning({ text }: { text: string }) {
  return text && <details className="reasoning">
    <summary className="cursor-pointer">Reasoning</summary>
    <div className="mt-1 border-l-2 pl-2 italic">{text}</div>
  </details>
}

const MessageContent = memo(function MessageContent({ message, artifacts, onArtifact }: { message: MessageNode } & ArtifactActions) {
  return message.parts.map((part, index) => {
    if (part.type === 'attachment') return <span key={part.payload.id} className="file-chip">
      <AttachmentThumbnail file={part.payload} /><span>{part.payload.name}</span>
    </span>
    if (part.type === 'metadata') {
      const block = part.payload
      if (block.type === 'redacted_thinking') return null
      return <Reasoning key={index} text={block.type === 'thinking' ? block.thinking : block.text} />
    }
    if (part.type === 'tool_call' || part.type === 'tool_output') {
      if (part.type === 'tool_output' && !part.payload.is_error &&
          ['create_artifact', 'update_artifact'].includes(part.payload.tool_name)) {
        const artifact = artifacts.get(part.payload.content[0]?.text)
        if (artifact) return <button key={index} className="config-button" onClick={() => onArtifact(artifact.id)}>
          Open artifact · {artifact.title}
        </button>
      }
      const call = part.type === 'tool_call'
      const label = call ? 'Call' : part.payload.is_error ? 'Error' : 'Result'
      const body = call ? JSON.stringify(part.payload.arguments, null, 2) : part.payload.content.map(block => block.text).join('\n')
      return <details key={index} className="tool-record">
        <summary>{label} · {part.payload.tool_name}</summary>
        <pre>{body}</pre>
      </details>
    }
    const text = part.payload.text
    const segments = message.type === 'bot' ? text.split(/(<think>[\s\S]*?<\/think>)/g) : [text]
    return segments.map((segment, i) => message.type === 'bot' && segment.startsWith('<think>') && segment.endsWith('</think>')
      ? <Reasoning key={i} text={segment.slice(7, -8)} />
      : <ReactMarkdown key={i} remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>{segment}</ReactMarkdown>)
  })
})

interface Props extends ArtifactActions {
  onRead?: (message: MessageNode) => void
  playing: boolean
  message: MessageNode
  siblings: string[]
  onEdit: (message: MessageNode, content: string) => void
  onFork: (message: MessageNode) => void
  onSwitch: (id: string) => void
}

export default function MessageBubble({ message, onRead, playing, siblings, onEdit, onFork, onSwitch, artifacts, onArtifact }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  const timestamp = new Date(message.created_time)
  const user = message.type === 'user'

  const position = siblings.indexOf(message.id)

  const canSave = draft !== null && (Boolean(draft.trim()) || message.parts.some(part => part.type === 'attachment'))
  function save() {
    if (draft === null || !canSave) return
    onEdit(message, draft)
    setDraft(null)
  }

  return (
    <article className={user ? 'message user' : 'message assistant'}>
      <header className="message-byline">
        {message.type === 'bot' && <span className="small-cat"><Icon name="cat" size={17} /></span>}
        <strong>{user ? 'You' : message.type === 'tool' ? 'Tool' : 'Meowssenger'}</strong>
        {Number.isFinite(timestamp.getTime()) && <time dateTime={timestamp.toISOString()}>{timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>}
      </header>
      <div className="message-body">
        {draft === null ? <MessageContent message={message} artifacts={artifacts} onArtifact={onArtifact} /> : (
          <>
            <textarea autoFocus aria-label="Edit message" rows={3} value={draft} onChange={event => setDraft(event.target.value)} />
            <div className="edit-actions">
              <button onClick={() => setDraft(null)}>Cancel</button>
              <button disabled={!canSave} className="primary" onClick={save}>Save</button>
            </div>
          </>
        )}
      </div>
      {draft === null && <div className="message-actions">
        {siblings.length > 1 && position >= 0 && <div className="branch-switch" role="group" aria-label="Message versions">
          <button aria-label="Previous branch" disabled={position === 0} onClick={() => onSwitch(siblings[position - 1])}>‹</button>
          <span>{position + 1} / {siblings.length}</span>
          <button aria-label="Next branch" disabled={position === siblings.length - 1} onClick={() => onSwitch(siblings[position + 1])}>›</button>
        </div>}
        {onRead && spokenText(message) && <button className="edit-message" onClick={() => onRead(message)}>
          {playing ? 'Stop reading' : 'Read aloud'}
        </button>}
        {user && <button className="edit-message" onClick={() => setDraft(messageText(message))}><Icon name="pen" size={12} />Edit</button>}
        <button className="edit-message" onClick={() => onFork(message)}>
          <Icon name="fork" size={13} />{user ? 'New reply' : 'Branch from here'}
        </button>
      </div>}
    </article>
  )
}
