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
  onSettings: () => void
  onCollapse: () => void
}

export default function ChatHistorySideBar({ mcpStatus, history, current, settings, savedChatsAvailable, temporary, onTemporary, onNew, onSelect, onRemove, onSettings, onCollapse }: Props) {
  return (
    <aside className="sidebar" aria-label="Sidebar">
      <header className="brand-row">
        <span className="brand-mark"><Icon name="cat" size={23} /></span>
        <span className="wordmark">Meowssenger</span>
        <button className="icon-button sidebar-collapse" onClick={onCollapse} title="Hide sidebar" aria-label="Hide sidebar"><Icon name="panel" size={16} /></button>
      </header>
      {savedChatsAvailable && <button className="new-chat" onClick={onNew}><Icon name="new" />{temporary ? 'Back to saved chats' : 'New chat'}</button>}
      {savedChatsAvailable && !temporary && <button className="temporary-link" onClick={onTemporary}>Temporary chat</button>}
      {savedChatsAvailable && !temporary && <section className="history-section" aria-label="Chat history">
        <h2>Recent chats</h2>
        {history.length === 0 && <p className="history-empty"><Icon name="history" size={16} />No conversations yet</p>}
        <ul>{history.map(chat => (
          <li key={chat.id} className={chat.id === current && !settings ? 'selected' : ''}>
            <button className="history-link" onClick={() => onSelect(chat.id)} title={chat.name}
              aria-current={chat.id === current && !settings ? 'page' : undefined}>
              <Icon name="chat" size={15} /><span>{chat.name}</span>
            </button>
            <button className="icon-button remove-chat" title="Delete Chat" aria-label={`Delete ${chat.name}`}
              onClick={() => onRemove(chat)}><Icon name="trash" size={15} /></button>
          </li>
        ))}</ul>
      </section>}
      <footer className="side-footer">
        <button className={'settings-link' + (settings ? ' selected' : '')} onClick={onSettings}><Icon name="settings" />Settings</button>
        <div className="connection"><span className="connection-icon"><Icon name="plug" size={17} /></span>
          <div><strong>MCP connection</strong><span><i />{mcpStatus}</span></div>
        </div>
      </footer>
    </aside>
  )
}
