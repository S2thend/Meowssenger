import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { testModel } from '../chat/completions'
import { readPreference, writePreferences, type PreferenceGuard } from '../chat/localUsers'
import { imagePreferences, providers, providerPreset, speechModel, voiceFor, type ProviderId } from '../chat/providers'
import { saveSetting, speechPreferences, useSetting, validateModel, validateModelPreferences, type Setting } from '../chat/settings'
import { checkSettingsGrant } from '../chat/settingsAccess'
import { assistedConnection, canReuseKey, voiceDraft } from '../chat/settingsDrafts'
import { promptOptions } from '../chat/systemPrompts'
import { errorMessage } from '../chat/types'
import type { LiveInteraction } from '../chat/useChat'
import { useI18n } from '../i18n/useI18n'
import type { LanguagePreference } from '../i18n/messages'
import type { SettingsTab } from '../views/SettingsView'
import Icon from './Icon'
import InterruptOptionsFields from './InterruptOptions'
import Modal from './Modal'

const sections = {
  voice: ['volume', 'Voice and read aloud', 'voice'],
  model: ['chip', 'Switch model', 'model'],
  cats: ['cat', 'Cats and conversation', 'prompts'],
  appearance: ['sun', 'Language and theme', 'appearance'],
  images: ['image', 'Image generation', 'model'],
  tools: ['idea', 'Auto-suggest', 'prompts'],
} as const

type Props = {
  interaction: LiveInteraction
  onClose: (status: string) => void
  onSettings: (tab: SettingsTab) => void
}
type ConnectionProps = Props & { record: NonNullable<Setting<'model'>['record']> }
type Apply = (guard: PreferenceGuard, signal: AbortSignal) => Promise<boolean>

function Confirmation({ interaction, onClose, children, apply, test = false, success = 'Settings saved.' }: Props & {
  children: ReactNode; apply?: Apply; test?: boolean; success?: string
}) {
  const { t, feedback } = useI18n()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const running = useRef<AbortController | null>(null)
  useEffect(() => () => running.current?.abort(), [])
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!apply || running.current) return
    const controller = new AbortController()
    running.current = controller
    setPending(true)
    setError('')
    try {
      const temporary = await apply(checkSettingsGrant(interaction.grant), controller.signal)
      if (!controller.signal.aborted) onClose(temporary ? 'Saved for this tab only. Browser storage is unavailable.' : success)
    } catch (cause) {
      if (!controller.signal.aborted) setError(feedback(errorMessage(cause)))
    } finally {
      running.current = null
      if (!controller.signal.aborted) setPending(false)
    }
  }
  return <form className="confirm-settings" onSubmit={submit}>
    <fieldset className="config-fields" disabled={pending}>
      {children}
      {error && <p role="alert">{error}</p>}
      <div className="config-actions">
        {apply && <button className="primary" type="submit" aria-busy={pending}>
          {pending ? test ? t('Contacting model…') : t('Saving…') : test ? t('Test and save') : t('Confirm changes')}
        </button>}
        <button type="button" className="config-button" onClick={() => onClose('No settings changed.')}>{t('Cancel')}</button>
      </div>
    </fieldset>
  </form>
}

function Manual(props: Props & { reason: string }) {
  const { t } = useI18n()
  return <Confirmation {...props}>
    <p>{props.reason}</p>
    <button type="button" className="config-button" onClick={() => props.onSettings(sections[props.interaction.request.section][2])}>
      {t('Open settings')}
    </button>
  </Confirmation>
}

function Voice(props: ConnectionProps) {
  const { t } = useI18n()
  const { value, revision } = props.record
  const legacy = useSetting('asr')
  const preset = providerPreset(value.provider)
  const suggestion = props.interaction.request.suggestions
  const [speech, setSpeech] = useState(() => value.provider &&
    voiceDraft(speechPreferences(value, legacy.record?.value), value.provider, suggestion))
  if (!speech || !preset || !value.apiKey || !legacy.record) return <Manual {...props}
    reason={t('Use voice settings to review a separate service or custom connection.')} />
  const reader = speechModel(preset, speech.sharedTtsModel)
  const deepSeek = reader.transport === 'deepseek'
  return <Confirmation {...props} apply={async guard => (await saveSetting('model', { ...value, speech }, revision, guard)).temporary}
    success={speech.input === 'shared' && speech.output === 'shared' ? 'Call settings saved. Tap the phone to start a call.' : undefined}>
    <p>{t('Enabled voice services use your {provider} chat key. Audio or text goes to that provider and may cost extra.', { provider: preset.name })}</p>
    <div className="voice-pair config-fields">
      <label className="voice-option">
        <input type="checkbox" checked={speech.input === 'shared'}
          onChange={e => setSpeech({ ...speech, input: e.target.checked ? 'shared' : 'off' })} />
        {t('Voice input')}
      </label>
      <label className="voice-option">
        <input type="checkbox" checked={speech.output === 'shared'}
          onChange={e => setSpeech({ ...speech, output: e.target.checked ? 'shared' : 'off', autoRead: e.target.checked && speech.autoRead })} />
        {t('Read aloud')}
      </label>
    </div>
    {speech.output === 'shared' && <>
      <label className="voice-choice">{t('Voice')}
        <select value={voiceFor(reader, deepSeek ? speech.voice : speech.sharedVoice)}
          onChange={e => setSpeech(deepSeek ? { ...speech, voice: e.target.value as 'stella' | 'tide' } : { ...speech, sharedVoice: e.target.value })}>
          {reader.voices.map(name => <option key={name} value={name}>{name[0].toUpperCase() + name.slice(1)}</option>)}
        </select>
      </label>
      {suggestion?.voice && !reader.voices.includes(suggestion.voice) && <p>{t('The suggested voice is unavailable. Choose one from the list.')}</p>}
      <label className="voice-option"><input type="checkbox" checked={speech.autoRead}
        onChange={e => setSpeech({ ...speech, autoRead: e.target.checked })} />{t('Automatically read replies aloud')}</label>
      <p>{reader.transport === 'realtime' ? t('Realtime streams AI-generated speech and may paraphrase the reply.') : t('Speech is AI-generated.')}</p>
    </>}
    {speech.input === 'shared' && speech.output === 'shared' && <details className="config-disclosure">
      <summary>{t('Smart interruption (experimental)')}</summary>
      <InterruptOptionsFields value={speech} change={(key, enabled) => setSpeech({ ...speech, [key]: enabled })} />
    </details>}
  </Confirmation>
}

