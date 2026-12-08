import { useI18n } from '../i18n/useI18n'
import { useState } from 'react'
import type { useMcpStatus } from '../chat/mcp'
import { useSetting, type Setting } from '../chat/settings'
import ModelSettingsForm from './ModelSettingsForm'
import McpSettingsForm from './McpSettingsForm'

export default function SettingsView({ mcp, model }: { mcp: ReturnType<typeof useMcpStatus>; model: Setting<'model'> }) {
  const { t, feedback } = useI18n()
  const servers = useSetting('mcp')
  const [tab, setTab] = useState<'model' | 'mcp'>('model')
  const current = tab === 'model' ? model : servers
  return <main className="settings-page">
    <h1>{t('Settings')}</h1>
    <nav className="settings-tabs" aria-label={t('Connection settings')}>
      <button aria-current={tab === 'model' ? 'page' : undefined} onClick={() => setTab('model')}>{t('Model API')}</button>
      <button aria-current={tab === 'mcp' ? 'page' : undefined} onClick={() => setTab('mcp')}>{t('MCP servers')}</button>
    </nav>
    <div hidden={tab !== 'model'}>
      {model.record && <ModelSettingsForm setting={model} />}
    </div>
    <section className="settings-card" hidden={tab !== 'mcp'}>
      <h2>{t('MCP servers')}</h2>
      {servers.record && <McpSettingsForm setting={servers} mcp={mcp} />}
    </section>
    {!current.record && !current.error && <p role="status">{t('Loading settings…')}</p>}
    {current.error && <p role="alert">{feedback(current.error)} <button className="config-button" onClick={current.reload}>{t('Retry')}</button></p>}
  </main>
}
