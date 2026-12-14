import { useState } from 'react'
import { useI18n } from '../i18n/useI18n'
import type { HistoryItem, Project } from '../chat/types'
import Icon from './Icon'
import UserAvatar from './UserAvatar'
import type { LocalUser } from '../chat/localUsers'

interface Props {
  user?: LocalUser
  onUser: () => void
  onSwitch: () => void
  mcpStatus?: string
  onMcp: () => void
  onWorks: () => void
  history: HistoryItem[]
  projects: Project[]
  project?: Project
  onProject: (id: string) => void
  onEditProject: (project?: Project) => void
  onSearch: () => void
  onMove: (item: HistoryItem) => void
  current: string
  settings: boolean
  savedChatsAvailable: boolean
  temporary: boolean
  onTemporary: () => void
  onNew: () => void
  onSelect: (id: string) => void
  onRemove: (chat: HistoryItem) => void
  onManage: () => void
  onSettings: () => void
  onCollapse: () => void
}

export function CompactSidebar({ user, onUser, onNew, onExpand, savedChatsAvailable, temporary, onSearch, onWorks,
  mcpStatus, onMcp, settings, onSettings }: Omit<Props, 'onCollapse'> & { onExpand: () => void }) {
  const { t } = useI18n()
  const create = temporary ? t('Back to saved chats') : t('New chat')
  return <nav className="compact-sidebar" aria-label={t('Workspace navigation')}>
    <button className="brand-mark" onClick={onExpand} title={t('Open sidebar')} aria-label={t('Open sidebar')}>
      <Icon name="cat" size={25} />
    </button>
    {savedChatsAvailable && <button className="icon-button rail-new" aria-label={create} title={create} onClick={onNew}>
      <Icon name="new" size={22} />
    </button>}
    {savedChatsAvailable && !temporary && <>
      <button className="icon-button" aria-label={t('Search chats')} title={t('Search chats') + ' · Ctrl/⌘ K'} onClick={onSearch}><Icon name="search" size={20} /></button>
      <button className="icon-button" aria-label={t('My works')} title={t('My works')} onClick={onWorks}><Icon name="collection" size={21} /></button>
      <button className="icon-button" aria-label={t('Projects')} title={t('Projects')} onClick={onExpand}><Icon name="folder" size={20} /></button>
    </>}
    <div className="rail-bottom">
      {mcpStatus && <button className="icon-button rail-warning" aria-label={mcpStatus} title={mcpStatus} onClick={onMcp}><Icon name="plug" size={20} /></button>}
      <button className="icon-button rail-settings" aria-label={t('Settings')} title={t('Settings')} onClick={onSettings} aria-current={settings ? 'page' : undefined}><Icon name="settings" size={20} /></button>
      {user && <button className="icon-button" aria-label={t('Manage local user')} title={user.name || t('Default user')} onClick={onUser}><UserAvatar src={user.avatar} size={31} /></button>}
    </div>
  </nav>
}