function Images(props: ConnectionProps) {
  const { t } = useI18n()
  const { value, revision } = props.record
  const preset = providerPreset(value.provider)
  const [image, setImage] = useState(() => {
    const initial = preset && imagePreferences(preset, value.imageGeneration)
    if (initial) return { ...initial, enabled: props.interaction.request.suggestions?.enabled ?? initial.enabled }
  })
  if (!image || !preset?.images || !value.apiKey) return <Manual {...props}
    reason={t('The current connection has no built-in image service. Choose a supported model provider in settings.')} />
  return <Confirmation {...props} apply={async guard =>
    (await saveSetting('model', { ...value, imageGeneration: image }, revision, guard)).temporary}>
    <label className="voice-option"><input type="checkbox" checked={image.enabled}
      onChange={e => setImage({ ...image, enabled: e.target.checked })} />
      {t('Generate images with the same {provider} API key', { provider: preset.name })}
    </label>
    {image.enabled && <label>{t('Image model')}<select value={image.model}
      onChange={e => setImage({ ...image, model: e.target.value, quality: 'auto' })}>
      {preset.images.models.map(id => <option key={id}>{id}</option>)}
    </select></label>}
    <p>{t('Ask for an image in chat. Your chat model needs tool support. Up to one image per reply, billed separately. Testing the model skips generation.')}</p>
  </Confirmation>
}

function Model(props: ConnectionProps) {
  const { t } = useI18n()
  const { value, revision } = props.record
  const [open, setOpen] = useState(false)
  const [provider, setProvider] = useState<ProviderId>(props.interaction.request.suggestions?.provider ?? value.provider ?? 'deepseek-official')
  const [id, setId] = useState(() => value.provider === provider ? value.id : providers[provider].model)
  const [key, setKey] = useState('')
  const providerInfo = providers[provider]
  const saved = canReuseKey(value, provider)
  const apply: Apply = async (guard, signal) => {
    if (readPreference('meow-settings-v1-model') !== revision) throw new Error('Settings changed in another tab. Reload before saving.')
    const next = assistedConnection(value, provider, id, key)
    validateModel(next)
    validateModelPreferences(next)
    try { await testModel(next, signal) }
    catch { throw new Error('Connection failed. Check the provider, key and network, then try again.') }
    signal.throwIfAborted()
    return (await saveSetting('model', next, revision, guard)).temporary
  }
  return <>
    <p>{t('Review the {provider} connection in a local window. Never send a key in chat.', { provider: providerInfo.name })}</p>
    <div className="config-actions">
      <button type="button" className="primary" aria-haspopup="dialog" onClick={() => setOpen(true)}>{t('Review connection')}</button>
      <button type="button" className="config-button" onClick={() => props.onClose('No settings changed.')}>{t('Cancel')}</button>
    </div>
    {open && <Modal className="assisted-connection" title={t('Switch model')} onClose={() => { setOpen(false); setKey('') }}>
      <div className="sheet-body">
        <Confirmation {...props} apply={apply} test>
          <label>{t('API provider')}
            <select value={provider} onChange={e => {
              const next = e.target.value as ProviderId
              setProvider(next)
              setKey('')
              setId(value.provider === next ? value.id : providers[next].model)
            }}>
              {(Object.keys(providers) as ProviderId[]).map(id => <option key={id} value={id}>{providers[id].name}</option>)}
            </select>
          </label>
          <p className="connection-destination"><Icon name="lock" size={14} />{providerInfo.baseUrl}</p>
          <label>{t('Model ID')}<input value={id} required autoComplete="off" spellCheck={false} onChange={e => setId(e.target.value)} /></label>
          <label>{t('API key')}<input type="password" value={key} autoComplete="new-password" spellCheck={false}
            required={!saved} onChange={e => setKey(e.target.value)} placeholder={saved ? t('Leave blank to keep the saved key') : t('{provider} API key', { provider: providerInfo.name })} />
          </label>
          <p>{t('Switching models affects all chats for this user.')} {t('The test sends a short message to the chat provider and may incur a charge.')}</p>
          {provider !== value.provider && <p>{t('Shared voice follows the new provider. Image generation will be turned off.')}</p>}
        </Confirmation>
      </div>
    </Modal>}
  </>
}

