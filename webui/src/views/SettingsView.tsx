import { useI18n } from '../i18n/useI18n'
import type { ReactNode } from 'react'
import type { useMcpStatus } from '../chat/mcp'
import { useSetting, type Setting } from '../chat/settings'
import ModelSettingsForm from './ModelSettingsForm'
import McpSettingsForm from './McpSettingsForm'
import PluginSettingsForm from './PluginSettingsForm'
import SystemPromptForm from '../components/SystemPromptForm'
import { plugins } from '../plugins'

export type SettingsTab = 'model' | 'prompts' | 'mcp' | 'tools'

export default function SettingsView({ mcp, model, tools, onTransfer, onManageUser, tab, setTab, appearance }: {
  tab: SettingsTab; setTab: (tab: SettingsTab) => void; appearance?: ReactNode
  onTransfer?: () => void; onManageUser?: () => void
  tools: Setting<'tools'>; model: Setting<'model'>; mcp: ReturnType<typeof useMcpStatus>
}) {
  const { t, feedback } = useI18n()
  const servers = useSetting('mcp')
  const prompts = useSetting('prompts')
  const current = { model, prompts, mcp: servers, tools }[tab]
  return <main className="settings-page">
    <div className="settings-heading">
      <h1>{t('Settings')}</h1>
      <div className="config-actions">
        {onManageUser && <button className="config-button" onClick={onManageUser}>{t('Manage local user')}</button>}
        {onTransfer && <button className="config-button" onClick={onTransfer}>{t('Copy or transfer settings')}</button>}
      </div>
    </div>
    {appearance}
    <nav className="settings-tabs" aria-label={t('Settings categories')}>
      <button aria-current={tab === 'model' ? 'page' : undefined} onClick={() => setTab('model')}>{t('Model API')}</button>
      <button aria-current={tab === 'prompts' ? 'page' : undefined} onClick={() => setTab('prompts')}>{t('System prompts')}</button>
      <button aria-current={tab === 'mcp' ? 'page' : undefined} onClick={() => setTab('mcp')}>{t('MCP servers')}</button>
      <button aria-current={tab === 'tools' ? 'page' : undefined} onClick={() => setTab('tools')}>{t('Other tools')}</button>
    </nav>
    <div hidden={tab !== 'model'}>
      {model.record && <ModelSettingsForm setting={model} />}
    </div>
    <div hidden={tab !== 'prompts'}>
      {prompts.record && <SystemPromptForm setting={prompts} />}
    </div>
    <section className="settings-card" hidden={tab !== 'mcp'}>
      <h2>{t('MCP servers')}</h2>
      {import.meta.env.VITE_SHOW_MCP_CORS_WARNING !== 'false' && <aside role="note" className="cors-notice">
        <strong>{t('Cross-origin access (CORS)')}</strong>
        <p>{t('Remote MCP servers must allow requests from {origin}. If the server rejects the browser’s OPTIONS preflight, the connection stops before the tool can run.', { origin: window.location.origin })}</p>
      </aside>}
      {servers.record && <McpSettingsForm setting={servers} mcp={mcp} />}
    </section>
    <div hidden={tab !== 'tools'}>
      {tools.record && plugins.map(plugin => <PluginSettingsForm key={plugin.id} plugin={plugin} setting={tools} />)}
    </div>
    {!current.record && !current.error && <p role="status">{t('Loading settings…')}</p>}
    {current.error && <p role="alert">{feedback(current.error)} <button className="config-button" onClick={current.reload}>{t('Retry')}</button></p>}
  </main>
}
