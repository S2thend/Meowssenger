import { readPreference, writePreference, type LocalUser } from './chat/localUsers'
import { UserDialog } from './components/LocalUsers'
import { useI18n } from './i18n/useI18n'
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import './App.css'
import type { SettingsTab } from './views/SettingsView'
import FirstConnection from './views/FirstConnection'
import ChatManager from './components/ChatManager'
import ChatHistorySideBar, { CompactSidebar } from './components/ChatHistorySideBar'
import type { ModelPanel } from './views/ModelSettingsForm'
import AppTopNavBar, { Appearance } from './components/AppTopNavBar'
import { useAutoSuggest } from './chat/useAutoSuggest'
import { useChat } from './chat/useChat'
import { HistorySearch, MoveChat, ProjectEditor } from './components/ProjectDialogs'
import type { HistoryItem, Project } from './chat/types'

import { useReplyAudio } from './chat/useReplyAudio'
import { modelConfigured, replyTts, useSetting } from './chat/settings'
import { useMcpStatus } from './chat/mcp'
import './components/Conversation.css'
import './components/Sheets.css'

const ChatView = lazy(() => import('./views/ChatView'))
const SettingsView = lazy(() => import('./views/SettingsView'))
const LetterDemo = lazy(() => import('./components/LetterDemo'))
const WorksLibrary = lazy(() => import('./components/WorksLibrary'))

type Destination = { mode: 'saved'; id?: string; projectId?: string; nodeId?: string } | { mode: 'temporary' } | { mode: 'users' }

