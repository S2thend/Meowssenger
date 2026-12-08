import { useI18n } from '../i18n/useI18n'
import { useEffect, useRef, useState } from 'react'
import { validateMcp, type McpSettings, type ServerConfig, type Setting } from '../chat/settings'
import { discoverMcp, type useMcpStatus } from '../chat/mcp'
import { errorMessage } from '../chat/types'

type Transport = 'clock' | 'http' | 'sse'
type McpStatus = ReturnType<typeof useMcpStatus>
const format = (value: unknown) => JSON.stringify(value, null, 2)

function ServerEditor({ name, config, onApply, onCancel }: {
  name: string; config: ServerConfig; onApply: (name: string, config: ServerConfig) => void; onCancel: () => void
}) {
  const { t, feedback } = useI18n()
  const [label, setLabel] = useState(name)
  const [type, setType] = useState<Transport>(config.type === 'streamable-http' ? 'http' : config.type || 'http')
  const [address, setAddress] = useState(config.url || '')
  const [headers, setHeaders] = useState(format(config.headers || {}))
  const [error, setError] = useState('')
  return <form className="server-editor config-fields" onSubmit={e => {
    e.preventDefault()
    try {
      const next: ServerConfig = { type, enabled: config.enabled }
      if (type !== 'clock') {
        next.url = address.trim()
        next.headers = JSON.parse(headers || '{}')
      }
      onApply(label.trim(), next)
    } catch (cause) { setError(errorMessage(cause)) }
  }}>
    <label>{t('Server name')}<input value={label} required onChange={e => setLabel(e.target.value)} /></label>
    <label>{t('Transport')}<select value={type} onChange={e => setType(e.target.value as Transport)}>
      <option value="http">Streamable HTTP</option><option value="sse">SSE</option>
      <option value="clock">{t('Built-in clock')}</option>
    </select></label>
    {(type === 'http' || type === 'sse') && <>
      <label>{t('Server URL')}<input type="url" required value={address} placeholder="http://localhost:8000/mcp" onChange={e => setAddress(e.target.value)} /></label>
      <label>{t('Request headers (JSON)')}<textarea rows={2} value={headers} onChange={e => setHeaders(e.target.value)} /></label>
    </>}
    <div className="config-actions"><button className="primary" type="submit">{t('Apply to list')}</button>
      <button className="config-button" type="button" onClick={onCancel}>{t('Cancel')}</button></div>
    {error && <p role="alert">{feedback(error)}</p>}
  </form>
}

export default function McpSettingsForm({ setting, mcp }: { setting: Setting<'mcp'>; mcp: McpStatus }) {
  const { t, feedback } = useI18n()
  const [draft, setDraft] = useState(setting.record!.value)
  const [editor, setEditor] = useState<string | null>(null)
  const [raw, setRaw] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [results, setResults] = useState<McpStatus['servers'] | null>(null)
  const [busy, setBusy] = useState(false)
  const baseline = useRef(setting.record!.revision)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const editing = editor !== null || raw !== null
  function update(next: McpSettings) { validateMcp(next); setDraft(next); setResults(null); setMessage('Unsaved changes') }

  async function submit(test: boolean) {
    setBusy(true)
    setMessage(test ? 'Connecting to servers…' : 'Saving…')
    const controller = new AbortController()
    request.current = controller
    try {
      if (test) {
        const result = await discoverMcp(draft, controller.signal)
        setResults(result)
        setMessage(result.length ? 'Connection test complete.' : 'No enabled servers to test.')
      } else {
        const saved = await setting.save(draft, baseline.current)
        baseline.current = saved.revision
        setDraft(saved.value)
        setResults(null)
        mcp.refresh()
        setMessage(saved.temporary ? 'Saved for this tab only. Browser storage is unavailable.' : 'MCP servers saved.')
      }
    } catch (cause) { if (!controller.signal.aborted) setMessage(errorMessage(cause)) }
    finally { if (!controller.signal.aborted) setBusy(false) }
  }
  return <fieldset disabled={busy} className="config-fields">
    <p>{t('Connect a browser-accessible MCP endpoint over HTTP or SSE. The built-in clock runs in this tab.')}</p>
    <ul className="server-list">{Object.entries(draft.mcpServers).map(([name, cfg]) => {
      const live = (results || mcp.servers).find(server => server.name === name)
      const saved = JSON.stringify(setting.record!.value.mcpServers[name]) === JSON.stringify(cfg)
      const status = (results || saved) && live
      return <li key={name}><div><strong>{name}</strong><p>
        {cfg.enabled === false ? t('Disabled') : status ? (status.error && feedback(status.error)) || status.tools.join(', ') || t('Connected · no tools') : t('Untested')}
      </p></div>
        <div className="server-controls">
          <label><input type="checkbox" checked={cfg.enabled !== false} disabled={editing} aria-label={t('Enable {name}', { name })}
            onChange={e => update({ mcpServers: { ...draft.mcpServers, [name]: { ...cfg, enabled: e.target.checked } } })} /> {t('Enabled')}</label>
          <button type="button" disabled={editing} onClick={() => setEditor(name)}>{t('Edit')}</button>
          <button type="button" disabled={editing} onClick={() => {
            const remaining = { ...draft.mcpServers }; delete remaining[name]; update({ mcpServers: remaining })
          }}>{t('Remove')}</button>
        </div>
      </li>
    })}</ul>
    {!Object.keys(draft.mcpServers).length && <p>{t('No MCP servers configured.')}</p>}
    {!editing && <div className="config-actions">
      <button className="config-button" onClick={() => setEditor('')}>{t('Add server')}</button>
      <button className="config-button" onClick={() => setRaw(format(draft))}>{t('Edit JSON')}</button>
    </div>}
    {editor !== null && <ServerEditor key={editor} name={editor} config={editor ? draft.mcpServers[editor] : {}} onCancel={() => setEditor(null)}
      onApply={(name, cfg) => {
        if (!name || (name !== editor && Object.hasOwn(draft.mcpServers, name))) throw new Error('Enter a unique server name')
        const servers = { ...draft.mcpServers }
        if (editor && editor !== name) delete servers[editor]
        update({ mcpServers: { ...servers, [name]: cfg } })
        setEditor(null)
      }} />}
    {raw !== null && <div className="server-editor config-fields">
      <label>{t('Server configuration (JSON)')}<textarea spellCheck={false} rows={9} value={raw} onChange={e => setRaw(e.target.value)} /></label>
      <div className="config-actions"><button className="config-button" onClick={() => {
        try {
          const next = JSON.parse(raw)
          if (!next?.mcpServers || typeof next.mcpServers !== 'object' || Array.isArray(next.mcpServers) ||
              Object.entries(next.mcpServers).some(([key,v]) => !key.trim() || !v || typeof v !== 'object' || Array.isArray(v))) {
            throw new Error('Enter a mcpServers object containing named server configurations')
          }
          update({ mcpServers: next.mcpServers }); setRaw(null)
        } catch (cause) { setMessage(errorMessage(cause)) }
      }}>{t('Apply JSON')}</button><button className="config-button" onClick={() => setRaw(null)}>{t('Cancel')}</button></div>
    </div>}
    <div className="config-actions">
      <button className="primary" disabled={editing} onClick={() => void submit(false)}>{t('Save servers')}</button>
      <button className="config-button" disabled={editing} onClick={() => void submit(true)}>{t('Test connections')}</button>
    </div>
    {(message || mcp.error) && <p role="status">{feedback(message || mcp.error)}</p>}
  </fieldset>
}