export default function ChatHistorySideBar({ user, onUser, onSwitch, projects, project, onProject, onEditProject, onSearch, onMove, mcpStatus, onMcp, onWorks, history, current, settings, savedChatsAvailable, temporary, onTemporary, onNew, onSelect, onRemove, onManage, onSettings, onCollapse }: Props) {
  const { t } = useI18n()
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const groups = new Map<string | undefined, HistoryItem[]>()
  for (const chat of history) {
    const items = groups.get(chat.projectId) ?? []
    items.push(chat)
    groups.set(chat.projectId, items)
  }
  const unfiled = groups.get(undefined) ?? []
  function chats(items: HistoryItem[]) {
    return <ul>{items.map(chat => (
      <li key={chat.id} className={chat.id === current && !settings ? 'selected' : ''}>
        <button className="history-link" onClick={() => onSelect(chat.id)} title={chat.name}
          aria-current={chat.id === current && !settings ? 'page' : undefined}>
          <Icon name="chat" size={15} /><span>{chat.name}</span>
        </button>
        {projects.length > 0 && <button className="icon-button remove-chat" title={t('Move chat')} aria-label={t('Move {name}', { name: chat.name })}
          onClick={() => onMove(chat)}><Icon name="move" size={15} /></button>}
        <button className="icon-button remove-chat" title={t('Delete Chat')} aria-label={t('Delete {name}', { name: chat.name })}
          onClick={() => onRemove(chat)}><Icon name="trash" size={15} /></button>
      </li>
    ))}</ul>
  }
  return (
    <aside className="sidebar" aria-label={t('Sidebar')}>
      <header className="brand-row">
        <span className="brand-mark"><Icon name="cat" size={23} /></span>
        <span className="wordmark">{t('Meowssenger')}</span>
        <button className="icon-button sidebar-collapse" onClick={onCollapse} title={t('Hide sidebar')} aria-label={t('Hide sidebar')}><Icon name="panel" size={16} /></button>
      </header>
      {savedChatsAvailable && <button className="new-chat" onClick={onNew}><Icon name="new" />{temporary ? t('Back to saved chats') : t('New chat')}</button>}
      {savedChatsAvailable && !temporary && <button className="temporary-link" onClick={onTemporary}><Icon name="lock" size={16} />{t('Temporary chat')}</button>}
      {savedChatsAvailable && !temporary && <section className="history-section" aria-label={t('Chat history')}>
        <button className="settings-link search-link" onClick={onSearch}><Icon name="search" size={16} />{t('Search chats')}</button>
        <button className="settings-link works-link" onClick={onWorks}><Icon name="collection" size={17} />{t('My works')}</button>
        <div className="history-heading">
          <h2>{t('Projects')}</h2>
          <button onClick={() => onEditProject()}><Icon name="new" size={15} />{t('New project')}</button>
        </div>
        {projects.map(folder => {
          const items = groups.get(folder.id) ?? []
          const active = project?.id === folder.id && !settings
          const open = expanded[folder.id] ?? active
          return <div key={folder.id} className="project-group">
            <div className={'project-row' + (active ? ' selected' : '')}>
              <button className="icon-button" aria-label={t('Toggle {name}', { name: folder.name })} aria-expanded={open}
                disabled={!items.length} onClick={() => setExpanded({ ...expanded, [folder.id]: !open })}><Icon name="right" size={13} /></button>
              <button className="history-link" title={folder.name} onClick={() => {
                setExpanded({ ...expanded, [folder.id]: true })
                onProject(folder.id)
              }}><Icon name="folder" size={16} /><span>{folder.name}</span><small>{items.length}</small></button>
              {active && <button className="icon-button" aria-label={t('New chat in {name}', { name: folder.name })}
                title={t('New chat in {name}', { name: folder.name })} onClick={() => onProject(folder.id)}><Icon name="new" size={16} /></button>}
              <button className="icon-button" aria-label={t('Edit {name}', { name: folder.name })} title={t('Project settings')}
                onClick={() => onEditProject(folder)}><Icon name="pen" size={14} /></button>
            </div>
            {open && !!items.length && chats(items)}
          </div>
        })}
        <div className="history-heading recent-heading">
          <h2>{t('Recent chats')}</h2>
          <button onClick={onManage} aria-label={t('Manage chats')}>{t('Manage')}</button>
        </div>
        {unfiled.length === 0 && <p className="history-empty"><Icon name="history" size={16} />{history.length ? t('No unfiled chats') : t('No conversations yet')}</p>}
        {chats(unfiled)}
      </section>}
      <footer className="side-footer">
        {user && <div className="local-user-row">
          <button className="settings-link" onClick={onUser} title={t('Local user')}><UserAvatar src={user.avatar} size={26} />
            <span>{user.name || t('Default user')}</span></button>
          <button className="icon-button" onClick={onSwitch} title={user.protected ? t('Lock and switch user') : t('Switch or create user')}
            aria-label={user.protected ? t('Lock and switch user') : t('Switch or create user')}><Icon name={user.protected ? 'lock' : 'right'} /></button>
        </div>}
        <button className={'settings-link' + (settings ? ' selected' : '')} onClick={onSettings}><Icon name="settings" />{t('Settings')}</button>
        {mcpStatus && <button className="connection" onClick={onMcp}><Icon name="plug" size={17} />
          <strong>{t('MCP connection')}</strong><span>{mcpStatus}</span>
        </button>}
      </footer>
    </aside>
  )
}
