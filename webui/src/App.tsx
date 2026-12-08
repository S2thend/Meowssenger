import { useEffect, useRef, useState } from 'react'
import './App.css'
import SettingsView from './views/SettingsView'
import ChatView from './views/ChatView'
import ChatHistorySideBar from './components/ChatHistorySideBar'
import AppTopNavBar from './components/AppTopNavBar'
import { useChat } from './chat/useChat'

export default function App() {
  const [dark, setDark] = useState(() => {
    try { return localStorage.getItem('meow-theme') === 'dark' } catch { return false }
  })
  const [settings, setSettings] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const drawer = useRef<HTMLDialogElement>(null)
  const chat = useChat()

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

  function closeDrawer() { drawer.current?.close() }
  const sidebar = {
    history: chat.history, current: chat.id, settings,
    onNew: () => { void chat.select(); setSettings(false); closeDrawer() },
    onSelect: (id: string) => { void chat.select(id); setSettings(false); closeDrawer() },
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
      <div className="workspace-main">
        <AppTopNavBar title={title} dark={dark} onTheme={() => setDark(!dark)} collapsed={collapsed}
          onWorkspace={() => setSettings(false)} onSidebar={() => {
            if (window.matchMedia('(max-width: 760px)').matches) setDrawerOpen(true)
            else setCollapsed(false)
          }} />
        {settings ? <SettingsView /> : <ChatView key={chat.id} chat={chat} />}
      </div>
    </div>
  )
}
