import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { streamReply } from './completions'
import { deleteHistory, listHistory, loadHistory, saveBranch } from './storage'
import { emptyTree, indexNodes, newNode, openBranch, pathTo, type MessageNode, type MessageTree } from './messageTree'
import { errorMessage, newChatId, messageText, textParts, type HistoryItem } from './types'

export function useChat() {
  const [id, setId] = useState(newChatId)
  const [tree, setTree] = useState(emptyTree)
  const current = useRef(tree)
  const [history, setHistory] = useState<HistoryItem[]>([])
  const [busy, setBusy] = useState(false)
  const [forkPoint, setForkPoint] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const active = useRef<AbortController | null>(null)
  const selection = useRef(0)

  const index = useMemo(() => indexNodes(tree.nodes), [tree.nodes])
  const leaf = forkPoint ?? tree.leafId
  const messages = useMemo(() => pathTo(index.byId, leaf), [index, leaf])

  function display(next: MessageTree) {
    current.current = next
    setTree(next)
  }

  const refresh = useCallback(async () => {
    try { setHistory(await listHistory()) }
    catch (cause) { setError(errorMessage(cause)) }
  }, [])

  useEffect(() => {
    void refresh()
    return () => active.current?.abort()
  }, [refresh])

  function stop() {
    active.current?.abort()
    active.current = null
    setForkPoint(null)
    setBusy(false)
  }

  async function generate(prompt: MessageNode, savePrompt = false) {
    const run = new AbortController()
    active.current = run
    setBusy(true)
    setError('')
    setForkPoint(prompt.id)
    try {
      if (savePrompt) {
        const saved = await saveBranch(id, prompt.id, prompt, true, run.signal)
        run.signal.throwIfAborted()
        display(saved)
        void refresh()
      }
      const context = pathTo(indexNodes(current.current.nodes).byId, prompt.id)
      let answer = newNode(prompt.id, 'bot', '')
      for await (const event of streamReply(context, run.signal)) {
        run.signal.throwIfAborted()
        answer = event.type === 'message' ? { ...answer, ...event.message }
          : { ...answer, parts: textParts(messageText(answer) + event.text) }
        if (!answer.parts.length) continue

        const saved = await saveBranch(id, answer.id, answer, true, run.signal)
        run.signal.throwIfAborted()
        display(saved)
        setForkPoint(null)
        if (event.type === 'message') answer = newNode(answer.id, 'bot', '')
      }
    } catch (cause) {
      if (!run.signal.aborted) setError(errorMessage(cause))
    } finally {
      run.abort()
      if (active.current === run) {
        active.current = null
        setBusy(false)
        setForkPoint(null)
        void refresh()
      }
    }
  }

  function submit(parentId: string | null, content: string, edited = false) {
    const prompt = newNode(parentId, 'user', content)
    if (edited) prompt.edited = true
    void generate(prompt, true)
  }

  function send(content: string) {
    if (!content.trim() || active.current || loading) return
    submit(forkPoint ?? current.current.leafId, content)
  }

  function edit(message: MessageNode, content: string) {
    if (!content.trim() || message.type !== 'user') return
    stop()
    submit(message.parentId, content, true)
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
    setForkPoint(null)
    setError('')
    const generation = ++selection.current
    setLoading(true)
    try {
      const branch = openBranch(latest, indexed, nodeId)
      const saved = await saveBranch(id, branch.leafId ?? nodeId, node, false)
      if (generation === selection.current) display(saved)
    } catch (cause) {
      if (generation === selection.current) setError(errorMessage(cause))
    } finally {
      if (generation === selection.current) setLoading(false)
    }
  }

  async function select(chatId?: string) {
    if (chatId === id && !loading) return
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
      if (selection.current === generation) display(saved)
    } catch (cause) {
      if (selection.current === generation) {
        setError(errorMessage(cause))
        setId(newChatId())
      }
    } finally {
      if (selection.current === generation) setLoading(false)
    }
  }

  async function remove(chatId: string) {
    if (id === chatId) void select()
    try { await deleteHistory(chatId); await refresh() }
    catch (cause) { setError(errorMessage(cause)) }
  }

  return {
    id, messages, history, busy, loading, error, send, edit, stop, select, remove,
    fork, forkPoint: busy ? null : forkPoint, cancelFork: () => setForkPoint(null), siblings: index.children, switchBranch,
  }
}
