import type { SpeechMode, SpeechSettings } from '../chat/settings'
import { isDeepSeekAsr } from '../chat/deepseek-asr'

interface Props {
  value: SpeechSettings
  official: boolean
  onChange: (value: SpeechSettings) => void
}

function Connection({ mode, official, onChange }: { mode: SpeechMode; official: boolean; onChange: (mode: SpeechMode) => void }) {
  return <label>Connection
    <select value={mode} onChange={e => onChange(e.target.value as SpeechMode)}>
      <option value="off">Off</option>
      {official && <option value="shared">Use the model’s DeepSeek API key</option>}
      <option value="separate">Configure separately</option>
    </select>
  </label>
}

export default function SpeechSettingsFields({ value, official, onChange }: Props) {
  const { asr, tts } = value
  function update(patch: Partial<SpeechSettings>) { onChange({ ...value, ...patch }) }
  return <>
    <section className="settings-card" aria-labelledby="asr-heading">
      <h2 id="asr-heading">Voice input</h2>
      <div className="config-fields">
        <Connection mode={value.input} official={official} onChange={input => update({ input })} />
        {value.input === 'separate' && <>
          <label>Transcription endpoint<input type="url" value={asr.endpoint} onChange={e => update({ asr: { ...asr, endpoint: e.target.value, apiKey: '' } })} /></label>
          {!isDeepSeekAsr(asr.endpoint) && <label>ASR model ID<input value={asr.model} placeholder="whisper-1" onChange={e => update({ asr: { ...asr, model: e.target.value } })} /></label>}
          <label>ASR API key<input type="password" value={asr.apiKey} autoComplete="new-password" onChange={e => update({ asr: { ...asr, apiKey: e.target.value } })} /></label>
        </>}
      </div>
    </section>
    <section className="settings-card" aria-labelledby="tts-heading">
      <h2 id="tts-heading">Read aloud</h2>
      <div className="config-fields">
        <Connection mode={value.output} official={official} onChange={output => update({ output })} />
        {value.output === 'separate' && <>
          <label>DeepSeek-compatible TTS endpoint<input type="url" value={tts.endpoint} onChange={e => update({ tts: { endpoint: e.target.value, apiKey: '' } })} /></label>
          <label>TTS API key<input type="password" value={tts.apiKey} autoComplete="new-password" onChange={e => update({ tts: { ...tts, apiKey: e.target.value } })} /></label>
        </>}
        {value.output !== 'off' && <>
          <label>Voice<select value={value.voice} onChange={e => update({ voice: e.target.value as SpeechSettings['voice'] })}>
            <option value="stella">Stella</option><option value="tide">Tide</option>
          </select></label>
          <label className="voice-option"><input type="checkbox" checked={value.autoRead} onChange={e => update({ autoRead: e.target.checked })} />
            Automatically read completed replies aloud
          </label>
        </>}
      </div>
    </section>
  </>
}
