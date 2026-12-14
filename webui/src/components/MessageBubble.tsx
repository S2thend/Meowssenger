import { useI18n } from '../i18n/useI18n'
import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import AttachmentThumbnail from './AttachmentThumbnail'
import Icon from './Icon'
import CatFace from './CatFace'
import BookmarkButton from './BookmarkButton'
import Modal from './Modal'
import UserAvatar from './UserAvatar'
import { spokenText } from '../chat/tts'
import { messageText } from '../chat/types'
import type { MessageNode } from '../chat/messageTree'

import { isArtifactTool, type Artifact, type ArtifactRevisions } from '../chat/artifacts'

interface ArtifactActions {
  artifacts: ArtifactRevisions
  onArtifact: (artifact: Artifact) => void
}

export function MessageMarkdown({ text }: { text: string }) {
  return <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>{text}</ReactMarkdown>
}

function Reasoning({ text }: { text: string }) {
  const { t } = useI18n()
  return text && <details className="reasoning">
    <summary className="cursor-pointer">{t('Reasoning')}</summary>
    <div className="mt-1 border-l-2 pl-2 italic">{text}</div>
  </details>
}

const GeneratedImage = memo(function GeneratedImage({ id, mime, data }: { id: string; mime: string; data: string }) {
  const { t } = useI18n()
  const dialog = useRef<HTMLDialogElement>(null)
  const src = 'data:' + mime + ';base64,' + data
  const filename = 'image-' + id.slice(0, 8) + '.' + mime.slice(6)
  return <figure className="generated-image">
    <button type="button" aria-label={t('View full image')} onClick={() => dialog.current?.showModal()}>
      <img src={src} loading="lazy" alt={t('Generated image')} />
    </button>
    <figcaption><a href={src} download={filename}>{t('Download image')}</a></figcaption>
    <dialog ref={dialog} aria-label={t('Generated image')}>
      <img src={src} loading="lazy" alt={t('Generated image')} />
      <form method="dialog"><button className="config-button">{t('Close')}</button></form>
    </dialog>
  </figure>
})

export const MessageContent = memo(function MessageContent({ message, artifacts, onArtifact }: { message: MessageNode } & ArtifactActions) {
  const { t } = useI18n()
  return message.parts.map((part, index) => {
    if (message.type === 'tool' && part.type === 'attachment' && !part.payload.omitted &&
      ['image/png', 'image/jpeg', 'image/webp'].includes(part.payload.mime)) {
      return <GeneratedImage key={part.payload.id} id={part.payload.id} mime={part.payload.mime} data={part.payload.data} />
    }
    if (part.type === 'attachment') return <span key={part.payload.id} className="file-chip">
      <AttachmentThumbnail file={part.payload} /><span>{part.payload.name}</span>
      {part.payload.omitted && <span className="missing-file">{t('Attachment not included')}</span>}
    </span>
    if (part.type === 'metadata') {
      const block = part.payload
      if (block.type === 'redacted_thinking') return null
      return <Reasoning key={index} text={block.type === 'thinking' ? block.thinking : block.text} />
    }
    if (part.type === 'tool_call' || part.type === 'tool_output') {
      if (isArtifactTool(part.payload.tool_name)) {
        if (part.type === 'tool_call') return null
        const artifact = artifacts.get(part)
        if (part.payload.is_error || !artifact) {
          const missing = part.payload.content[0]?.text === 'Unknown artifact ID on this branch.'
          return <p key={index} className="artifact-feedback">{missing ? t('Artifact not found on this branch.')
            : part.payload.is_error ? t('Could not complete the artifact.') : t('Artifact unavailable.')}</p>
        }
        return <button key={index} className="artifact-link" onClick={() => onArtifact(artifact)}
          aria-label={t('Open artifact · {title}', { title: artifact.title })}>
          <Icon name="panel" size={16} /><span>{artifact.title}</span><Icon name="right" size={13} />
        </button>
      }
      const call = part.type === 'tool_call'
      const label = call ? t('Call') : part.payload.is_error ? t('Error') : t('Result')
      const body = call ? JSON.stringify(part.payload.arguments, null, 2) : part.payload.content.map(block => block.text).join('\n')
      return <details key={index} className="tool-record" data-error={!call && part.payload.is_error || undefined}>
        <summary>{label} · {part.payload.tool_name}</summary>
        <pre>{body}</pre>
      </details>
    }
    const text = part.payload.text
    const segments = message.type === 'bot' ? text.split(/(<think>[\s\S]*?<\/think>)/g) : [text]
    return segments.map((segment, i) => message.type === 'bot' && segment.startsWith('<think>') && segment.endsWith('</think>')
      ? <Reasoning key={i} text={segment.slice(7, -8)} />
      : <MessageMarkdown key={i} text={segment} />)
  })
})

interface Props extends ArtifactActions {
  onRead?: (message: MessageNode) => void
  playing: boolean
  focused?: boolean
  compact?: boolean
  avatar?: string
  showActions?: boolean
  answerActions?: (onDone?: () => void) => ReactNode
  latest?: boolean
  locked?: boolean
  addressedTo?: string
  onMention?: (id: string) => void
  onBookmark?: (save: boolean) => Promise<void>
  onConnect?: () => void
  message: MessageNode
  siblings: string[]
  onEdit: (message: MessageNode, content: string) => void
  onFork: (message: MessageNode) => void
  onSwitch: (id: string) => void
}