export default function App({ user, onUserChanged, onSwitch }: {
  user?: LocalUser; onUserChanged: (user: LocalUser) => void; onSwitch: () => void
}) {
  const [managingUser, setManagingUser] = useState<'profile' | 'transfer'>()
  const [settingsRevision, setSettingsRevision] = useState(0)
  const { t } = useI18n()
  const [dark, setDark] = useState(() => readPreference('meow-theme') === 'dark')
  const [settings, setSettings] = useState(false)
  const [entry, setEntry] = useState<'start' | 'saved' | 'connected' | 'workspace'>('start')
  const [tab, setTab] = useState<SettingsTab>('prompts')
  const [library, setLibrary] = useState<'demo' | 'works'>()
  const [panel, setPanel] = useState<ModelPanel>()
  const [collapsed, setCollapsed] = useState(true)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const drawer = useRef<HTMLDialogElement>(null)
  const [managing, setManaging] = useState(false)
  const [editing, setEditing] = useState<{ project?: Project }>()
  const [searching, setSearching] = useState<{ within?: string }>()
  const [moving, setMoving] = useState<HistoryItem>()
  const [chatToDelete, setChatToDelete] = useState<HistoryItem | null>(null)
  const deleteDialog = useRef<HTMLDialogElement>(null)
  const leaveDialog = useRef<HTMLDialogElement>(null)
  const [destination, setDestination] = useState<Destination>({ mode: 'saved' })
  const model = useSetting('model')
  const audio = useReplyAudio(settings ? undefined : replyTts(model.record?.value))
  const chat = useChat(audio)
  const hasDrafts = useSyncExternalStore(chat.drafts.subscribe, chat.drafts.hasAny)
  const tools = useSetting('tools')
  const suggestion = useAutoSuggest(chat, tools.record?.value.autoSuggest.enabled === true, model.revision)
  const firstRun = entry === 'start' && model.record && !modelConfigured(model.record.value)
    && !chat.error && !chat.history.length && !chat.projects.length && !chat.temporary && !chat.hasContent && !hasDrafts && !settings
  const mcp = useMcpStatus(!firstRun)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    const sync = (event: StorageEvent) => {
      if (event.key === 'meow-theme') setDark(readPreference('meow-theme') === 'dark')
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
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
    if (!chat.busy && !chat.needsExport && !hasDrafts) return
    const warnOnLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warnOnLeave)
    return () => window.removeEventListener('beforeunload', warnOnLeave)
  }, [chat.busy, chat.needsExport, hasDrafts])

  useEffect(() => {
    if (chatToDelete) deleteDialog.current?.showModal()
  }, [chatToDelete])

  useEffect(() => {
    if (chat.availability !== 'available' || chat.temporary || firstRun) return
    function find(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k' || document.querySelector('dialog[open]')) return
      event.preventDefault()
      setSearching({ within: chat.project?.id })
    }
    window.addEventListener('keydown', find)
    return () => window.removeEventListener('keydown', find)
  }, [chat.availability, chat.temporary, chat.project?.id, firstRun])

  function closeDrawer() { drawer.current?.close() }
  function openChat(target: Destination) {
    setPanel(undefined)
    setEntry('workspace')
    if (target.mode === 'users') { chat.stop(); onSwitch(); return }
    if (target.mode === 'temporary') chat.startTemporary()
    else void chat.select(target.id, target.projectId, target.nodeId)
    setSettings(false)
    closeDrawer()
  }
  function requestChat(target: Destination) {
    const sameChat = target.mode === 'saved' && target.id === chat.id && !target.nodeId
    const discard = (target.mode === 'users' && hasDrafts) || (chat.temporary && chat.drafts.has(chat.id))
    if ((chat.busy || chat.needsExport || discard) && !sameChat) {
      setDestination(target)
      leaveDialog.current?.showModal()
      return
    }
    openChat(target)
  }
  function editProject(project?: Project) { closeDrawer(); setEditing({ project }) }
  function search(within?: string) { closeDrawer(); setSearching({ within }) }
  function openProject(projectId: string) { requestChat({ mode: 'saved', projectId }) }
  function openSettings(target: SettingsTab) {
    closeDrawer()
    chat.clearInteraction()
    setEntry('workspace')
    setPanel(undefined)
    setTab(target)
    setSettings(true)
  }

  const libraryDialog = <Suspense fallback={<p role="status">{t('Loading artifact…')}</p>}>
    {library === 'demo' && <LetterDemo temporary={chat.temporary} onClose={() => setLibrary(undefined)} />}
    {library === 'works' && <WorksLibrary chat={chat} onClose={() => setLibrary(undefined)}
      onSource={(id, nodeId) => { setLibrary(undefined); requestChat({ mode: 'saved', id, nodeId }) }} />}
  </Suspense>
  if (firstRun) return <div className="workspace-shell">
    {libraryDialog}
    {chat.availability !== 'checking' && <FirstConnection model={model} onSkip={() => setEntry('workspace')}
      onDemo={() => setLibrary('demo')} onSaved={tested => setEntry(tested ? 'connected' : 'saved')} />}
  </div>

  const sidebar = {
    user, onUser: () => { closeDrawer(); setManagingUser('profile') },
    onSwitch: () => { setManagingUser(undefined); closeDrawer(); requestChat({ mode: 'users' }) },
    project: chat.project, projects: chat.projects, onProject: openProject, onEditProject: editProject,
    onSearch: () => search(chat.project?.id), onMove: (item: HistoryItem) => { closeDrawer(); setMoving(item) },
    mcpStatus: !mcp.loading && (mcp.error || mcp.servers.some(server => server.error)) ? mcp.label : undefined,
    onMcp: () => openSettings('mcp'),
    onWorks: () => { closeDrawer(); setLibrary('works') },
    history: chat.history, current: chat.id, settings,
    savedChatsAvailable: chat.availability === 'available', temporary: chat.temporary,
    onNew: () => requestChat({ mode: 'saved' }),
    onTemporary: () => requestChat({ mode: 'temporary' }),
    onSelect: (id: string) => requestChat({ mode: 'saved', id }),
    onRemove: setChatToDelete,
    onManage: () => { closeDrawer(); setManaging(true) },
    onSettings: () => openSettings(tab),
  }
  const title = settings ? t('Settings') : chat.temporary ? t('Temporary chat') : chat.history.find(item => item.id === chat.id)?.name || t('New chat')

  const appearance = <Appearance dark={dark} onTheme={() => {
    setDark(!dark)
    void writePreference('meow-theme', dark ? 'light' : 'dark').catch(() => {})
  }} />

  return (
    <div className="workspace-shell">
      {libraryDialog}
      {collapsed ? <CompactSidebar {...sidebar} onExpand={() => setCollapsed(false)} /> :
        <div className="desktop-sidebar"><ChatHistorySideBar {...sidebar} onCollapse={() => setCollapsed(true)} /></div>}
      <dialog ref={drawer} className="mobile-drawer" aria-label={t('Workspace navigation')} onClose={() => setDrawerOpen(false)}
        onClick={event => { if (event.target === event.currentTarget) closeDrawer() }}>
        {drawerOpen && <ChatHistorySideBar {...sidebar} onCollapse={closeDrawer} />}
      </dialog>
      <dialog ref={deleteDialog} className="leave-dialog" aria-labelledby="delete-title" aria-describedby="delete-name delete-description"
        onClose={() => setChatToDelete(null)}>
        <h2 id="delete-title">{t('Delete chat?')}</h2>
        <p className="delete-chat-name" id="delete-name">{chatToDelete?.name}</p>
        <p id="delete-description">{t('This permanently deletes the conversation and all its branches from this browser.')} {t('Deleting a chat also removes its works and bookmarks.')}</p>
        <div className="leave-actions">
          <button autoFocus onClick={() => deleteDialog.current?.close()}>{t('Cancel')}</button>
          <button className="delete-confirm" onClick={() => {
            deleteDialog.current?.close()
            if (chatToDelete) void chat.remove(chatToDelete.id)
          }}>{t('Delete chat')}</button>
        </div>
      </dialog>
      <dialog ref={leaveDialog} className="leave-dialog" aria-labelledby="leave-title" aria-describedby="leave-description">
        <h2 id="leave-title">{chat.temporary ? t('Leave temporary chat?') : destination.mode === 'users' ? t('Switch user?') : chat.busy ? t('Stop this reply and switch chats?') : t('Switch chats?')}</h2>
        <p id="leave-description">{chat.temporary
          ? t('Leaving clears this temporary chat. Export it first to keep a copy.')
          : chat.busy
          ? t('The agent runs in this tab. Switching now will stop the current reply immediately. Saved messages stay in your history.')
          : destination.mode === 'users' ? t('Switching users clears unsent drafts and attachments in this tab.')
          : t('The reply has ended. Your messages are saved in this chat.')}</p>
        {chat.temporary && chat.drafts.has(chat.id) && <p>{t('Leaving this temporary chat or switching users clears unsent drafts and attachments.')}</p>}
        {(chat.busy || chat.temporary) && destination.mode === 'users' && hasDrafts && <p>{t('Switching users clears unsent drafts and attachments in this tab.')}</p>}
        <div className="leave-actions">
          {chat.temporary && chat.hasContent && <button onClick={() => setManaging(true)}>{t('Export chat')}</button>}
          <button autoFocus onClick={() => leaveDialog.current?.close()}>{t('Stay here')}</button>
          <button className="primary" onClick={() => {
            leaveDialog.current?.close()
            openChat(destination)
          }}>{chat.temporary ? t('Leave chat') : chat.busy ? t('Stop and switch') : destination.mode === 'users' ? t('Switch or create user') : t('Switch chats')}</button>
        </div>
      </dialog>
      {managingUser && user && <UserDialog appearance={appearance} user={user} initial={managingUser}
        onImported={() => { chat.clearInteraction(); setSettingsRevision(revision => revision + 1) }}
        activeChat={chat.busy || chat.needsExport} onDeleted={() => { chat.stop(); onSwitch() }} onSwitch={sidebar.onSwitch} onClose={() => setManagingUser(undefined)}
        onSave={next => { setManagingUser(undefined); onUserChanged(next) }} />}
      {editing && <ProjectEditor chat={chat} project={editing.project} onClose={() => setEditing(undefined)} onCreate={openProject} />}
      {moving && <MoveChat chat={chat} item={moving} onClose={() => setMoving(undefined)} />}
      {searching && <HistorySearch chat={chat} within={searching.within} onClose={() => setSearching(undefined)}
        onSelect={hit => { setSearching(undefined); requestChat({ mode: 'saved', id: hit.id, nodeId: hit.nodeId }) }} />}
      {managing && <ChatManager chat={chat} onClose={() => setManaging(false)} />}
      <div className="workspace-main">
        <AppTopNavBar title={title} settings={settings} collapsed={collapsed}
          modelId={!settings && modelConfigured(model.record?.value) ? model.record?.value.id : undefined}
          onModel={() => { setEntry('workspace'); setPanel('switch') }} busy={chat.busy}
          onNew={!settings && !chat.temporary && sidebar.savedChatsAvailable ? sidebar.onNew : undefined}
          project={!settings ? chat.project?.name : undefined} onProject={() => { if (chat.project) openProject(chat.project.id) }}
          onWorkspace={() => settings ? setSettings(false) : chat.project && sidebar.onNew()} onSidebar={() => {
            if (window.matchMedia('(max-width: 760px)').matches) setDrawerOpen(true)
            else setCollapsed(false)
          }} />
        {chat.temporary && <aside className="temporary-notice" aria-label={t('Temporary chat')}>
          <p role="status"><strong>{chat.availability === 'unavailable' ? t('Chat storage unavailable. ') : t('Temporary chat. ')}</strong>{t('This tab holds one chat with no autosave. Export it manually before leaving or reloading.')}</p>
          <button className="config-button" onClick={() => setManaging(true)} disabled={!chat.hasContent}>{t('Export chat')}</button>
        </aside>}
        <Suspense fallback={<p role="status" className="workspace-loading">
          {settings ? t('Loading settings…') : t('Loading conversation…')}
        </p>}>
          {settings ? <SettingsView key={settingsRevision} tab={tab} setTab={setTab} appearance={appearance} tools={tools} mcp={mcp} model={model} assistance={chat.assistance}
            onManageChats={!chat.temporary && sidebar.savedChatsAvailable ? sidebar.onManage : undefined}
            onTemporary={!chat.temporary && sidebar.savedChatsAvailable ? sidebar.onTemporary : undefined}
            onManageUser={user ? sidebar.onUser : undefined}
            onTransfer={user ? () => setManagingUser('transfer') : undefined} /> :
            <ChatView onDemo={() => setLibrary('demo')} avatar={user?.avatar} onEditProject={editProject} onSearchProject={search} onSelectChat={sidebar.onSelect}
              panel={panel} setPanel={setPanel} onSettings={openSettings} suggestion={suggestion}
              firstConnection={entry === 'connected' || entry === 'saved' ? entry : undefined}
              key={chat.id} chat={chat} model={model} audio={audio} />}
        </Suspense>
      </div>
    </div>
  )
}
