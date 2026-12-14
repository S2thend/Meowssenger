import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { preconnect } from 'react-dom'
import { useI18n } from '../i18n/useI18n'
import { readModel, validateModel, type AsrSettings } from '../chat/settings'
import { errorMessage } from '../chat/types'
import { spokenText } from '../chat/tts'
import type { useChat } from '../chat/useChat'
import type { useReplyAudio } from '../chat/useReplyAudio'
import { startVoiceCall, type CallState } from '../chat/voice-call'
import { reviewVoice } from '../chat/voice-review.js'
import InterruptOptionsFields from './InterruptOptions'
import Icon from './Icon'
import CatFace from './CatFace'
import './VoiceCall.css'

interface Props {
  assistantName: string
  chat: ReturnType<typeof useChat>
  audio: ReturnType<typeof useReplyAudio>
  asr?: AsrSettings
  onSetup: () => void
  onSend: () => void
  onHangUp: () => void
}

function Duration() {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const start = performance.now()
    const timer = setInterval(() => setSeconds(Math.floor((performance.now() - start) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [])
  return <time>{[Math.floor(seconds / 60), seconds % 60].map(part => String(part).padStart(2, '0')).join(':')}</time>
}

export default function VoiceCall({ chat, audio, asr, assistantName, onSetup, onSend, onHangUp }: Props) {
  const { t, feedback } = useI18n()
  const dialog = useRef<HTMLDialogElement>(null)
  const session = useRef<ReturnType<typeof startVoiceCall> | null>(null)
  const [state, setState] = useState<CallState | null>(null)
  const [setup, setSetup] = useState('')
  const latest = useRef(chat)
  const captions = useRef<HTMLDivElement>(null)
  // Each turn must use the latest branch, including a fork selected before calling.
  useLayoutEffect(() => { latest.current = chat })

  function hangUp() {
    session.current?.close()
    session.current = null
    dialog.current?.close()
    setState(null)
    setSetup('')
    onHangUp()
  }

  function start() {
    if (chat.busy || chat.loading) return
    if (!asr?.endpoint || !audio.enabled) return onSetup()
    dialog.current?.showModal()
    let model, preferences
    try {
      const saved = readModel()
      model = validateModel(saved)
      preferences = saved.speech
      for (const url of [asr.endpoint, model.baseUrl]) {
        preconnect(new URL(url).origin, { crossOrigin: 'anonymous' })
      }
    }
    catch (cause) { setSetup(feedback(errorMessage(cause))); return }
    audio.stop()
    void import('../chat/browser-agent.js').catch(() => {})
    session.current = startVoiceCall(asr, {
      change: setState,
      prepare: audio.onReplyStart,
      send: (text, reader, accepted) => {
        onSend()
        return latest.current.send(text, [], accepted, reader)
      },
      stopGenerating: () => latest.current.stopGenerating(),
      interrupt: () => latest.current.stop(),
      replyPreview: () => {
        const last = latest.current.messages.at(-1)
        return last ? spokenText(last) : ''
      },
      review: (input, signal) => reviewVoice(model, input, signal),
    }, preferences)
  }

  useEffect(() => {
    if (state?.phase === 'replying' && !chat.busy && !audio.playing) {
      const last = latest.current.messages.at(-1)
      session.current?.replyEnded(last ? spokenText(last) : '')
    }
  }, [state?.phase, chat.busy, audio.playing])

  useEffect(() => {
    if (captions.current) captions.current.scrollTop = captions.current.scrollHeight
  }, [chat.messages])

  useEffect(() => {
    const leave = () => {
      if (!session.current) return
      session.current.close()
      dialog.current?.close()
    }
    const visibility = () => { if (document.hidden) leave() }
    window.addEventListener('pagehide', leave)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      session.current?.close()
      window.removeEventListener('pagehide', leave)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [])

  const replying = state?.phase === 'replying'
  const speaking = state?.phase === 'speaking'
  const error = state?.phase === 'error'
  const last = chat.messages.at(-1)
  const name = state?.transcript && last?.type === 'bot' ? last.assistantName ?? assistantName : assistantName
  const status = error ? t('Call ended') : state?.phase === 'connecting' ? t('Waiting for microphone…')
    : state?.reviewing === 'checking' ? t('Checking interruption…')
    : state?.reviewing === 'waiting' ? t('Listening for more…')
    : state?.hearing ? t('Hearing you…')
    : replying ? (state.latency ? t('{name} is speaking', { name }) : t('Thinking…'))
    : state?.muted ? t('Microphone muted') : speaking ? t('Hearing you…')
    : state?.phase === 'transcribing' ? t('Transcribing…') : t('Listening')
  const reply = state?.transcript && last?.type === 'bot' ? spokenText(last) : ''
  const latency = state?.latency
  const notice = state?.notice || (state?.transcript && (chat.error || audio.error))
  return <>
    <button type="button" className="call-button" aria-label={t('Voice call')} title={t('Voice call')}
      disabled={chat.busy || chat.loading} onClick={start}><Icon name="phone" size={18} /></button>
    <dialog ref={dialog} className="call-dialog" aria-label={t('Voice call')}
      onCancel={event => { event.preventDefault(); hangUp() }}
      onClose={() => { if (!dialog.current?.open && (session.current || setup)) hangUp() }}>
      <header><Icon name="phone" size={16} />{t('Voice call')}<small>{t('AI voice')}</small>{state && !error && <Duration />}</header>
      {setup && <div className="call-setup"><p>{setup}</p><button type="button" className="primary" onClick={hangUp}>{t('Close')}</button></div>}
      {state && <>
        <div className="call-center">
          <div className="call-orb" data-state={replying ? latency ? 'talking' : 'thinking' : state.phase}
            data-active={speaking || (replying && !!latency)} data-muted={state.muted || error}>
            <CatFace id={chat.persona.id} size={112} live />
          </div>
          <strong className="call-name">{assistantName}</strong>
          <h2 role="status">{status}</h2>
          <div className="call-captions" ref={captions}>
            {notice && <p className="chat-alert" role="alert">{feedback(notice)}</p>}
            {state.transcript ? <>
              <p><strong>{t('You')}</strong> {state.transcript}</p>
              {reply && <p><strong>{name}</strong> {reply}</p>}
            </> : !notice && <p>{t('Speak naturally. Your messages will stay in this chat.')}</p>}
          </div>
        </div>
        {!error && <details className="call-advanced">
          <summary>{t('Call options and timing')}</summary>
          {latency && <details className="call-timing">
            <summary>{t('Estimated time to first audio · {ms} ms', { ms: latency.total })}</summary>
            {t('Pause {vad} · Transcription {asr} · Review {review} · First text {model} · Audio {tts} ms', latency)}
          </details>}
          <div className="call-options">
            <label><input type="checkbox" checked={state.bargeIn} onChange={e => session.current?.setBargeIn(e.target.checked)} />{t('Interrupt by speaking')}</label>
            <label><input type="checkbox" checked={state.longPause} onChange={e => session.current?.setLongPause(e.target.checked)} />{t('Allow longer pauses')}</label>
          </div>
          {state.bargeIn && <details className="call-experiments">
            <summary>{t('Smart interruption (experimental)')}</summary>
            <p>{t('Changes apply to this call. Save defaults in Settings → Voice and read aloud.')}</p>
            <InterruptOptionsFields value={state} change={(key, enabled) => session.current?.setExperiment(key, enabled)} />
          </details>}
        </details>}
        <div className="call-controls">
          {!error && <button type="button" disabled={state.phase === 'connecting'} aria-pressed={state.muted}
            onClick={() => session.current?.mute()}>
            <span><Icon name={state.muted ? 'muted' : 'microphone'} size={22} /></span>{state.muted ? t('Unmute') : t('Mute')}
          </button>}
          <button type="button" className="call-hangup" onClick={hangUp}>
            <span><Icon name="phone" size={24} /></span>{error ? t('Close') : t('Hang up')}
          </button>
          {error ? <button type="button" onClick={start}><span><Icon name="phone" size={22} /></span>{t('Retry')}</button>
            : <button type="button" disabled={!replying && !speaking}
              onClick={() => speaking ? session.current?.sendNow() : session.current?.interrupt()}>
              <span><Icon name={speaking ? 'arrow' : 'stop'} size={22} /></span>{speaking ? t('Send now') : t('Interrupt')}
            </button>}
        </div>
      </>}
    </dialog>
  </>
}
