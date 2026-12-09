import { useI18n } from '../i18n/useI18n'
import { useEffect, useRef, useState } from 'react'
import { deepSeekRecordingSeconds, isDeepSeekAsr } from '../chat/deepseek-asr'
import type { AsrSettings } from '../chat/settings'
import { recordSpeech, transcribeSpeech } from '../chat/speech'
import { errorMessage } from '../chat/types'
import Icon from './Icon'

interface Press {
  controller: AbortController
  input: string | number
  startY: number
  recording: boolean
  released: boolean
  finish: () => void
}

export default function HoldToTalk({ settings, onTranscript }: {
  settings: AsrSettings
  onTranscript: (text: string) => void
}) {
  const { t, feedback } = useI18n()
  const active = useRef<Press | null>(null)
  const [phase, setPhase] = useState<'idle' | 'permission' | 'recording' | 'limit' | 'transcribing'>('idle')
  const [slideCancel, setSlideCancel] = useState(false)
  const [error, setError] = useState('')

  function cancel() {
    const press = active.current
    active.current = null
    press?.controller.abort()
    setPhase('idle')
    setSlideCancel(false)
  }

  useEffect(() => {
    const cancelHold = () => { if (active.current && !active.current.released) cancel() }
    const visibility = () => { if (document.hidden) cancelHold() }
    window.addEventListener('blur', cancelHold)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('blur', cancelHold)
      document.removeEventListener('visibilitychange', visibility)
      const press = active.current
      active.current = null
      press?.controller.abort()
    }
  }, [])

  async function begin(input: Press['input'], startY = 0) {
    if (active.current) return
    const press: Press = { controller: new AbortController(), input, startY, recording: false, released: false, finish: () => {} }
    active.current = press
    setPhase('permission')
    setSlideCancel(false)
    setError('')
    let limitTimer: ReturnType<typeof setTimeout> | undefined
    try {
      const { signal } = press.controller
      const capture = recordSpeech(signal, () => {
        press.recording = true
        setPhase('recording')
        if (isDeepSeekAsr(settings.endpoint)) {
          limitTimer = setTimeout(() => {
            capture.finish()
            setPhase('limit')
          }, deepSeekRecordingSeconds * 1000)
        }
      }, isDeepSeekAsr(settings.endpoint))
      // At the duration limit the microphone stops, but the gesture still decides whether to upload.
      const released = new Promise<void>(resolve => {
        signal.addEventListener('abort', () => resolve(), { once: true })
        press.finish = () => { clearTimeout(limitTimer); capture.finish(); resolve() }
      })
      const audio = await capture.result
      clearTimeout(limitTimer)
      await released
      if (!audio || signal.aborted) return
      const text = await transcribeSpeech(audio, settings, signal)
      if (active.current === press) onTranscript(text)
    } catch (cause) {
      if (active.current === press) setError(errorMessage(cause))
    } finally {
      clearTimeout(limitTimer)
      if (active.current === press) {
        active.current = null
        setPhase('idle')
      }
    }
  }

  function release(input: Press['input'], endY?: number) {
    const press = active.current
    if (!press || press.input !== input || press.released) return
    if (!press.recording || (endY !== undefined && press.startY - endY >= 55)) {
      cancel()
      return
    }
    press.released = true
    setPhase('transcribing')
    press.finish()
  }

  const label = phase === 'permission' ? t('Waiting for microphone…')
    : phase === 'limit' ? (slideCancel ? t('Release to cancel') : t('2-minute limit reached · Release to transcribe'))
    : phase === 'recording' ? (slideCancel ? t('Release to cancel') : t('Release to transcribe'))
    : phase === 'transcribing' ? t('Transcribing…') : t('Hold to talk')
  return <>
    {error && <p role="alert" className="chat-alert">{feedback(error)}</p>}
    <button type="button" autoFocus className="hold-to-talk" data-phase={phase}
      onContextMenu={event => event.preventDefault()}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0 || active.current) return
        event.currentTarget.setPointerCapture(event.pointerId)
        void begin(event.pointerId, event.clientY)
      }}
      onPointerMove={event => {
        const press = active.current
        if (press?.input === event.pointerId && !press.released) setSlideCancel(press.startY - event.clientY >= 55)
      }}
      onPointerUp={event => release(event.pointerId, event.clientY)}
      onLostPointerCapture={event => {
        if (active.current?.input === event.pointerId && !active.current.released) cancel()
      }}
      onPointerCancel={event => { if (active.current?.input === event.pointerId) cancel() }}
      onKeyDown={event => {
        if (event.key === 'Escape') { cancel(); return }
        if (event.key !== ' ' && event.key !== 'Enter') return
        event.preventDefault()
        if (!event.repeat) void begin(event.key)
      }}
      onKeyUp={event => {
        if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); release(event.key) }
      }}
      onBlur={() => { if (active.current && !active.current.released) cancel() }}>
      <Icon name="microphone" /><span aria-live="polite">{label}</span>
      {phase === 'recording' && !slideCancel && <small>{typeof active.current?.input === 'number' ? t('Slide up to cancel') : t('Esc to cancel')}</small>}
    </button>
  </>
}
