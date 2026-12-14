import { useI18n } from '../i18n/useI18n'
import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { useReplyAudio } from '../chat/useReplyAudio'
import type { Suggestion } from '../chat/auto-suggest'
import { composerAsr, useSetting, type Setting } from '../chat/settings'
import { activePrompt } from '../chat/systemPrompts'
import type { useChat } from '../chat/useChat'
import Icon from '../components/Icon'
import type { Project } from '../chat/types'
import MapCredit from '../components/MapCredit'
import ChatComposer from '../components/ChatComposer'
import VoiceCall from '../components/VoiceCall'
import ChatWelcome, { PromptSuggestions } from '../components/ChatWelcome'

import { transcriptRows } from '../chat/transcriptRows'
import type { MessageNode } from '../chat/messageTree'
import { readArtifacts } from '../chat/artifacts'

const ArtifactPanel = lazy(() => import('../components/ArtifactPanel'))
const PlaceResults = lazy(() => import('../components/PlaceResults'))
const MessageBubble = lazy(() => import('../components/MessageBubble'))

function ToolActivity({ label, errorLabel, children }: {
  label: string; errorLabel: string; children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return <details className="tool-activity" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{label}{errorLabel && <span className="tool-errors"> · {errorLabel}</span>}</summary>
    {open && <div className="tool-history">{children}</div>}
  </details>
}

interface Props {
  avatar?: string
  chat: ReturnType<typeof useChat>
  model: Setting<'model'>
  audio: ReturnType<typeof useReplyAudio>
  suggestion: Suggestion | null
  onEditProject: (project: Project) => void
  onSearchProject: (id: string) => void
  onSelectChat: (id: string) => void
}

export default function ChatView({ avatar, chat, model, audio, suggestion, onEditProject, onSearchProject, onSelectChat }: Props) {
  const { t, feedback, locale } = useI18n()
  const project = chat.project
  const [draft, setDraft] = useState('')
  const prompts = useSetting('prompts')
  const assistantName = prompts.record ? activePrompt(prompts.record.value, locale).name : t('Huajuan')
  const legacyAsr = useSetting('asr')
  const asr = composerAsr(model.record?.value, legacyAsr.record?.value)
  const voiceRevision = model.revision + '-' + legacyAsr.revision
  const artifacts = useMemo(() => readArtifacts(chat.messages), [chat.messages])
  const [choice, setChoice] = useState<{ latest: string; id: string | null } | null>(null)
  const rows = useMemo(() => transcriptRows(chat.messages), [chat.messages])
  const latest = Array.from(artifacts.values()).at(-1)
  const selected = latest && choice?.latest === latest.revision
    ? artifacts.get(choice.id ?? '') : latest
  function selectArtifact(id: string | null) {
    if (latest) setChoice({ latest: latest.revision, id })
  }
  const list = useRef<HTMLDivElement>(null)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const follow = useRef(true)
  const welcome = !chat.loading && chat.messages.length === 0

  useEffect(() => {
    if (!chat.focus && follow.current && list.current) list.current.scrollTop = list.current.scrollHeight
  }, [chat.messages, chat.focus])

  function bubble(message: MessageNode, compact: boolean, showActions = true) {
    return <MessageBubble avatar={avatar} key={message.id} message={message} focused={chat.focus?.nodeId === message.id && showActions} compact={compact} showActions={showActions}
      onRead={audio.enabled && (!chat.busy || audio.playing === message.id) ? audio.read : undefined}
      playing={audio.playing === message.id} siblings={chat.siblings.get(message.parentId) ?? []}
      artifacts={artifacts} onArtifact={selectArtifact} onEdit={chat.edit} onSwitch={chat.switchBranch}
      onFork={node => {
        chat.fork(node)
        if (node.type !== 'user') requestAnimationFrame(() => textarea.current?.focus())
      }} />
  }

  return (
    <div className="chat-workspace"><main className={'chat-view ' + (welcome ? 'empty-chat' : 'active-chat')} aria-label={t('Conversation')}>
      {welcome && (project ? <div className="project-home">
        <header>
          <span className="project-badge"><Icon name="folder" size={25} /></span>
          <h1>{project.name}</h1>
          <button className="config-button" onClick={() => onEditProject(project)}><Icon name="settings" size={15} />{t('Project settings')}</button>
        </header>
        <p>{project.instructions || t('Add instructions or files to use across chats in this project.')}</p>
        {!!project.files.length && <div className="project-sources">{project.files.map(({ payload }) =>
          <span className="file-chip" key={payload.id}><Icon name="attach" size={13} /><span>{payload.name}</span></span>)}</div>}
      </div> : <ChatWelcome />)}
      {!welcome && <div className="message-scroll" ref={list} onScroll={event => {
        const element = event.currentTarget
        follow.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80
      }}>
        <div className="transcript">
          {chat.loading && <p role="status">{t('Loading conversation…')}</p>}
          <Suspense fallback={<p role="status">{t('Loading messages…')}</p>}>
            {rows.map(row => {
              if (row.kind === 'message') return bubble(row.message, row.compact)
              const count = Math.max(row.calls, row.results)
              return <Fragment key={'tools-' + row.id}>
                <ToolActivity label={count === 1 ? t('1 tool call') : t('{count} tool calls', { count })}
                  errorLabel={row.errors ? t('{count} failed', { count: row.errors }) : ''}>
                  {row.entries.map(entry => bubble(entry.message, false, entry.showActions))}
                </ToolActivity>
                <MapCredit sources={row.sources} />
                {row.entries.map(({ message, places }) => places && <Suspense key={message.id} fallback={null}>
                  <PlaceResults list={places} />
                </Suspense>)}
              </Fragment>
            })}
          </Suspense>
          {chat.busy && !chat.uploadProgress && chat.messages.at(-1)?.type === 'user' && <p className="thinking" role="status">{t('Thinking…')}</p>}
          {chat.busy && chat.messages.at(-1)?.parts.some(part => part.type === 'tool_call' && part.payload.tool_name === 'generate_image') &&
            <p className="thinking" role="status">{t('Generating image…')}</p>}
        </div>
      </div>}
      <div className="composer-zone">
        {chat.busy && !chat.temporary && <p className="run-notice" role="status">{t('The agent runs in this tab. Switching chats, closing this tab, or reloading it stops the current reply immediately. Saved messages stay in your history.')} </p>}
        {chat.forkPoint && <div className="fork-notice" role="status">{t('Your next message will start a branch here.')} <button onClick={chat.cancelFork}>{t('Cancel')}</button>
        </div>}
        {audio.error && <p role="alert" className="chat-alert">{feedback(audio.error)}</p>}
        {chat.error && <p role="alert" className="chat-alert">{feedback(chat.error)}</p>}
        {suggestion && <p className="composer-recap"><strong>{t('Recap')}</strong> {suggestion.recap}</p>}
        <ChatComposer suggestion={suggestion?.prompt} modelId={model.record?.value.id || t('Choose a model in Settings')}
          settings={asr} voiceRevision={voiceRevision} prompts={prompts} assistantName={assistantName}
          callButton={<VoiceCall key={voiceRevision} chat={chat} audio={audio} asr={asr} assistantName={assistantName}
            onSend={() => { follow.current = true }}
            onHangUp={() => requestAnimationFrame(() => textarea.current?.focus())} />}
          temporary={chat.temporary} progress={chat.uploadProgress} value={draft} onChange={setDraft} textarea={textarea} busy={chat.busy} loading={chat.loading} onStop={chat.stop}
          onSend={(files, accepted) => {
            follow.current = true
            chat.send(draft, files, () => { setDraft(''); accepted() })
          }} />
      </div>
      {welcome && project && <section className="project-chats">
        <header><h2>{t('Project chats')}</h2>
          <button className="config-button" onClick={() => onSearchProject(project.id)}><Icon name="search" size={15} />{t('Search this project')}</button>
        </header>
        {chat.history.filter(item => item.projectId === project.id).map(item => (
          <button key={item.id} className="project-chat" onClick={() => onSelectChat(item.id)}>
            <strong>{item.name}</strong><small>{new Date(item.date).toLocaleDateString(locale)}</small>
          </button>
        ))}
        {!chat.history.some(item => item.projectId === project.id) && <p>{t('Send a message above or move an existing chat here.')}</p>}
      </section>}
      {welcome && !project && <PromptSuggestions busy={chat.busy} onStart={prompt => {
        follow.current = true
        chat.send(prompt, [], () => {})
      }} onChoose={prompt => { setDraft(prompt); textarea.current?.focus() }} />}
    </main>
      {selected && <Suspense fallback={<p role="status">{t('Loading artifact…')}</p>}>
        <ArtifactPanel key={selected.revision} artifact={selected} onClose={() => selectArtifact(null)} />
      </Suspense>}
    </div>
  )
}
