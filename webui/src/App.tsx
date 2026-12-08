import { useEffect, useRef, useState } from 'react'
import './App.css'
import SettingsView from './views/SettingsView'
import ChatView from './views/ChatView'
import ChatHistorySideBar from './components/ChatHistorySideBar'
import AppTopNavBar from './components/AppTopNavBar'
import { useChat } from './chat/useChat'
import type { HistoryItem } from './chat/types'

import { useReplyAudio } from './chat/useReplyAudio'
import { replyTts, useSetting } from './chat/settings'
import { useMcpStatus } from './chat/mcp'

type Destination = { mode: 'saved'; id?: string } | { mode: 'temporary' }

export default function App() {
  const [dark, setDark] = useState(() => {
    try { return localStorage.getItem('meow-theme') === 'dark' } catch { return false }
  })
  const [settings, setSettings] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const drawer = useRef<HTMLDialogElement>(null)
  const [chatToDelete, setChatToDelete] = useState<HistoryItem | null>(null)
  const deleteDialog = useRef<HTMLDialogElement>(null)
  const leaveDialog = useRef<HTMLDialogElement>(null)
  const destination = useRef<Destination>({ mode: 'saved' })
  const model = useSetting('model')
  const audio = useReplyAudio(settings ? undefined : replyTts(model.record?.value))
  const chat = useChat(audio)
  const mcp = useMcpStatus()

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
    if (!chat.busy && !chat.needsExport) return
    const warnOnLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warnOnLeave)
    return () => window.removeEventListener('beforeunload', warnOnLeave)
  }, [chat.busy, chat.needsExport])

  useEffect(() => {
    if (chatToDelete) deleteDialog.current?.showModal()
  }, [chatToDelete])

  function closeDrawer() { drawer.current?.close() }
  function openChat(target: Destination) {
    if (target.mode === 'temporary') chat.startTemporary()
    else void chat.select(target.id)
    setSettings(false)
    closeDrawer()
  }
  function requestChat(target: Destination) {
    const sameChat = target.mode === 'saved' && target.id === chat.id
    if ((chat.busy || chat.needsExport) && !sameChat) {
      destination.current = target
      leaveDialog.current?.showModal()
      return
    }
    openChat(target)
  }
  const sidebar = {
    mcpStatus: mcp.label, history: chat.history, current: chat.id, settings,
    savedChatsAvailable: chat.availability === 'available', temporary: chat.temporary,
    onNew: () => requestChat({ mode: 'saved' }),
    onTemporary: () => requestChat({ mode: 'temporary' }),
    onSelect: (id: string) => requestChat({ mode: 'saved', id }),
    onRemove: setChatToDelete,
    onSettings: () => { setSettings(true); closeDrawer() },
  }
  const title = settings ? 'Settings' : chat.temporary ? 'Temporary chat' : chat.history.find(item => item.id === chat.id)?.name || 'New chat'

  return (
    <div className="workspace-shell">
      {!collapsed && <div className="desktop-sidebar"><ChatHistorySideBar {...sidebar} onCollapse={() => setCollapsed(true)} /></div>}
      <dialog ref={drawer} className="mobile-drawer" aria-label="Workspace navigation" onClose={() => setDrawerOpen(false)}
        onClick={event => { if (event.target === event.currentTarget) closeDrawer() }}>
        {drawerOpen && <ChatHistorySideBar {...sidebar} onCollapse={closeDrawer} />}
      </dialog>
      <dialog ref={deleteDialog} className="leave-dialog" aria-labelledby="delete-title" aria-describedby="delete-name delete-description"
        onClose={() => setChatToDelete(null)}>
        <h2 id="delete-title">Delete chat?</h2>
        <p className="delete-chat-name" id="delete-name">{chatToDelete?.name}</p>
        <p id="delete-description">This permanently deletes the conversation and all its branches from this browser.</p>
        <div className="leave-actions">
          <button autoFocus onClick={() => deleteDialog.current?.close()}>Cancel</button>
          <button className="delete-confirm" onClick={() => {
            deleteDialog.current?.close()
            if (chatToDelete) void chat.remove(chatToDelete.id)
          }}>Delete chat</button>
        </div>
      </dialog>
      <dialog ref={leaveDialog} className="leave-dialog" aria-labelledby="leave-title" aria-describedby="leave-description">
        <h2 id="leave-title">{chat.temporary ? 'Leave temporary chat?' : chat.busy ? 'Stop this reply and switch chats?' : 'Switch chats?'}</h2>
        <p id="leave-description">{chat.temporary
          ? 'Leaving clears this temporary chat. Export it first to keep a copy.'
          : chat.busy
          ? 'The agent runs in this tab. Switching now will stop the current reply immediately. Saved messages stay in your history.'
          : 'The reply has ended. Your messages are saved in this chat.'}</p>
        <div className="leave-actions">
          {chat.temporary && chat.hasContent && <button onClick={chat.exportChat}>Export chat</button>}
          <button autoFocus onClick={() => leaveDialog.current?.close()}>Stay here</button>
          <button className="primary" onClick={() => {
            leaveDialog.current?.close()
            openChat(destination.current)
          }}>{chat.temporary ? 'Leave chat' : chat.busy ? 'Stop and switch' : 'Switch chats'}</button>
        </div>
      </dialog>
      <div className="workspace-main">
        <AppTopNavBar title={title} dark={dark} onTheme={() => setDark(!dark)} collapsed={collapsed}
          onWorkspace={() => setSettings(false)} onSidebar={() => {
            if (window.matchMedia('(max-width: 760px)').matches) setDrawerOpen(true)
            else setCollapsed(false)
          }} />
        {chat.temporary && <aside className="temporary-notice" aria-label="Temporary chat">
          <p role="status"><strong>{chat.availability === 'unavailable' ? 'Chat storage unavailable. ' : 'Temporary chat. '}</strong>
            This tab holds one chat with no autosave. Export it manually before leaving or reloading.</p>
          <button className="config-button" onClick={chat.exportChat} disabled={!chat.hasContent}>Export chat</button>
        </aside>}
        {settings ? <SettingsView mcp={mcp} model={model} /> : <ChatView key={chat.id} chat={chat} model={model} audio={audio} />}
      </div>
    </div>
  )
}