export default function MessageBubble({ avatar, focused, message, onRead, playing, siblings, onEdit, onFork, onSwitch, artifacts, onArtifact, compact, showActions = true,
  locked, onConnect, onBookmark, answerActions, addressedTo, onMention, latest }: Props) {
  const { t, locale } = useI18n()
  const [draft, setDraft] = useState<string | null>(null)
  const [actions, setActions] = useState(false)
  const article = useRef<HTMLElement>(null)
  useEffect(() => {
    if (focused) article.current?.scrollIntoView({ block: 'center' })
  }, [focused])
  const timestamp = new Date(message.created_time)
  const user = message.type === 'user'
  const image = message.type === 'tool' && message.parts.some(part => part.type === 'attachment' && part.payload.mime.startsWith('image/'))

  const position = siblings.indexOf(message.id)

  const canSave = draft !== null && (Boolean(draft.trim()) || message.parts.some(part => part.type === 'attachment'))
  function save() {
    if (draft === null || !canSave) return
    onEdit(message, draft)
    setDraft(null)
  }

  const versions = siblings.length > 1 && position >= 0 && <div className="branch-switch" role="group" aria-label={t('Message versions')}>
    <button aria-label={t('Previous branch')} disabled={locked || position === 0} onClick={() => onSwitch(siblings[position - 1])}>‹</button>
    <span>{position + 1} / {siblings.length}</span>
    <button aria-label={t('Next branch')} disabled={locked || position === siblings.length - 1} onClick={() => onSwitch(siblings[position + 1])}>›</button>
  </div>
  if (compact && !message.parts.length && !answerActions) return versions || null
  const name = user ? t('You') : image ? t('Generated image') : message.type === 'tool' ? t('Tool') : message.assistantName ?? t('Huajuan')
  const byline = <>
    {message.type === 'bot' && <CatFace id={message.assistantId} name={message.assistantName} size={31} />}
    <strong>{name}</strong>
  </>
  const lastAnswer = !!latest && !!answerActions
  const more = showActions && draft === null && <button type="button" className="icon-button message-more" aria-haspopup="dialog"
    aria-label={t('More actions')} title={t('More actions')} onClick={() => setActions(true)}><Icon name="more" size={20} /></button>
  const close = () => setActions(false)
  return (
    <article ref={article} data-search-hit={focused || undefined} className={compact ? 'compact-message' : user ? 'message user' : 'message assistant'}>
      {!compact && !user && <header className="message-byline">
        {onMention && message.assistantId ? <button className="speaker-name" disabled={locked}
          onClick={() => onMention(message.assistantId!)} title={t('Ask {name} to reply', { name })}
          aria-label={t('Ask {name} to reply', { name })}>{byline}</button> : byline}
        {!lastAnswer && more}
      </header>}
      {user && <><span className="sr-only">{name}</span>{more}</>}
      <div className="message-body">
        {addressedTo && <span className="addressed-to" title={t('Addressed to {name}', { name: addressedTo })}>@{addressedTo}</span>}
        {draft === null ? <MessageContent message={message} artifacts={artifacts} onArtifact={onArtifact} /> : (
          <>
            <textarea autoFocus aria-label={t('Edit message')} rows={3} value={draft} onChange={event => setDraft(event.target.value)} />
            <div className="edit-actions">
              <button onClick={() => setDraft(null)}>{t('Cancel')}</button>
              <button disabled={!canSave || locked} className="primary" onClick={onConnect ?? save}>{t('Save')}</button>
            </div>
          </>
        )}
      </div>
      {user && avatar && <UserAvatar src={avatar} size={28} />}
      {draft === null && showActions && (lastAnswer || compact || versions || playing) && <div className="message-actions">
        {versions}
        {lastAnswer && answerActions()}
        {playing && onRead && <button className="edit-message" onClick={() => onRead(message)}><Icon name="stop" size={14} />{t('Stop reading')}</button>}
        {(lastAnswer || compact) && more}
      </div>}
      {actions && <Modal title={name} className="action-sheet" onClose={close}>
        <div className="sheet-body action-options">
          {Number.isFinite(timestamp.getTime()) && <time dateTime={timestamp.toISOString()}>{timestamp.toLocaleString(locale)}</time>}
          {!lastAnswer && answerActions?.(close)}
          {onRead && spokenText(message) && <button onClick={() => { close(); onRead(message) }}><Icon name="volume" />
            {playing ? t('Stop reading') : t('Read aloud')}
          </button>}
          {user && <button className="edit-message" disabled={locked} onClick={() => { close(); setDraft(messageText(message)) }}>
            <Icon name="pen" />{t('Edit')}
          </button>}
          <button className="fork-message" disabled={locked} onClick={() => {
            close()
            if (user && onConnect) onConnect()
            else onFork(message)
          }}>
            <Icon name="fork" />{compact ? t('Branch from here') : user ? t('New reply') : t('Continue with this version')}
          </button>
          {onBookmark && <BookmarkButton labeled disabled={locked} saved={!!message.bookmarked} onChange={async saved => { await onBookmark(saved); close() }} />}
        </div>
      </Modal>}
    </article>
  )
}
