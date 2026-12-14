import { useI18n } from '../i18n/useI18n'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { testModel } from '../chat/completions'
import { defaultMaxRoundsPerReply, modelConfigured, selectProvider, speechPreferences, useSetting, validateModel, validateModelPreferences, type ModelSettings, type Setting } from '../chat/settings'
import { imagePreferences, providerPreset, supportsImageQuality, type ImageSettings, type ProviderId } from '../chat/providers'
import Icon from '../components/Icon'
import SpeechSettingsFields from './SpeechSettingsFields'
import { errorMessage } from '../chat/types'

export type ModelPanel = 'connect' | 'switch' | 'voice'

const keyPages: Record<ProviderId, string> = {
  'deepseek-official': 'https://platform.deepseek.com/api_keys',
  'openai-official': 'https://platform.openai.com/api-keys',
  openrouter: 'https://openrouter.ai/keys',
}

export default function ModelSettingsForm({ setting, panel, section, onSaved }: {
  setting: Setting<'model'>; panel?: ModelPanel | 'first'; section?: 'voice' | 'model'; onSaved?: (notice: string) => void
}) {
  const { t, feedback } = useI18n()
  const asr = useSetting('asr')
  const [value, setValue] = useState<ModelSettings>(() => ({ ...setting.record!.value, speech: speechPreferences(setting.record!.value, asr.record?.value) }))
  const preset = providerPreset(value.provider)
  const images = preset && imagePreferences(preset, value.imageGeneration)
  const [message, setMessage] = useState('')
  const [edited, setEdited] = useState<{ model?: boolean; voice?: boolean }>({})
  const voice = section === 'voice' || panel === 'voice'
  const showConnection = !voice || (panel === 'voice' && !modelConfigured(setting.record?.value))
  const otherEdits = section && (voice ? edited.model : edited.voice)
  const [pending, setPending] = useState<'save' | 'test' | null>(null)
  const baseline = useRef(setting.record!.revision)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])

  function update(patch: Partial<ModelSettings>) {
    setMessage('')
    if (section) setEdited(previous => ({ ...previous, [section]: true }))
    setValue(previous => ({ ...previous, ...patch }))
  }

  function updateImages(patch: Partial<ImageSettings>) {
    if (images) update({ imageGeneration: { ...images, ...patch } })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (request.current) return
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') ?? (panel === 'first' ? 'connect' : 'save')
    const test = action === 'test' || action === 'connect'
    const controller = new AbortController()
    request.current = controller
    setPending(test ? 'test' : 'save')
    setMessage(test ? 'Contacting model…' : 'Saving…')
    try {
      if (panel) {
        validateModel(value)
        validateModelPreferences(value)
        if (!test && panel === 'voice' && (value.speech?.input === 'off' || value.speech?.output === 'off')) {
          throw new Error('Enable voice input and read aloud before saving call settings.')
        }
      }
      if (test) {
        try { await testModel(value, controller.signal) }
        catch (cause) {
          // A provider response may echo credentials. Never show it on the welcome screen.
          if (panel === 'first') throw new Error('Connection failed. Check the provider, key and network, then try again.')
          throw cause
        }
        if (controller.signal.aborted) return
        if (action === 'test') setMessage('Model accepted the test request.')
      }
      if (action !== 'test') {
        const saved = await setting.save(value, baseline.current)
        baseline.current = saved.revision
        if (controller.signal.aborted) return
        setValue(saved.value)
        setEdited({})
        const notice = saved.temporary ? 'Saved for this tab only. Browser storage is unavailable.'
          : panel === 'voice' ? 'Call settings saved. Tap the phone to start a call.' : 'Settings saved.'
        setMessage(notice)
        onSaved?.(notice)
      }
    } catch (cause) { if (!controller.signal.aborted) setMessage(errorMessage(cause)) }
    finally {
      request.current = null
      if (!controller.signal.aborted) setPending(null)
    }
  }

  const modelField = <label>{t('Model ID')}
    <input required value={value.id} onChange={e => update({ id: e.target.value })} placeholder={t('Model ID from your provider')} />
  </label>
  const showModel = !preset || panel === 'switch'

  const provider = <select aria-label={t('API provider')} value={value.provider ?? value.api} onChange={e => {
    update(selectProvider(value, e.target.value as ProviderId | ModelSettings['api']))
  }}>
    <option value="deepseek-official">{panel === 'first' ? 'DeepSeek' : t('DeepSeek Official')}</option>
    <option value="openai-official">{panel === 'first' ? 'OpenAI' : t('OpenAI Official')}</option>
    <option value="openrouter">OpenRouter</option>
    <option value="openai-completions">{t('OpenAI-compatible · Chat Completions')}</option>
    <option value="anthropic-messages">Anthropic · Messages</option>
  </select>
  const endpoint = !preset && <label>{t('API base URL')}
    <input type="url" required value={value.baseUrl} onChange={e => update({ baseUrl: e.target.value, apiKey: '' })}
      placeholder={value.api === 'anthropic-messages' ? 'https://api.anthropic.com' : 'https://api.openai.com/v1'} />
  </label>
  const keyField = <input required={!!preset} type="password" autoComplete="new-password" spellCheck={false}
    aria-label={t('API key')} value={value.apiKey} onFocus={e => e.target.select()} onChange={e => update({ apiKey: e.target.value })}
    placeholder={preset ? t('{provider} API key', { provider: preset.name }) : t('Optional for local servers')} />

  if (panel === 'first') return <form className="first-form" noValidate onSubmit={submit}>
    <fieldset className="config-fields" disabled={!!pending}>
      <div className="first-provider">
        <label>{provider}<Icon name="down" size={15} /></label>
        {preset && value.provider && <a href={keyPages[value.provider]} target="_blank" rel="noreferrer">
          {t('Get an API key')}<Icon name="external" size={14} />
        </a>}
      </div>
      {endpoint}
      {!preset && modelField}
      {keyField}
      {message && !pending && <p role="alert">{feedback(message)}</p>}
      <button className="primary" value="connect" type="submit" aria-busy={!!pending}>
        {pending === 'test' ? t('Contacting model…') : pending ? t('Saving…') : t('Connect and start chatting')}
        {!pending && <Icon name="right" size={17} />}
      </button>
      <p className="first-privacy"><Icon name="lock" size={14} />
        {t('Stored on this device. The test goes to your provider and may cost money.')}</p>
      {(!preset || value.apiKey.trim()) && <button className="skip-test" type="submit" value="save">{t('Save without testing')}</button>}
    </fieldset>
  </form>

  return <form className="model-form" noValidate onSubmit={submit}>
    <fieldset disabled={pending !== null}>
      {showConnection && <section className="settings-card" aria-labelledby="model-heading">
        <h2 id="model-heading" className={panel ? 'sr-only' : undefined}>{t('Model API')}</h2>
        {panel && <p>{panel === 'switch' && t('Switching models affects all chats for this user.')} {t('Your draft stays here until you send it.')}</p>}
        <fieldset className="config-fields" disabled={pending !== null}>
          <label>{t('API provider')}{provider}</label>
          {value.provider !== setting.record?.value.provider && setting.record?.value.apiKey && <p>{t('Changing the provider clears the model key for a different endpoint. Recheck shared voice and image settings.')}</p>}
          {endpoint}
          {showModel && modelField}
          <label>{t('API key')}{keyField}</label>
          <details className="config-disclosure">
            <summary>{t('Advanced settings')}{!showModel && <span>{value.id}</span>}</summary>
            <div className="config-fields">
              {!showModel && modelField}
              <label>{t('Maximum rounds per reply')}
                <input type="number" min="1" step="1" required aria-describedby="round-limit-hint"
                  value={Number.isNaN(value.maxRoundsPerReply) ? '' : value.maxRoundsPerReply ?? defaultMaxRoundsPerReply}
                  onChange={e => update({ maxRoundsPerReply: e.target.valueAsNumber })} />
              </label>
              <p id="round-limit-hint">{t('Each model request counts as one round, including follow-ups after tools run.')}</p>
            </div>
          </details>
          <p>{t('Saved in this browser. Requests go directly to the API provider.')}</p>
          {preset && <p>{t('Use a personal key only on a trusted device. Chat, transcription and speech may be billed separately.')}</p>}
        </fieldset>
      </section>}
      {voice && <section className="settings-card voice-settings">
        <h2>{t('Voice input and playback')}</h2>
        <div className="config-fields">
          <p>{t('Use voice input and read aloud to make calls.')} {t('Your microphone is used during calls. Voice services may charge separately.')}</p>
          {preset && <button type="button" className="config-button" disabled={value.speech?.input === 'shared' && value.speech.output === 'shared'}
            onClick={() => update({ speech: { ...value.speech!, input: 'shared', output: 'shared' } })}>
            {value.speech?.input === 'shared' && value.speech.output === 'shared'
              ? t('Chat and voice share the {provider} key', { provider: preset.name })
              : t('Use one {provider} key for chat and voice', { provider: preset.name })}
          </button>}
        </div>
        <SpeechSettingsFields value={value.speech!} provider={value.provider} onChange={speech => update({ speech })} />
      </section>}
      {section === 'model' && preset?.images && images && <details className="config-disclosure settings-card">
        <summary>{t('Image generation')}</summary>
        <div className="config-fields">
          <label className="voice-option">
            <input type="checkbox" checked={images.enabled} onChange={e => updateImages({ enabled: e.target.checked })} />
            {t('Generate images with the same {provider} API key', { provider: preset.name })}
          </label>
          <p>{t('Ask for an image in chat. Your chat model needs tool support. Up to one image per reply, billed separately. Testing the model skips generation.')}</p>
          {images.enabled && <>
            <label>{t('Image model')}
              <select value={images.model} onChange={e => updateImages({ model: e.target.value, quality: 'auto' })}>
                {preset.images.models.map(id => <option key={id}>{id}</option>)}
              </select>
            </label>
            <label>{t('Aspect ratio')}
              <select value={images.ratio} onChange={e => updateImages({ ratio: e.target.value as ImageSettings['ratio'] })}>
                <option value="auto">{t('Follow the prompt')}</option>
                <option value="1:1">{t('Square · 1:1')}</option>
                <option value="3:2">{t('Landscape · 3:2')}</option>
                <option value="2:3">{t('Portrait · 2:3')}</option>
              </select>
            </label>
            {supportsImageQuality(images.model) && <label>{t('Image quality')}
              <select value={images.quality} onChange={e => updateImages({ quality: e.target.value as ImageSettings['quality'] })}>
                <option value="auto">{t('Auto')}</option>
                <option value="low">{t('Low')}</option>
                <option value="medium">{t('Medium')}</option>
                <option value="high">{t('High')}</option>
              </select>
            </label>}
          </>}
        </div>
      </details>}
      <div className="model-save">
        {message && <p className="config-message" role="status">{feedback(message)}</p>}
        {otherEdits && <p role="note">{t('Model and voice share a connection. Saving also applies your edits on the other page.')}</p>}
        {showConnection && <p>{t('The test sends a short message to the chat provider and may incur a charge.')}</p>}
        <div className="config-actions settings-save">
          {panel === 'connect' ? <>
            <button className="primary" type="submit" value="connect" aria-busy={pending !== null}>{pending ? t('Contacting model…') : t('Test and save')}</button>
            <button className="config-button" type="submit" value="save">{t('Save without testing')}</button>
          </> : <>
            <button className="primary" type="submit" value="save" aria-busy={pending === 'save'}>
              {pending === 'save' ? t('Saving…') : otherEdits ? t('Save model and voice') : t('Save settings')}
            </button>
            {showConnection && <button className="config-button" type="submit" value="test">{t('Test model')}</button>}
            {(edited.model || edited.voice) && <button className="config-button" type="button" onClick={() => {
              const { value, revision } = setting.record!
              setValue({ ...value, speech: speechPreferences(value, asr.record?.value) })
              baseline.current = revision
              setEdited({})
              setMessage('')
            }}>{t('Discard edits')}</button>}
          </>}
        </div>
      </div>
    </fieldset>
  </form>
}
