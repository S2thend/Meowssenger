import { useI18n } from '../i18n/useI18n'
import { Fragment, lazy, Suspense, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type SetStateAction } from 'react'
import type { useReplyAudio } from '../chat/useReplyAudio'
import type { Suggestion } from '../chat/auto-suggest'
import { composerAsr, modelConfigured, useSetting, type Setting } from '../chat/settings'
import { promptOptions } from '../chat/systemPrompts'
import { addressedTo } from '../chat/answers'
import Modal from '../components/Modal'
import ModelSettingsForm, { type ModelPanel } from './ModelSettingsForm'
import type { useChat } from '../chat/useChat'
import Icon from '../components/Icon'
import type { Project } from '../chat/types'
import MapCredit from '../components/MapCredit'
import ChatComposer from '../components/ChatComposer'
import VoiceCall from '../components/VoiceCall'
import ChatWelcome, { PromptSuggestions } from '../components/ChatWelcome'

import { transcriptRows } from '../chat/transcriptRows'
import type { MessageNode } from '../chat/messageTree'
import { readArtifacts, type Artifact, type ArtifactRevisions } from '../chat/artifacts'

const ArtifactPanel = lazy(() => import('../components/ArtifactPanel'))
const PlaceResults = lazy(() => import('../components/PlaceResults'))
const MessageBubble = lazy(() => import('../components/MessageBubble'))
const AnswerActions = lazy(() => import('../components/AnswerActions'))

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
  connected: boolean
  avatar?: string
  chat: ReturnType<typeof useChat>
  model: Setting<'model'>
  audio: ReturnType<typeof useReplyAudio>
  suggestion: Suggestion | null
  onEditProject: (project: Project) => void
  onSearchProject: (id: string) => void
  onSelectChat: (id: string) => void
  onDemo: () => void
}

