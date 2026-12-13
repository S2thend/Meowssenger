import { useI18n } from '../i18n/useI18n'
import type { LanguagePreference } from '../i18n/messages'
import Icon from './Icon'

interface Props {
  title: string
  project?: string
  onProject: () => void
  dark: boolean
  onTheme: () => void
  onSidebar: () => void
  onWorkspace: () => void
  collapsed: boolean
}

export default function AppTopNavBar({ project, onProject, title, dark, onTheme, onSidebar, onWorkspace, collapsed }: Props) {
  const { t, preference, setPreference } = useI18n()
  return (
    <header className="topbar">
      <nav className="breadcrumbs" aria-label={t('Breadcrumb')}>
        <button className={'icon-button menu-button' + (collapsed ? ' visible' : '')} aria-label={t('Open sidebar')} title={t('Open sidebar')} onClick={onSidebar}><Icon name="panel" /></button>
        <button className="workspace-link" onClick={onWorkspace}>{t('Workspace')}</button><span className="slash">/</span>
        {project && <><button className="project-crumb" onClick={onProject} title={project}>{project}</button><span className="slash">/</span></>}
        <span className="current-page" title={title}>{title}</span>
      </nav>
      <div className="topbar-controls">
        <select className="language-picker" aria-label={t('Interface language')} title={t('Interface language')}
          value={preference} onChange={event => setPreference(event.target.value as LanguagePreference)}>
          <option value="system">{t('System default')}</option>
          <option value="en" lang="en">English</option>
          <option value="zh-CN" lang="zh-CN">简体中文</option>
        </select>
        <button className="icon-button theme-switch" aria-label={dark ? t('Use light theme') : t('Use dark theme')} title={dark ? t('Use light theme') : t('Use dark theme')} onClick={onTheme}>
          <Icon name={dark ? 'sun' : 'moon'} size={17} />
        </button>
      </div>
    </header>
  )
}
