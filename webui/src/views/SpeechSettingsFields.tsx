import InterruptOptionsFields from '../components/InterruptOptions'
import { useI18n } from '../i18n/useI18n'
import type { SpeechMode, SpeechSettings } from '../chat/settings'
import { isDeepSeekAsr } from '../chat/deepseek-asr'

interface Props {
  value: SpeechSettings
  official: boolean
  onChange: (value: SpeechSettings) => void
}

function Connection({ mode, official, onChange }: { mode: SpeechMode; official: boolean; onChange: (mode: SpeechMode) => void }) {
  const { t } = useI18n()
  return <label>{t('Connection')} <select value={mode} onChange={e => onChange(e.target.value as SpeechMode)}>
      <option value="off">{t('Off')}</option>
      {official && <option value="shared">{t('Use the model’s DeepSeek API key')}</option>}
      <option value="separate">{t('Configure separately')}</option>
    </select>
  </label>
}

export default function SpeechSettingsFields({ value, official, onChange }: Props) {
  const { t } = useI18n()
  const { asr, tts } = value
  function update(patch: Partial<SpeechSettings>) { onChange({ ...value, ...patch }) }
  return <>
    <section className="settings-card" aria-labelledby="asr-heading">
      <h2 id="asr-heading">{t('Voice input')}</h2>
      <div className="config-fields">
        <Connection mode={value.input} official={official} onChange={input => update({ input })} />
        {value.input === 'separate' && <>
          <label>{t('Transcription endpoint')}<input type="url" value={asr.endpoint} onChange={e => update({ asr: { ...asr, endpoint: e.target.value, apiKey: '' } })} /></label>
          {!isDeepSeekAsr(asr.endpoint) && <label>{t('ASR model ID')}<input value={asr.model} placeholder="whisper-1" onChange={e => update({ asr: { ...asr, model: e.target.value } })} /></label>}
          <label>{t('ASR API key')}<input type="password" value={asr.apiKey} autoComplete="new-password" onChange={e => update({ asr: { ...asr, apiKey: e.target.value } })} /></label>
        </>}
      </div>
    </section>
    <section className="settings-card" aria-labelledby="tts-heading">
      <h2 id="tts-heading">{t('Read aloud')}</h2>
      <div className="config-fields">
        <Connection mode={value.output} official={official} onChange={output => update({ output })} />
        {value.output === 'separate' && <>
          <label>{t('DeepSeek-compatible TTS endpoint')}<input type="url" placeholder="https://… / wss://…" value={tts.endpoint} onChange={e => update({ tts: { endpoint: e.target.value, apiKey: '' } })} /></label>
          <label>{t('TTS API key')}<input type="password" value={tts.apiKey} autoComplete="new-password" onChange={e => update({ tts: { ...tts, apiKey: e.target.value } })} /></label>
        </>}
        {value.output !== 'off' && <>
          <label>{t('Voice')}<select value={value.voice} onChange={e => update({ voice: e.target.value as SpeechSettings['voice'] })}>
            <option value="stella">Stella</option><option value="tide">Tide</option>
          </select></label>
          <label className="voice-option"><input type="checkbox" checked={value.autoRead} onChange={e => update({ autoRead: e.target.checked })} />{t('Automatically read replies aloud')} </label>
        </>}
      </div>
    </section>
    <section className="settings-card" aria-labelledby="interrupt-heading">
      <h2 id="interrupt-heading">{t('Smart interruption (experimental)')}</h2>
      <InterruptOptionsFields value={value} change={(key, enabled) => update({ [key]: enabled })} />
    </section>
  </>
}
