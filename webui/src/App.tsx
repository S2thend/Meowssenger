import { useEffect, useRef, useState } from 'react'
import './App.css'
import SettingsView from './views/SettingsView'
import ChatView from './views/ChatView'
import ChatHistorySideBar from './components/ChatHistorySideBar'
import AppTopNavBar from './components/AppTopNavBar'
import { useChat } from './chat/useChat'

import { useSetting } from './chat/settings'
import { useMcpStatus } from './chat/mcp'

export default function App() {
  const [dark, setDark] = useState(() => {
    try { return localStorage.getItem('meow-theme') === 'dark' } catch { return false }
  })
  const [settings, setSettings] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const drawer = useRef<HTMLDialogElement>(null)
  const leaveDialog = useRef<HTMLDialogElement>(null)
  const nextChatId = useRef<string | undefined>(undefined)
  const chat = useChat()
  const mcp = useMcpStatus()
  const model = useSetting('model')

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    try { localStorage.setItem('meow-theme', dark ? 'dark' : 'light') } catch { /* Theme still works without storage. */ }
  }, [dark])
  useEffect(() => {
    const dialog = drawer.current
    if (!drawerOpen || !dialog) return
    dialog.showModal()
    const desktop = window.matchMedia('(min-width: 761px)')
    const dismiss = () => { if (desktop.matches) dialog.close() }
    desktop.addEventListener('change', dismiss)
    return () => { desktop.removeEventListener('change', dismiss) }
  }, [drawerOpen])

  useEffect(() => {
    if (!chat.busy) return
    const warnOnLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warnOnLeave)
    return () => window.removeEventListener('beforeunload', warnOnLeave)
  }, [chat.busy])

  function closeDrawer() { drawer.current?.close() }
  function openChat(id?: string) {
    void chat.select(id)
    setSettings(false)
    closeDrawer()
  }
  function requestChat(id?: string) {
    if (chat.busy && id !== chat.id) {
      nextChatId.current = id
      leaveDialog.current?.showModal()
      return
    }
    openChat(id)
  }
  const sidebar = {
    mcpStatus: mcp.label, history: chat.history, current: chat.id, settings,
    onNew: () => requestChat(),
    onSelect: requestChat,
    onRemove: chat.remove,
    onSettings: () => { setSettings(true); closeDrawer() },
  }
  const title = settings ? 'Settings' : chat.history.find(item => item.id === chat.id)?.name || 'New chat'

  return (
    <div className="workspace-shell">
      {!collapsed && <div className="desktop-sidebar"><ChatHistorySideBar {...sidebar} onCollapse={() => setCollapsed(true)} /></div>}
      <dialog ref={drawer} className="mobile-drawer" aria-label="Workspace navigation" onClose={() => setDrawerOpen(false)}
        onClick={event => { if (event.target === event.currentTarget) closeDrawer() }}>
        {drawerOpen && <ChatHistorySideBar {...sidebar} onCollapse={closeDrawer} />}
      </dialog>
      <dialog ref={leaveDialog} className="leave-dialog" aria-labelledby="leave-title" aria-describedby="leave-description">
        <h2 id="leave-title">{chat.busy ? 'Stop this reply and switch chats?' : 'Switch chats?'}</h2>
        <p id="leave-description">{chat.busy
          ? 'The agent runs in this tab. Switching now will stop the current reply immediately. Saved messages stay in your history.'
          : 'The reply has ended. Your messages are saved in this chat.'}</p>
        <div className="leave-actions">
          <button autoFocus onClick={() => leaveDialog.current?.close()}>Stay here</button>
          <button className="primary" onClick={() => {
            leaveDialog.current?.close()
            openChat(nextChatId.current)
          }}>{chat.busy ? 'Stop and switch' : 'Switch chats'}</button>
        </div>
      </dialog>
      <div className="workspace-main">
        <AppTopNavBar title={title} dark={dark} onTheme={() => setDark(!dark)} collapsed={collapsed}
          onWorkspace={() => setSettings(false)} onSidebar={() => {
            if (window.matchMedia('(max-width: 760px)').matches) setDrawerOpen(true)
            else setCollapsed(false)
          }} />
        {settings ? <SettingsView mcp={mcp} model={model} /> : <ChatView key={chat.id} chat={chat} model={model.record?.value.id || 'Choose a model in Settings'} />}
      </div>
    </div>
  )
}
