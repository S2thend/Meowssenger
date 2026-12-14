import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { useI18n } from '../i18n/useI18n'
import type { useMcpStatus } from '../chat/mcp'
import { useSetting, type Setting } from '../chat/settings'
import ModelSettingsForm from './ModelSettingsForm'
import McpSettingsForm from './McpSettingsForm'
import PluginSettingsForm from './PluginSettingsForm'
import SystemPromptForm from '../components/SystemPromptForm'
import Icon from '../components/Icon'
import { AssistanceToggle } from '../components/SettingsAssistance'
import { plugins } from '../plugins'

const categories = {
  prompts: ['cat', 'Cats and conversation'],
  model: ['chip', 'Models and tools'],
  voice: ['volume', 'Voice and read aloud'],
  appearance: ['sun', 'Appearance and profile'],
  privacy: ['lock', 'Data and privacy'],
} as const
type Category = keyof typeof categories
export type SettingsTab = Category | 'mcp'

export default function SettingsView({ mcp, model, tools, onTransfer, onManageUser, onManageChats, onTemporary, tab, setTab, appearance, assistance }: {
  assistance: boolean
  tab: SettingsTab; setTab: (tab: SettingsTab) => void; appearance: ReactNode
  onTransfer?: () => void; onManageUser?: () => void; onManageChats?: () => void; onTemporary?: () => void
  tools: Setting<'tools'>; model: Setting<'model'>; mcp: ReturnType<typeof useMcpStatus>
}) {
  const { t, feedback } = useI18n()
  const servers = useSetting('mcp')
  const prompts = useSetting('prompts')
  const page = useRef<HTMLElement>(null)
  const mcpSection = useRef<HTMLDetailsElement>(null)
  const category = tab === 'mcp' ? 'model' : tab
  const tabs = Object.keys(categories) as Category[]
  useLayoutEffect(() => {
    if (page.current) page.current.scrollTop = 0
    if (tab === 'mcp' && mcpSection.current) {
      mcpSection.current.open = true
      mcpSection.current.scrollIntoView({ block: 'start' })
    }
  }, [tab])

  function status(setting: { record: unknown; error: string; reload: () => void }) {
    if (setting.record) return null
    return setting.error ? <p role="alert">{feedback(setting.error)} <button className="config-button" onClick={setting.reload}>{t('Retry')}</button></p>
      : <p role="status">{t('Loading settings…')}</p>
  }
  function pluginForms(...ids: string[]) {
    return tools.record && plugins.filter(plugin => ids.includes(plugin.id)).map(plugin =>
      <PluginSettingsForm key={plugin.id} plugin={plugin} setting={tools} />)
  }
  return <main className="settings-page" ref={page}>
    <div className="settings-layout">
      <nav className="settings-tabs" aria-label={t('Settings categories')}>
        {tabs.map(id => <button key={id} aria-current={category === id ? 'page' : undefined} onClick={() => setTab(id)}>
          <Icon name={categories[id][0]} size={18} />{t(categories[id][1])}
        </button>)}
        <select aria-label={t('Settings categories')} value={category} onChange={e => setTab(e.target.value as Category)}>
          {tabs.map(id => <option key={id} value={id}>{t(categories[id][1])}</option>)}
        </select>
      </nav>
      <div className="settings-content">
        <h1>{t(categories[category][1])}</h1>
        <div hidden={category !== 'prompts'}>
          <section className="settings-card"><AssistanceToggle enabled={assistance} /></section>
          {status(prompts)}
          {prompts.record && <SystemPromptForm setting={prompts} />}
          {status(tools)}
          {pluginForms('autoSuggest')}
        </div>
        <div hidden={category !== 'model' && category !== 'voice'}>
          {status(model)}
          {model.record && <ModelSettingsForm setting={model} section={category === 'voice' ? 'voice' : 'model'} />}
        </div>
        <div hidden={category !== 'model'}>
          <details className="config-disclosure settings-card">
            <summary>{t('Maps and routes')}</summary>
            {status(tools)}
            {pluginForms('amap', 'world')}
          </details>
          <details className="config-disclosure settings-card mcp-settings" ref={mcpSection}>
            <summary>{t('MCP servers')}<span>{mcp.label}</span></summary>
            {import.meta.env.VITE_SHOW_MCP_CORS_WARNING !== 'false' && <aside role="note" className="cors-notice">
              <strong>{t('Cross-origin access (CORS)')}</strong>
              <p>{t('Remote MCP servers must allow requests from {origin}. If the server rejects the browser’s OPTIONS preflight, the connection stops before the tool can run.', { origin: window.location.origin })}</p>
            </aside>}
            {status(servers)}
            {servers.record && <McpSettingsForm setting={servers} mcp={mcp} />}
          </details>
        </div>
        <div hidden={category !== 'appearance'}>
          <section className="settings-card">
            <h2>{t('Language and theme')}</h2>
            {appearance}
          </section>
          {onManageUser && <section className="settings-card">
            <h2>{t('Local user')}</h2>
            <p>{t('Each local user has separate chats, projects, API keys and settings on this device.')}</p>
            <button className="config-button" onClick={onManageUser}>{t('Manage local user')}</button>
          </section>}
        </div>
        <div hidden={category !== 'privacy'}>
          <section className="settings-card">
            <h2>{t('Chats and backups')}</h2>
            <p>{t('Temporary chats stay in this tab. Export a copy before leaving to keep one.')}</p>
            <div className="config-actions">
              {onManageChats && <button className="config-button" onClick={onManageChats}>{t('Manage chats')}</button>}
              {onTemporary && <button className="config-button" onClick={onTemporary}>{t('Temporary chat')}</button>}
              {onTransfer && <button className="config-button" onClick={onTransfer}>{t('Copy or transfer settings')}</button>}
            </div>
          </section>
          {status(tools)}
          {pluginForms('history', 'location')}
        </div>
      </div>
    </div>
  </main>
}
