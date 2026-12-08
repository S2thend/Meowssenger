import { useState } from 'react'
import type { useMcpStatus } from '../chat/mcp'
import { useSetting, type Setting } from '../chat/settings'
import ModelSettingsForm from './ModelSettingsForm'
import McpSettingsForm from './McpSettingsForm'

export default function SettingsView({ mcp, model }: { mcp: ReturnType<typeof useMcpStatus>; model: Setting<'model'> }) {
  const servers = useSetting('mcp')
  const [tab, setTab] = useState<'model' | 'mcp'>('model')
  const current = tab === 'model' ? model : servers
  return <main className="settings-page">
    <h1>Settings</h1>
    <nav className="settings-tabs" aria-label="Connection settings">
      <button aria-current={tab === 'model' ? 'page' : undefined} onClick={() => setTab('model')}>Model API</button>
      <button aria-current={tab === 'mcp' ? 'page' : undefined} onClick={() => setTab('mcp')}>MCP servers</button>
    </nav>
    <section className="settings-card" hidden={tab !== 'model'}>
      <h2>Model API</h2>
      {model.record && <ModelSettingsForm setting={model} />}
    </section>
    <section className="settings-card" hidden={tab !== 'mcp'}>
      <h2>MCP servers</h2>
      {servers.record && <McpSettingsForm setting={servers} mcp={mcp} />}
    </section>
    {!current.record && !current.error && <p role="status">Loading settings…</p>}
    {current.error && <p role="alert">{current.error} <button className="config-button" onClick={current.reload}>Retry</button></p>}
  </main>
}
