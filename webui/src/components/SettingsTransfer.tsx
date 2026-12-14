import { useState } from 'react'
import { useI18n } from '../i18n/useI18n'
import { exportSettings, maxTransferLength, previewSettings, readTransferText } from '../chat/settingsTransfer'
import type { LocalUser } from '../chat/localUsers'
import { errorMessage } from '../chat/types'

type Exported = Awaited<ReturnType<typeof exportSettings>>
type Preview = Awaited<ReturnType<typeof previewSettings>>

export default function SettingsTransfer({ user, onCopyUser, onClose, onImported }: {
  user: LocalUser; onCopyUser: () => void; onClose: () => void; onImported: () => void
}) {
  const { t, feedback } = useI18n()
  const [mode, setMode] = useState<'menu' | 'export' | 'import' | 'done'>('menu')
  const [bundle, setBundle] = useState<Exported>()
  const [copied, setCopied] = useState(false)
  const [text, setText] = useState('')
  const [code, setCode] = useState('')
  const [preview, setPreview] = useState<Preview>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const name = user.name || t('Default user')

  async function run(action: () => Promise<void>) {
    if (pending) return
    setError('')
    setPending(true)
    try { await action() }
    catch (cause) { setError(feedback(errorMessage(cause))) }
    finally { setPending(false) }
  }
  async function copy(value: string) {
    try { await navigator.clipboard.writeText(value); setCopied(true) }
    catch { setCopied(false) }
  }
  async function paste() {
    setMode('import')
    setPreview(undefined)
    setText('')
    let value: string
    try { value = await navigator.clipboard.readText() }
    catch { throw new Error('Clipboard access is unavailable. Paste the encrypted settings below.') }
    setText(readTransferText(value))
  }
  function back() {
    setError('')
    setBundle(undefined)
    setPreview(undefined)
    setCopied(false)
    setText('')
    setCode('')
    setMode('menu')
  }
  return <fieldset className="config-fields settings-transfer" disabled={pending}>
    {mode === 'menu' && <>
      <p>{t('Use the saved settings of {name}, including API keys, system prompts, voice, images, tools, MCP headers, language and theme.', { name })}</p>
      <p>{t('Chats, projects, profile details, passwords and hints stay with their user.')}</p>
      <button className="primary" onClick={onCopyUser}>{t('Create user with these settings')}</button>
      <p className="profile-note">{t('On this device, copy directly without using the clipboard. The two users can change settings independently.')}</p>
      <button className="config-button" onClick={() => run(async () => {
        const result = await exportSettings()
        setBundle(result)
        setMode('export')
        await copy(result.text)
      })}>{t('Export to clipboard')}</button>
      <button className="config-button" onClick={() => run(paste)}>{t('Import from clipboard')}</button>
      <button className="config-button" onClick={onClose}>{t('Close')}</button>
    </>}
    {mode === 'export' && bundle && <>
      <p role="status">{copied ? t('Encrypted settings copied.') : t('Copy the encrypted text below manually or try again.')}</p>
      <div className="transfer-code">
        <span>{t('Transfer code')}</span>
        <strong>{bundle.code}</strong>
      </div>
      <p>{t('Keep this code separate. Enter it when importing. Anyone with both the code and the text can use your API keys.')}</p>
      <p className="profile-note">{t('The code disappears when you close this view. It is not your login password.')}</p>
      {!copied && <label>{t('Encrypted settings')}<textarea readOnly rows={3} spellCheck={false} value={bundle.text}
        onFocus={event => event.currentTarget.select()} /></label>}
      <div className="config-actions">
        <button className="config-button" onClick={() => run(() => copy(bundle.text))}>{t('Copy again')}</button>
        <button className="primary" onClick={onClose}>{t('Done')}</button>
      </div>
    </>}
    {mode === 'import' && !preview && <>
      <label>{t('Encrypted settings')}
        <textarea value={text} autoComplete="off" spellCheck={false} maxLength={maxTransferLength} rows={3}
          placeholder={t('Paste the encrypted settings here.')} onChange={event => { setText(event.target.value); setError('') }} />
      </label>
      <label>{t('Transfer code')}<input autoComplete="off" spellCheck={false} autoCapitalize="characters"
        value={code} maxLength={32} placeholder="XXXX-XXXX-XXXX" onChange={event => { setCode(event.target.value); setError('') }} /></label>
      <div className="config-actions">
        <button className="config-button" onClick={back}>{t('Cancel')}</button>
        <button className="primary" disabled={!text.trim() || !code.trim()}
          onClick={() => run(async () => { setPreview(await previewSettings(text, code)); setCode(''); setText('') })}>{t('Preview import')}</button>
      </div>
    </>}
    {mode === 'import' && preview && <>
      <strong>{t('Import into {name}', { name })}</strong>
      {!preview.changed ? <p>{t('The saved settings already match.')}</p> : <>
        <p>{t('This replaces saved settings and unsaved edits, including keys, system prompts and tools. Chats, projects and profile stay unchanged.')}</p>
        {!!preview.endpoints.length && <div>
          <strong>{t('Configured service origins')}</strong>
          <ul className="transfer-origins">{preview.endpoints.map(origin => <li key={origin}>{origin}</li>)}</ul>
        </div>}
        <p>{t('History search')} · {preview.history ? t('Enabled') : t('Disabled')}<br />
          {t('Current location')} · {preview.location ? t('Enabled') : t('Disabled')}</p>
        <p>{t('Only import settings you trust. Enabled external MCP servers may connect immediately ({count}).', { count: preview.enabledServers })}</p>
        {!user.protected && <p className="transfer-warning">{t('This user has no password. Imported keys will be stored without encryption.')}</p>}
      </>}
      <div className="config-actions">
        <button className="config-button" onClick={back}>{t('Cancel')}</button>
        {preview.changed && <button className="primary" onClick={() => run(async () => {
          await preview.apply()
          setPreview(undefined)
          setMode('done')
          onImported()
        })}>{t('Replace settings')}</button>}
      </div>
    </>}
    {mode === 'done' && <>
      <p role="status">{t('Settings imported for {name}.', { name })}</p>
      <button className="primary" onClick={onClose}>{t('Done')}</button>
    </>}
    {pending && <p role="status">{t('Processing…')}</p>}
    {error && <p role="alert">{error}</p>}
  </fieldset>
}