function Cats(props: Props) {
  const { t, locale, feedback } = useI18n()
  const setting = useSetting('prompts')
  const [initial] = useState(setting.record)
  const [cat, setCat] = useState(props.interaction.request.suggestions?.defaultCat ?? initial?.value.activeId)
  const [extra, setExtra] = useState(initial?.value.additionalInstructions ?? '')
  if (!initial || !cat) return <Manual {...props} reason={feedback(setting.error)} />
  return <Confirmation {...props} apply={async guard => (await saveSetting('prompts',
    { ...initial.value, activeId: cat, additionalInstructions: extra }, initial.revision, guard)).temporary}>
    <label>{t('Default cat')}<select value={cat} onChange={e => setCat(e.target.value)}>
      {promptOptions(initial.value, locale).map(option => <option key={option.id} value={option.id}>{option.name} · {option.trait}</option>)}
    </select></label>
    <p>{t('The default applies to new chats. Existing chats keep their current cat.')}</p>
    <label>{t('Additional instructions')}<textarea rows={3} value={extra} onChange={e => setExtra(e.target.value)}
      placeholder={t('For example, reply in Chinese and lead with the conclusion.')} /></label>
    <p>{t('Optional preferences for all cats in this account, including voice calls. Leave blank to remove. Sent to your chat provider.')}</p>
  </Confirmation>
}

function Tools(props: Props) {
  const { t, feedback } = useI18n()
  const setting = useSetting('tools')
  const [initial] = useState(setting.record)
  const [enabled, setEnabled] = useState(props.interaction.request.suggestions?.autoSuggest ?? initial?.value.autoSuggest.enabled ?? false)
  if (!initial) return <Manual {...props} reason={feedback(setting.error)} />
  return <Confirmation {...props} apply={async guard => (await saveSetting('tools',
    { ...initial.value, autoSuggest: { ...initial.value.autoSuggest, enabled } }, initial.revision, guard)).temporary}>
    <label className="voice-option"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} />{t('Enable auto-suggest')}</label>
    <p>{t('After the second exchange, use a separate model request after each reply to suggest what to say next. The recap and suggestion appear only in the composer.')}</p>
  </Confirmation>
}

function Appearance(props: Props) {
  const { t, preference } = useI18n()
  const suggested = props.interaction.request.suggestions
  const [initial] = useState(() => ({ theme: readPreference('meow-theme'), language: readPreference('meow-language') }))
  const [theme, setTheme] = useState(suggested?.theme ?? (initial.theme === 'dark' ? 'dark' : 'light'))
  const [language, setLanguage] = useState<LanguagePreference>(suggested?.language ?? preference)
  return <Confirmation {...props} apply={guard => writePreferences([
    { name: 'meow-theme', value: theme, expected: initial.theme },
    { name: 'meow-language', value: language, expected: initial.language },
  ], guard)}>
    <label>{t('Theme')}
      <select value={theme} onChange={e => setTheme(e.target.value as typeof theme)}>
        <option value="light">{t('Light')}</option>
        <option value="dark">{t('Dark')}</option>
      </select>
    </label>
    <label>{t('Interface language')}
      <select value={language} onChange={e => setLanguage(e.target.value as LanguagePreference)}>
        <option value="system">{t('System default')}</option>
        <option value="en" lang="en">English</option>
        <option value="zh-CN" lang="zh-CN">简体中文</option>
      </select>
    </label>
  </Confirmation>
}

function Controls(props: Props) {
  const { feedback } = useI18n()
  const { section } = props.interaction.request
  const model = useSetting('model')
  const [record] = useState(model.record)
  if (section === 'cats') return <Cats {...props} />
  if (section === 'appearance') return <Appearance {...props} />
  if (section === 'tools') return <Tools {...props} />
  if (!record) return <Manual {...props} reason={feedback(model.error)} />
  if (section === 'voice') return <Voice {...props} record={record} />
  if (section === 'images') return <Images {...props} record={record} />
  return <Model {...props} record={record} />
}

export default function SettingsCard(props: Props) {
  const { t } = useI18n()
  const [icon, title, tab] = sections[props.interaction.request.section]
  return <section className="settings-interaction" aria-label={t('Review settings')}>
    <header>
      <span><Icon name={icon} size={19} /></span>
      <div><small>{t('Local settings · Awaiting your approval')}</small><h3>{t(title)}</h3></div>
      <button className="icon-button" title={t('Open settings')} aria-label={t('Open settings')} onClick={() => props.onSettings(tab)}><Icon name="settings" /></button>
    </header>
    <Controls {...props} />
  </section>
}
