import { useI18n } from '../i18n/useI18n'
import type { LanguagePreference } from '../i18n/messages'
import Icon from './Icon'

interface Props {
  title: string
  modelId?: string
  onModel: () => void
  busy: boolean
  project?: string
  onProject: () => void
  onNew?: () => void
  settings: boolean
  onSidebar: () => void
  onWorkspace: () => void
  collapsed: boolean
}

export default function AppTopNavBar({ project, onProject, title, settings, onNew, onSidebar, onWorkspace, collapsed, modelId, onModel, busy }: Props) {
  const { t } = useI18n()
  return (
    <header className="topbar">
      <nav className="breadcrumbs" aria-label={t('Breadcrumb')}>
        <button className={'icon-button menu-button' + (collapsed ? ' visible' : '')} aria-label={t('Open sidebar')} title={t('Open sidebar')} onClick={onSidebar}><Icon name="panel" /></button>
        {settings ? <button className="back-link" onClick={onWorkspace}><Icon name="back" size={16} />{t('Back to chat')}</button>
          : project ? <button className="workspace-link" onClick={onWorkspace}>{t('Workspace')}</button>
          : null}
        {(settings || project) && <span className="slash">/</span>}
        {project && <><button className="project-crumb" onClick={onProject} title={project}>{project}</button><span className="slash">/</span></>}
        <span className="current-page" title={title}>{title}</span>
      </nav>
      <div className="topbar-controls">
        {modelId && <button type="button" className="model-label" title={t('Switch model') + ' · ' + modelId}
          aria-label={t('Switch model') + ' · ' + modelId} disabled={busy} onClick={onModel} aria-haspopup="dialog">
          <Icon name="chip" size={18} /><span>{modelId}</span><Icon name="down" size={14} />
        </button>}
        {onNew && <button className="icon-button mobile-new" aria-label={t('New chat')} onClick={onNew}><Icon name="new" size={21} /></button>}
      </div>
    </header>
  )
}

export function Appearance({ dark, onTheme }: { dark: boolean; onTheme: () => void }) {
  const { t, preference, setPreference } = useI18n()
  return <div className="appearance">
    <label>{t('Interface language')}
      <select className="language-picker" aria-label={t('Interface language')} title={t('Interface language')}
        value={preference} onChange={event => setPreference(event.target.value as LanguagePreference)}>
        <option value="system">{t('System default')}</option>
        <option value="en" lang="en">English</option>
        <option value="zh-CN" lang="zh-CN">简体中文</option>
      </select>
    </label>
    <button className="config-button theme-switch" aria-label={dark ? t('Use light theme') : t('Use dark theme')} title={dark ? t('Use light theme') : t('Use dark theme')} onClick={onTheme}>
      <Icon name={dark ? 'sun' : 'moon'} size={17} />{dark ? t('Use light theme') : t('Use dark theme')}
    </button>
  </div>
}