export default function ChatView({ avatar, chat, model, audio, suggestion, onEditProject, onSearchProject, onSelectChat, onDemo, connected }: Props) {
  const { t, feedback, locale } = useI18n()
  const project = chat.project
  const { drafts, id } = chat
  const draft = useSyncExternalStore(drafts.subscribe, () => drafts.get(id))
  function setDraft(value: SetStateAction<string>) {
    drafts.change(id, { text: typeof value === 'function' ? value(drafts.get(id).text) : value })
  }
  const [panel, setPanel] = useState<ModelPanel>()
  const [notice, setNotice] = useState('')
  const configured = modelConfigured(model.record?.value)
  function openModel() { setPanel(configured ? 'switch' : 'connect') }
  function compose(prompt?: string) {
    if (prompt && !drafts.has(id)) setDraft(prompt)
    requestAnimationFrame(() => textarea.current?.focus())
  }
  const assistantName = chat.persona.name
  const legacyAsr = useSetting('asr')
  const asr = composerAsr(model.record?.value, legacyAsr.record?.value)
  const voiceRevision = model.revision + '-' + legacyAsr.revision
  const { artifacts, latest } = useMemo(() => {
    const artifacts: ArtifactRevisions = new WeakMap()
    const results = readArtifacts(chat.messages, undefined, artifacts)
    return { artifacts, latest: Array.from(results.values()).at(-1) }
  }, [chat.messages])
  const [choice, setChoice] = useState<{ revision: string; focus: typeof chat.focus; selected: Artifact | null }>()
  const rows = useMemo(() => transcriptRows(chat.messages), [chat.messages])
  const promptSettings = chat.prompts.record?.value
  const availableCats = useMemo(() => new Set(promptSettings && promptOptions(promptSettings, locale).map(option => option.id)),
    [promptSettings, locale])
  const recipients = useMemo(() => {
    const names = new Map<string, string>()
    chat.messages.forEach((node, index) => {
      const name = addressedTo(node, chat.messages[index + 1])
      if (name) names.set(node.id, name)
    })
    return names
  }, [chat.messages])
  const selected = latest && choice?.revision === latest.revision && choice.focus === chat.focus
    ? choice.selected : chat.focus ? undefined : latest
  function selectArtifact(selected: Artifact | null) {
    if (latest) setChoice({ revision: latest.revision, focus: chat.focus, selected })
  }
  const list = useRef<HTMLDivElement>(null)
  const transcript = useRef<HTMLDivElement>(null)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const follow = useRef(true)
  const empty = !drafts.has(id) && !chat.busy && !chat.loading
  const resume = !chat.temporary && chat.history[0]
  const welcome = !chat.loading && chat.messages.length === 0

  // Keep the last answer in view when media loads, the keyboard opens or the
  // composer grows. Searching or scrolling up takes precedence over following.
  useLayoutEffect(() => {
    const viewport = list.current
    if (!viewport || !transcript.current || chat.focus) return
    follow.current = true
    const stick = () => { if (follow.current) viewport.scrollTop = viewport.scrollHeight }
    stick()
    const observer = new ResizeObserver(stick)
    observer.observe(viewport)
    observer.observe(transcript.current)
    return () => observer.disconnect()
  }, [id, welcome, chat.focus])

  useLayoutEffect(() => {
    if (chat.busy) follow.current = true
  }, [chat.busy])

  function bubble(message: MessageNode, compact: boolean, showActions = true) {
    const turn = showActions && chat.turns.get(message.id)
    const connection = configured ? undefined : openModel
    const canBookmark = showActions && !chat.temporary && (message.type === 'bot'
      ? message.parts.some(part => part.type === 'text' && part.payload.text.trim())
      : message.type === 'tool' && message.parts.some(part => part.type === 'attachment' || artifacts.has(part)))
    return <MessageBubble avatar={avatar} key={message.id} message={message} focused={chat.focus?.nodeId === message.id && showActions} compact={compact} showActions={showActions}
      onRead={audio.enabled && (!chat.busy || audio.playing === message.id) ? audio.read : undefined}
      playing={audio.playing === message.id} siblings={turn ? [] : chat.siblings.get(message.parentId) ?? []}
      onConnect={connection} locked={chat.busy || chat.loading}
      addressedTo={message.type === 'user' && chat.busy && chat.messages.at(-1)?.id === message.id
        ? chat.group ? assistantName : undefined : recipients.get(message.id)}
      onMention={chat.group && message.type === 'bot' && message.assistantId && availableCats.has(message.assistantId)
        ? catId => { chat.pickCat(catId, chat.pending?.fresh, true); compose() } : undefined}
      onBookmark={canBookmark ? save => chat.bookmark(id, message.id, save) : undefined}
      answerActions={turn && <AnswerActions chat={chat} turn={turn} onCompose={compose} onConnect={connection} />}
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
      </div> : <ChatWelcome connectedName={connected ? assistantName : undefined} />)}
      {!welcome && <div className="message-scroll" ref={list} onScroll={event => {
        const element = event.currentTarget
        follow.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80
      }}>
        <div className="transcript" ref={transcript}>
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
        {chat.group && <div className="group-status">
          <strong>{t('Group chat')}</strong><span>@{chat.persona.name}</span>
          <button disabled={chat.busy || chat.loading} onClick={() => chat.pickCat(chat.persona.id, chat.pending?.fresh, false)}>{t('Switch to single cat')}</button>
        </div>}
        {chat.busy && !chat.temporary && <p className="run-notice" role="status">{t('The agent runs in this tab. Switching chats, closing this tab, or reloading it stops the current reply immediately. Saved messages stay in your history.')} </p>}
        {chat.forkPoint && <div className="fork-notice" role="status">{t('Your next message will start a branch here.')} <button onClick={chat.cancelFork}>{t('Cancel')}</button>
        </div>}
        {chat.pending && !chat.busy && (chat.hasContent || project) ?
          <label className="isolation-notice cat-context">
            <input type="checkbox" checked={chat.pending.fresh} onChange={e => chat.pickCat(chat.persona.id, e.target.checked)} />
            <span><strong>{t('Only this question')}</strong> {chat.pending.fresh
              ? t('Start with your next message and its files. This branch will skip earlier chats and project context.')
              : chat.context.isolated ? t('Only this question and its follow-ups are shared. Earlier messages and project context stay here.')
              : t('{name} can use this conversation as context.', { name: chat.persona.name })}</span>
          </label> :
          chat.context.isolated && <p className="isolation-notice"><Icon name="lock" size={14} />{t('Only this question and its follow-ups are shared. Earlier messages and project context stay here.')}</p>}
        {notice && <p role="status" className="composer-notice"><Icon name="check" size={15} />{feedback(notice)}
          <button className="icon-button" onClick={() => setNotice('')} aria-label={t('Close')}><Icon name="close" size={14} /></button></p>}
        {model.error && <p role="alert" className="chat-alert">{feedback(model.error)}</p>}
        {audio.error && <p role="alert" className="chat-alert">{feedback(audio.error)}</p>}
        {chat.error && <p role="alert" className="chat-alert">{feedback(chat.error)} <button onClick={openModel}>{configured ? t('Switch model') : t('Connect model')}</button></p>}
        {empty && suggestion && <p className="composer-recap"><strong>{t('Recap')}</strong> {suggestion.recap}</p>}
        <ChatComposer chat={chat} suggestion={suggestion?.prompt} modelId={model.record?.value.id ?? ''}
          settings={asr} voiceRevision={voiceRevision} configured={configured} onModel={openModel}
          callButton={<VoiceCall key={voiceRevision} chat={chat} audio={audio} asr={configured ? asr : undefined} assistantName={assistantName}
            onSetup={() => setPanel('voice')} onSend={() => { follow.current = true; setNotice('') }}
            onHangUp={() => compose()} />}
          draft={draft} onChange={setDraft} textarea={textarea}
          onSend={accepted => {
            follow.current = true
            setNotice('')
            chat.send(draft.text, draft.files, () => { drafts.clear(id); accepted() })
          }} />
        {!configured && !chat.loading && <div className="onboarding">
          <button onClick={onDemo}><Icon name="mail" size={16} />{t('Try it first')}<span>{t('No key needed')}</span></button>
          <span>{t('Model not configured')}</span>
        </div>}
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
      {welcome && !project && <div className="home-actions" data-resume={!!resume}>
        {empty && resume && <button className="resume-chat" onClick={() => onSelectChat(resume.id)}>
          <Icon name="history" size={16} />{t('Resume last chat')}<span>{resume.name}</span><Icon name="right" size={13} />
        </button>}
        {empty && <PromptSuggestions catId={chat.persona.id} onChoose={compose} />}
      </div>}
      {panel && model.record && <Modal title={panel === 'voice' ? t('Set up voice') : panel === 'connect' ? t('Connect model') : t('Switch model')}
        className="setup-sheet" onClose={() => setPanel(undefined)}>
        <ModelSettingsForm setting={model} panel={panel} onSaved={status => {
          setPanel(undefined)
          setNotice(status)
          chat.clearError()
          compose()
        }} />
      </Modal>}
    </main>
      {selected && <Suspense fallback={<p role="status">{t('Loading artifact…')}</p>}>
        <ArtifactPanel key={selected.revision} artifact={selected} onClose={() => selectArtifact(null)} />
      </Suspense>}
    </div>
  )
}
