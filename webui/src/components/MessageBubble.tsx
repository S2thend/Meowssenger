import { memo, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import Icon from './Icon'
import type { MessageNode } from '../chat/messageTree'

const MessageContent = memo(function MessageContent({ message }: { message: MessageNode }) {
  const parts = message.type === 'bot'
    ? message.content.split(/(<think>[\s\S]*?<\/think>)/g)
    : [message.content]

  return parts.map((part, index) => {
    if (message.type === 'bot' && part.startsWith('<think>') && part.endsWith('</think>')) {
      return (
        <details key={index} className="reasoning">
          <summary className="cursor-pointer">Reasoning</summary>
          <div className="mt-1 border-l-2 pl-2 italic">{part.slice(7, -8)}</div>
        </details>
      )
    }
    return <ReactMarkdown key={index} remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>{part}</ReactMarkdown>
  })
})

interface Props {
  message: MessageNode
  siblings: string[]
  onEdit: (message: MessageNode, content: string) => void
  onFork: (message: MessageNode) => void
  onSwitch: (id: string) => void
}

export default function MessageBubble({ message, siblings, onEdit, onFork, onSwitch }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  const timestamp = new Date(message.created_time)
  const user = message.type === 'user'

  const position = siblings.indexOf(message.id)

  function save() {
    if (!draft?.trim()) return
    onEdit(message, draft)
    setDraft(null)
  }

  return (
    <article className={user ? 'message user' : 'message assistant'}>
      <header className="message-byline">
        {!user && <span className="small-cat"><Icon name="cat" size={17} /></span>}
        <strong>{user ? 'You' : 'Meowssenger'}</strong>
        {Number.isFinite(timestamp.getTime()) && <time dateTime={timestamp.toISOString()}>{timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>}
      </header>
      <div className="message-body">
        {draft === null ? <MessageContent message={message} /> : (
          <>
            <textarea autoFocus aria-label="Edit message" rows={3} value={draft} onChange={event => setDraft(event.target.value)} />
            <div className="edit-actions">
              <button onClick={() => setDraft(null)}>Cancel</button>
              <button disabled={!draft.trim()} className="primary" onClick={save}>Save</button>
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
        {user && <button className="edit-message" onClick={() => setDraft(message.content)}><Icon name="pen" size={12} />Edit</button>}
        <button className="edit-message" onClick={() => onFork(message)}>
          <Icon name="fork" size={13} />{user ? 'New reply' : 'Branch from here'}
        </button>
      </div>}
    </article>
  )
}
