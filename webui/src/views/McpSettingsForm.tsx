import { useI18n } from '../i18n/useI18n'
import { useEffect, useRef, useState } from 'react'
import { validateMcp, type McpSettings, type ServerConfig, type Setting } from '../chat/settings'
import type { useMcpStatus } from '../chat/mcp'
import { errorMessage } from '../chat/types'

type Transport = 'clock' | 'http' | 'sse'
type McpStatus = ReturnType<typeof useMcpStatus>
const format = (value: unknown) => JSON.stringify(value, null, 2)

function ServerEditor({ name, config, onApply, onCancel }: {
  name: string; config: ServerConfig; onApply: (name: string, config: ServerConfig) => Promise<void>; onCancel: () => void
}) {
  const { t, feedback } = useI18n()
  const [label, setLabel] = useState(name)
  const [type, setType] = useState<Transport>(config.type === 'streamable-http' ? 'http' : config.type || 'http')
  const [address, setAddress] = useState(config.url || '')
  const [headers, setHeaders] = useState(format(config.headers || {}))
  const [error, setError] = useState('')
  return <form className="server-editor config-fields" onSubmit={async e => {
    e.preventDefault()
    try {
      const next: ServerConfig = { type, enabled: config.enabled }
      if (type !== 'clock') {
        next.url = address.trim()
        next.headers = JSON.parse(headers || '{}')
      }
      await onApply(label.trim(), next)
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
    <div className="config-actions"><button className="primary" type="submit">{t('Save')}</button>
      <button className="config-button" type="button" onClick={onCancel}>{t('Cancel')}</button></div>
    {error && <p role="alert">{feedback(error)}</p>}
  </form>
}

export default function McpSettingsForm({ setting, mcp }: { setting: Setting<'mcp'>; mcp: McpStatus }) {
  const { t, feedback } = useI18n()
  const [snapshot, setSnapshot] = useState(setting.record!)
  const [editor, setEditor] = useState<string | null>(null)
  const [raw, setRaw] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [removal, setRemoval] = useState<{ names: string[]; next: McpSettings; revision: string | null } | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (removal) dialog.current?.showModal()
  }, [removal])
  const editing = editor !== null || raw !== null
  const record = editing ? snapshot : setting.record!
  const draft = record.value
  async function save(next: McpSettings, revision = record.revision) {
    const saved = await setting.save(next, revision)
    setMessage(saved.temporary ? 'Saved for this tab only. Browser storage is unavailable.' : 'MCP servers saved.')
    mcp.refresh()
  }
  async function changeServer(next: McpSettings) {
    try { await save(next) } catch (cause) { setMessage(errorMessage(cause)) }
  }
  async function saveServerList(next: McpSettings) {
    validateMcp(next)
    const names = Object.keys(draft.mcpServers).filter(name => !Object.prototype.hasOwnProperty.call(next.mcpServers, name))
    if (names.length) {
      setRemoval({ names, next, revision: record.revision })
      return
    }
    await save(next)
    setRaw(null)
  }
  function beginEdit() {
    setSnapshot(setting.record!)
    setMessage('')
  }
  return <fieldset className="config-fields">
    <p>{t('Connect a browser-accessible MCP endpoint over HTTP or SSE. The built-in clock runs in this tab.')}</p>
    <ul className="server-list">{Object.entries(draft.mcpServers).map(([name, cfg]) => {
      const status = mcp.servers.find(server => server.name === name)
      return <li key={name}><div><strong>{name}</strong><p>
        {cfg.enabled === false ? t('Disabled') : mcp.loading ? t('Checking…') : status ? (status.error && feedback(status.error)) || status.tools.join(', ') || t('Connected · no tools') : t('Untested')}
      </p></div>
        <div className="server-controls">
          <label><input type="checkbox" checked={cfg.enabled !== false} disabled={editing} aria-label={t('Enable {name}', { name })}
            onChange={e => changeServer({ mcpServers: { ...draft.mcpServers, [name]: { ...cfg, enabled: e.target.checked } } })} /> {t('Enabled')}</label>
          <button type="button" disabled={editing} onClick={() => { beginEdit(); setEditor(name) }}>{t('Edit')}</button>
          <button type="button" disabled={editing} onClick={async () => {
            const remaining = { ...draft.mcpServers }
            delete remaining[name]
            try { await saveServerList({ mcpServers: remaining }) } catch (cause) { setMessage(errorMessage(cause)) }
          }}>{t('Remove')}</button>
        </div>
      </li>
    })}</ul>
    {!Object.keys(draft.mcpServers).length && <p>{t('No MCP servers configured.')}</p>}
    {!editing && <div className="config-actions">
      <button className="config-button" onClick={() => { beginEdit(); setEditor('') }}>{t('Add server')}</button>
      <button className="config-button" onClick={() => { beginEdit(); setRaw(format(draft)) }}>{t('Edit JSON')}</button>
    </div>}
    {editor !== null && <ServerEditor key={editor} name={editor} config={editor ? draft.mcpServers[editor] : {}} onCancel={() => setEditor(null)}
      onApply={async (name, cfg) => {
        if (!name || (name !== editor && Object.prototype.hasOwnProperty.call(draft.mcpServers, name))) throw new Error('Enter a unique server name')
        const servers = { ...draft.mcpServers }
        if (editor && editor !== name) delete servers[editor]
        await save({ mcpServers: { ...servers, [name]: cfg } })
        setEditor(null)
      }} />}
    {raw !== null && <div className="server-editor config-fields">
      <label>{t('Server configuration (JSON)')}<textarea spellCheck={false} rows={9} value={raw} onChange={e => setRaw(e.target.value)} /></label>
      <div className="config-actions"><button className="config-button" onClick={async () => {
        try {
          const next = JSON.parse(raw)
          if (!next?.mcpServers || typeof next.mcpServers !== 'object' || Array.isArray(next.mcpServers) ||
              Object.entries(next.mcpServers).some(([key,v]) => !key.trim() || !v || typeof v !== 'object' || Array.isArray(v))) {
            throw new Error('Enter a mcpServers object containing named server configurations')
          }
          await saveServerList({ mcpServers: next.mcpServers })
        } catch (cause) { setMessage(errorMessage(cause)) }
      }}>{t('Save')}</button><button className="config-button" onClick={() => setRaw(null)}>{t('Cancel')}</button></div>
    </div>}
    <div className="config-actions">
      <button className="config-button" disabled={editing || mcp.loading} onClick={() => { setMessage(''); mcp.refresh() }}>{t('Test connections')}</button>
    </div>
    <dialog ref={dialog} className="leave-dialog" aria-labelledby="remove-mcp-title" aria-describedby="remove-mcp-description remove-mcp-names"
      onClose={() => setRemoval(null)}>
      <h2 id="remove-mcp-title">{t('Remove MCP services?')}</h2>
      <p id="remove-mcp-description">{t('This removes the listed services and their saved connection settings from this browser.')}</p>
      <ul id="remove-mcp-names" className="removal-list">{removal?.names.map(name => <li key={name}>{name}</li>)}</ul>
      <div className="leave-actions">
        <button type="button" autoFocus onClick={() => dialog.current?.close()}>{t('Cancel')}</button>
        <button type="button" className="delete-confirm" onClick={async () => {
          dialog.current?.close()
          if (!removal) return
          try { await save(removal.next, removal.revision); setRaw(null) } catch (cause) { setMessage(errorMessage(cause)) }
        }}>{t('Remove')}</button>
      </div>
    </dialog>
    {(message || mcp.error) && <p role="status">{feedback(message || mcp.error)}</p>}
  </fieldset>
}
