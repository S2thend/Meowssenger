import Icon from './Icon'

interface Props {
  title: string
  dark: boolean
  onTheme: () => void
  onSidebar: () => void
  onWorkspace: () => void
  collapsed: boolean
}

export default function AppTopNavBar({ title, dark, onTheme, onSidebar, onWorkspace, collapsed }: Props) {
  return (
    <header className="topbar">
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <button className={'icon-button menu-button' + (collapsed ? ' visible' : '')} aria-label="Open sidebar" title="Open sidebar" onClick={onSidebar}><Icon name="panel" /></button>
        <button className="workspace-link" onClick={onWorkspace}>Workspace</button><span className="slash">/</span>
        <span className="current-page" title={title}>{title}</span>
      </nav>
      <button className="icon-button theme-switch" aria-label={dark ? 'Use light theme' : 'Use dark theme'} title={dark ? 'Use light theme' : 'Use dark theme'} onClick={onTheme}>
        <Icon name={dark ? 'sun' : 'moon'} size={17} />
      </button>
    </header>
  )
}
