import { useI18n } from '../i18n/useI18n'
import type { HistoryItem } from '../chat/types'
import Icon from './Icon'

interface Props {
  mcpStatus: string
  history: HistoryItem[]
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

export default function ChatHistorySideBar({ mcpStatus, history, current, settings, savedChatsAvailable, temporary, onTemporary, onNew, onSelect, onRemove, onManage, onSettings, onCollapse }: Props) {
  const { t } = useI18n()
  return (
    <aside className="sidebar" aria-label={t('Sidebar')}>
      <header className="brand-row">
        <span className="brand-mark"><Icon name="cat" size={23} /></span>
        <span className="wordmark">{t('Meowssenger')}</span>
        <button className="icon-button sidebar-collapse" onClick={onCollapse} title={t('Hide sidebar')} aria-label={t('Hide sidebar')}><Icon name="panel" size={16} /></button>
      </header>
      {savedChatsAvailable && <button className="new-chat" onClick={onNew}><Icon name="new" />{temporary ? t('Back to saved chats') : t('New chat')}</button>}
      {savedChatsAvailable && !temporary && <button className="temporary-link" onClick={onTemporary}>{t('Temporary chat')}</button>}
      {savedChatsAvailable && !temporary && <section className="history-section" aria-label={t('Chat history')}>
        <div className="history-heading">
          <h2>{t('Recent chats')}</h2>
          <button onClick={onManage} aria-label={t('Manage chats')}>{t('Manage')}</button>
        </div>
        {history.length === 0 && <p className="history-empty"><Icon name="history" size={16} />{t('No conversations yet')}</p>}
        <ul>{history.map(chat => (
          <li key={chat.id} className={chat.id === current && !settings ? 'selected' : ''}>
            <button className="history-link" onClick={() => onSelect(chat.id)} title={chat.name}
              aria-current={chat.id === current && !settings ? 'page' : undefined}>
              <Icon name="chat" size={15} /><span>{chat.name}</span>
            </button>
            <button className="icon-button remove-chat" title={t('Delete Chat')} aria-label={t('Delete {name}', { name: chat.name })}
              onClick={() => onRemove(chat)}><Icon name="trash" size={15} /></button>
          </li>
        ))}</ul>
      </section>}
      <footer className="side-footer">
        <button className={'settings-link' + (settings ? ' selected' : '')} onClick={onSettings}><Icon name="settings" />{t('Settings')}</button>
        <div className="connection"><span className="connection-icon"><Icon name="plug" size={17} /></span>
          <div><strong>{t('MCP connection')}</strong><span><i />{mcpStatus}</span></div>
        </div>
      </footer>
    </aside>
  )
}
