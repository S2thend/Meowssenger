import { useI18n } from '../i18n/useI18n'
import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { useReplyAudio } from '../chat/useReplyAudio'
import type { Suggestion } from '../chat/auto-suggest'
import { composerAsr, useSetting, type Setting } from '../chat/settings'
import type { useChat } from '../chat/useChat'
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

export default function ChatView({ chat, model, audio, suggestion }: { suggestion: Suggestion | null; audio: ReturnType<typeof useReplyAudio>; chat: ReturnType<typeof useChat>; model: Setting<'model'> }) {
  const { t, feedback } = useI18n()
  const [draft, setDraft] = useState('')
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
    if (follow.current && list.current) list.current.scrollTop = list.current.scrollHeight
  }, [chat.messages])

  function bubble(message: MessageNode, compact: boolean, showActions = true) {
    return <MessageBubble key={message.id} message={message} compact={compact} showActions={showActions}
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
      {welcome && <ChatWelcome />}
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
          settings={asr} voiceRevision={voiceRevision}
          callButton={<VoiceCall key={voiceRevision} chat={chat} audio={audio} asr={asr}
            onSend={() => { follow.current = true }}
            onHangUp={() => requestAnimationFrame(() => textarea.current?.focus())} />}
          temporary={chat.temporary} progress={chat.uploadProgress} value={draft} onChange={setDraft} textarea={textarea} busy={chat.busy} loading={chat.loading} onStop={chat.stop}
          onSend={(files, accepted) => {
            follow.current = true
            chat.send(draft, files, () => { setDraft(''); accepted() })
          }} />
      </div>
      {welcome && <PromptSuggestions busy={chat.busy} onStart={prompt => {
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
