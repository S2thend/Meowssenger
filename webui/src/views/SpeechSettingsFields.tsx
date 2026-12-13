import InterruptOptionsFields from '../components/InterruptOptions'
import { useI18n } from '../i18n/useI18n'
import type { SpeechMode, SpeechSettings } from '../chat/settings'
import { providerPreset, providers, speechModel, transcriptionModel, voiceFor, type ProviderId } from '../chat/providers'
import { isDeepSeekAsr } from '../chat/deepseek-asr'

interface Props {
  value: SpeechSettings
  provider?: ProviderId
  onChange: (value: SpeechSettings) => void
}

function Connection({ mode, provider, onChange }: { mode: SpeechMode; provider?: string; onChange: (mode: SpeechMode) => void }) {
  const { t } = useI18n()
  return <label>{t('Connection')} <select value={mode} onChange={e => onChange(e.target.value as SpeechMode)}>
      <option value="off">{t('Off')}</option>
      {provider && <option value="shared">{t('Use the model’s {provider} API key', { provider })}</option>}
      <option value="separate">{t('Configure separately')}</option>
    </select>
  </label>
}

export default function SpeechSettingsFields({ value, provider, onChange }: Props) {
  const { t } = useI18n()
  const { asr, tts } = value
  const preset = providerPreset(provider)
  const synthesis = value.output === 'shared' && preset ? preset : providers['deepseek-official']
  const reader = speechModel(synthesis, value.sharedTtsModel)
  const deepSeekVoice = reader.transport === 'deepseek'
  function update(patch: Partial<SpeechSettings>) { onChange({ ...value, ...patch }) }
  return <>
    <section className="settings-card" aria-labelledby="asr-heading">
      <h2 id="asr-heading">{t('Voice input')}</h2>
      <div className="config-fields">
        <Connection mode={value.input} provider={preset?.name} onChange={input => update({ input })} />
        {value.input === 'shared' && preset && preset.asrModels.length > 0 && <label>{t('ASR model ID')}
          <select value={transcriptionModel(preset, value.sharedAsrModel)} onChange={e => update({ sharedAsrModel: e.target.value })}>
            {preset.asrModels.map(id => <option key={id}>{id}</option>)}
          </select>
        </label>}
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
        <Connection mode={value.output} provider={preset?.name} onChange={output => update({ output })} />
        {value.output === 'separate' && <>
          <label>{t('DeepSeek-compatible TTS endpoint')}<input type="url" placeholder="https://… / wss://…" value={tts.endpoint} onChange={e => update({ tts: { endpoint: e.target.value, apiKey: '' } })} /></label>
          <label>{t('TTS API key')}<input type="password" value={tts.apiKey} autoComplete="new-password" onChange={e => update({ tts: { ...tts, apiKey: e.target.value } })} /></label>
        </>}
        {value.output !== 'off' && <>
          {!deepSeekVoice && <label>{t('Speech model')}
            <select value={reader.id} onChange={e => update({ sharedTtsModel: e.target.value, sharedVoice: undefined })}>
              {synthesis.ttsModels.map(item => <option key={item.id}>{item.id}</option>)}
            </select>
          </label>}
          {reader.transport === 'realtime' && <p>{t('Realtime streams AI-generated speech and may paraphrase the reply.')}</p>}
          {reader.id === 'gpt-4o-mini-tts' && <p>{t('OpenAI plans to retire this speech model on January 6, 2027.')}</p>}
          <label>{t('Voice')}<select value={voiceFor(reader, deepSeekVoice ? value.voice : value.sharedVoice)}
            onChange={e => update(deepSeekVoice ? { voice: e.target.value as SpeechSettings['voice'] } : { sharedVoice: e.target.value })}>
            {reader.voices.map(voice => <option key={voice} value={voice}>{voice[0].toUpperCase() + voice.slice(1)}</option>)}
          </select></label>
          {reader.transport !== 'realtime' && <p>{t('Speech is AI-generated.')}</p>}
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
