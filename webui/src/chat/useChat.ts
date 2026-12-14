import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { UploadProgress } from './upload-progress'
import type { ReplyReader } from './useReplyAudio'
import { streamReply } from './completions'
import {
  chatProject, checkHistoryStorage, deleteHistory, deleteProject, importHistory, listHistory, listProjects,
  loadHistory, moveChats, saveBranch, saveProject, type BackupChat, type ConflictMode,
} from './storage'
import { download, exportChats, type ExportFormat } from './chatBackup'
import { matchingBranch } from './history-search'
import { chatName } from './backupFormat'
import { emptyTree, updateBranch, indexNodes, newNode, openBranch, pathTo, type MessageNode, type MessageTree } from './messageTree'
import { errorMessage, newChatId, messageText, textParts, type AttachmentPart, type HistoryItem, type Project } from './types'

type ReplyAudio = Pick<ReturnType<typeof import('./useReplyAudio').useReplyAudio>, 'onReplyStart' | 'stop'>
const keepPlayback = new DOMException('Voice input stopped generation', 'AbortError')

export function useChat(audio: ReplyAudio) {
  const [id, setId] = useState(newChatId)
  const [tree, setTree] = useState(emptyTree)
  const current = useRef(tree)
  const [history, setHistory] = useState<HistoryItem[]>([])
  const [projects, setProjects] = useState<Project[]>([])
  const [draftProjectId, setDraftProjectId] = useState<string>()
  const [focus, setFocus] = useState<{ nodeId: string }>()
  const [availability, setAvailability] = useState<'checking' | 'available' | 'unavailable'>('checking')
  const [temporary, setTemporary] = useState(false)
  const previousChat = useRef<string | undefined>(undefined)
  const [exportedTree, setExportedTree] = useState<MessageTree | null>(null)
  const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(null)
  const [completedReply, setCompletedReply] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [forkPoint, setForkPoint] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const active = useRef<AbortController | null>(null)
  const selection = useRef(0)

  const item = history.find(chat => chat.id === id)
  const projectId = temporary ? undefined : item ? item.projectId : draftProjectId
  const project = projects.find(entry => entry.id === projectId)

  const index = useMemo(() => indexNodes(tree.nodes), [tree.nodes])
  const leaf = forkPoint ?? tree.leafId
  const messages = useMemo(() => pathTo(index.byId, leaf), [index, leaf])

  function display(next: MessageTree) {
    current.current = next
    setTree(next)
  }

  const refresh = useCallback(async (includeProjects = false) => {
    try {
      const [chats, folders] = await Promise.all([listHistory(), includeProjects ? listProjects() : undefined])
      setHistory(chats)
      if (folders) {
        setProjects(folders)
        setDraftProjectId(previous => folders.some(folder => folder.id === previous) ? previous : undefined)
      }
    } catch (cause) { setError(errorMessage(cause)) }
  }, [])

  useEffect(() => {
    let mounted = true
    async function initialize() {
      try {
        await checkHistoryStorage()
        if (!mounted) return
        setAvailability('available')
        await refresh(true)
      } catch {
        if (!mounted) return
        setAvailability('unavailable')
        setTemporary(true)
      }
    }
    void initialize()
    return () => { mounted = false; active.current?.abort() }
  }, [refresh])

  useEffect(() => {
    if (availability !== 'available') return
    const sync = () => { void refresh(true) }
    window.addEventListener('focus', sync)
    return () => window.removeEventListener('focus', sync)
  }, [availability, refresh])

  async function updateProject(value: Project) {
    const saved = await saveProject(value)
    await refresh(true)
    return saved
  }

  async function removeProject(value: Project) {
    await deleteProject(value)
    if (draftProjectId === value.id) setDraftProjectId(undefined)
    await refresh(true)
  }

  async function move(ids: string[], target?: string) {
    await moveChats(ids, target)
    if (ids.includes(id)) setDraftProjectId(target)
    await refresh(true)
  }

  function stop() {
    audio.stop()
    stopRun()
  }

  function stopRun(reason?: DOMException) {
    active.current?.abort(reason)
    active.current = null
    setUploadProgress(null)
    setForkPoint(null)
    setBusy(false)
  }

  function writeBranch(leafId: string, node: MessageNode, writeNode: boolean, signal?: AbortSignal) {
    if (temporary) return updateBranch(current.current, leafId, node, writeNode)
    return saveBranch(id, leafId, node, writeNode, signal, current.current.nodes.length === 0, projectId)
  }

  async function generate(prompt: MessageNode, savePrompt = false, onAccepted?: () => void, callReader?: ReplyReader) {
    setFocus(undefined)
    const reader = callReader ?? audio.onReplyStart()
    const run = new AbortController()
    setCompletedReply(null)
    active.current = run
    setBusy(true)
    setError('')
    setForkPoint(prompt.id)
    try {
      if (savePrompt) {
        const saved = await writeBranch(prompt.id, prompt, true, run.signal)
        run.signal.throwIfAborted()
        display(saved)
        onAccepted?.()
        if (!temporary) void refresh()
      }
      const context = pathTo(indexNodes(current.current.nodes).byId, prompt.id)
      let answer = newNode(prompt.id, 'bot', '')
      const report = (progress: UploadProgress | null) => {
        if (active.current === run && !run.signal.aborted) setUploadProgress(progress)
      }
      if (projectId && !project) throw new Error('This project changed. Reopen the chat before sending.')
      const workspace = temporary ? undefined : { chatId: id, project: project && await chatProject(id, project) }
      run.signal.throwIfAborted()
      for await (const event of streamReply(context, run.signal, !temporary, report, !!callReader, workspace)) {
        run.signal.throwIfAborted()
        answer = event.type === 'message' ? { ...answer, ...event.message }
          : { ...answer, assistantName: event.assistantName, parts: textParts(messageText(answer) + event.text) }
        if (event.type === 'text_delta') reader?.update(answer)
        else if (event.naturalEnd) reader?.finish(answer)
        else reader?.discard()
        if (!answer.parts.length) continue

        const saved = await writeBranch(answer.id, answer, true, run.signal)
        run.signal.throwIfAborted()
        display(saved)
        setForkPoint(null)
        if (event.type === 'message') {
          if (event.naturalEnd) setCompletedReply(answer.id)
          answer = newNode(answer.id, 'bot', '')
        }
      }
    } catch (cause) {
      if (run.signal.reason !== keepPlayback) reader?.cancel()
      if (!run.signal.aborted) {
        setError(errorMessage(cause))
        if (!temporary) void refresh(true)
      }
    } finally {
      // A sustained interruption closes only the text stream. A later
      // explicit stop can still cancel playback via audio.stop().
      if (run.signal.reason === keepPlayback) reader?.finishInput()
      run.abort()
      if (active.current === run) {
        active.current = null
        setUploadProgress(null)
        setBusy(false)
        setForkPoint(null)
        if (!temporary) void refresh()
      }
    }
  }

  function submit(parentId: string | null, content: string, files: AttachmentPart[], edited: boolean, onAccepted?: () => void, callReader?: ReplyReader) {
    const prompt = newNode(parentId, 'user', content)
    prompt.parts.push(...files)
    if (edited) prompt.edited = true
    void generate(prompt, true, onAccepted, callReader)
  }

  function send(content: string, files: AttachmentPart[], onAccepted: () => void, callReader?: ReplyReader) {
    if ((!content.trim() && !files.length) || active.current || loading || availability === 'checking') return false
    submit(forkPoint ?? current.current.leafId, content, files, false, onAccepted, callReader)
    return true
  }

  function edit(message: MessageNode, content: string) {
    const files = message.parts.filter(part => part.type === 'attachment')
    if ((!content.trim() && !files.length) || message.type !== 'user') return
    stop()
    submit(message.parentId, content, files, true)
  }

  function fork(message: MessageNode) {
    stop()
    setError('')
    if (message.type === 'user') {
      setForkPoint(null)
      void generate(message)
    } else {
      setForkPoint(message.id)
    }
  }

  async function switchBranch(nodeId: string) {
    stop()
    const latest = current.current
    const indexed = indexNodes(latest.nodes)
    const node = indexed.byId.get(nodeId)
    if (!node) return
    setFocus(undefined)
    setForkPoint(null)
    setError('')
    const generation = ++selection.current
    setLoading(true)
    try {
      const branch = openBranch(latest, indexed, nodeId)
      const saved = await writeBranch(branch.leafId ?? nodeId, node, false)
      if (generation === selection.current) display(saved)
    } catch (cause) {
      if (generation === selection.current) setError(errorMessage(cause))
    } finally {
      if (generation === selection.current) setLoading(false)
    }
  }

  async function select(chatId?: string, folderId?: string, nodeId?: string) {
    if (availability !== 'available' || (!temporary && chatId === id && !loading && !nodeId)) return
    setFocus(undefined)
    if (!temporary) setDraftProjectId(folderId)
    if (temporary) {
      chatId ??= previousChat.current
      setTemporary(false)
      setExportedTree(null)
      previousChat.current = undefined
    }
    stop()
    const generation = ++selection.current
    setId(chatId ?? newChatId())
    display(emptyTree())
    setForkPoint(null)
    setError('')
    setLoading(Boolean(chatId))
    if (!chatId) return
    try {
      const saved = await loadHistory(chatId)
      if (selection.current === generation) {
        display(matchingBranch(saved, nodeId))
        if (nodeId) setFocus({ nodeId })
      }
    } catch (cause) {
      if (selection.current === generation) {
        setError(errorMessage(cause))
        setId(newChatId())
      }
    } finally {
      if (selection.current === generation) setLoading(false)
    }
  }

  function startTemporary() {
    if (availability !== 'available' || temporary) return
    previousChat.current = id
    ++selection.current
    stop()
    setId(newChatId())
    display(emptyTree())
    setTemporary(true)
    setLoading(false)
    setError('')
  }

  async function exportTemporary(format: ExportFormat, includeFiles: boolean) {
    const snapshot = current.current
    if (!temporary || !snapshot.nodes.length) return
    download(await exportChats([{ id, name: chatName(snapshot), load: async () => snapshot }], format, includeFiles))
    const omitted = !includeFiles && snapshot.nodes.some(node => node.parts.some(part => part.type === 'attachment'))
    if (!omitted && format !== 'markdown') setExportedTree(snapshot)
  }

  async function restore(records: BackupChat[], mode: ConflictMode, reviewed: Set<string>) {
    const saved = await importHistory(records, mode, reviewed)
    const currentChat = saved.includes(id) && records.find(record => record.id === id)
    if (currentChat) {
      stop()
      setCompletedReply(null)
      setError('')
      display(currentChat.tree)
    }
    await refresh()
    return saved.length
  }

  async function removeMany(ids: string[]) {
    await deleteHistory(ids)
    if (ids.includes(id)) await select()
    await refresh()
  }

  async function remove(chatId: string) {
    if (temporary || availability !== 'available') return
    if (id === chatId) void select()
    try { await deleteHistory(chatId); await refresh() }
    catch (cause) { setError(errorMessage(cause)) }
  }

  return {
    project, projects, updateProject, removeProject, move, focus,
    id, messages, history, completedReply, busy, uploadProgress, loading: loading || availability === 'checking', error, send, edit, stop, select, remove,
    stopGenerating: () => stopRun(keepPlayback),
    availability, temporary, startTemporary, exportTemporary, restore, removeMany, hasContent: tree.nodes.length > 0,
    needsExport: temporary && tree.nodes.length > 0 && tree !== exportedTree,
    fork, forkPoint: busy ? null : forkPoint, cancelFork: () => setForkPoint(null), siblings: index.children, switchBranch,
  }
}
