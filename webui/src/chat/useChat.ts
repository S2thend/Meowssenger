import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { streamReply } from './completions'
import { deleteHistory, listHistory, loadHistory, saveBranch } from './storage'
import { appendNode, emptyTree, indexNodes, newNode, openBranch, pathTo, type MessageNode, type MessageTree } from './messageTree'
import { errorMessage, newChatId, type HistoryItem } from './types'

interface Reply {
  controller: AbortController
  answer: MessageNode
}

export function useChat() {
  const [id, setId] = useState(newChatId)
  const [tree, setTree] = useState(emptyTree)
  const current = useRef(tree)
  const [history, setHistory] = useState<HistoryItem[]>([])
  const [reply, setReply] = useState<MessageNode | null>(null)
  const [forkPoint, setForkPoint] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const active = useRef<Reply | null>(null)
  const selection = useRef(0)

  const index = useMemo(() => indexNodes(tree.nodes), [tree.nodes])
  const leaf = reply?.parentId ?? forkPoint ?? tree.leafId
  const path = useMemo(() => pathTo(index.byId, leaf), [index, leaf])
  const messages = useMemo(() => reply?.content ? [...path, reply] : path, [path, reply])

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
    return () => active.current?.controller.abort()
  }, [refresh])

  function commit(next: MessageTree, edge: MessageNode, append: boolean) {
    display(next)
    if (next.leafId) {
      void saveBranch(id, next.leafId, edge, append).then(refresh).catch(cause => {
        setError(`Could not save conversation: ${errorMessage(cause)}`)
      })
    }
  }

  function finish(run: Reply) {
    if (active.current !== run) return
    active.current = null
    if (run.answer.content) commit(appendNode(current.current, run.answer), run.answer, true)
    setReply(null)
  }

  function stop() {
    const run = active.current
    if (!run) return
    run.controller.abort()
    finish(run)
  }

  async function generate(prompt: MessageNode) {
    const answer = newNode(prompt.id, 'bot', '')
    const run = { answer, controller: new AbortController() }
    active.current = run
    setReply(answer)
    setError('')
    const context = pathTo(indexNodes(current.current.nodes).byId, prompt.id)
    try {
      for await (const text of streamReply(context, run.controller.signal)) {
        if (active.current !== run) break
        run.answer = { ...run.answer, content: run.answer.content + text }
        setReply(run.answer)
      }
    } catch (cause) {
      if (!run.controller.signal.aborted) setError(errorMessage(cause))
    } finally {
      finish(run)
    }
  }

  function submit(parentId: string | null, content: string, edited = false) {
    const prompt = newNode(parentId, 'user', content)
    if (edited) prompt.edited = true
    commit(appendNode(current.current, prompt), prompt, true)
    setForkPoint(null)
    void generate(prompt)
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

  function switchBranch(nodeId: string) {
    stop()
    const latest = current.current
    const indexed = indexNodes(latest.nodes)
    const node = indexed.byId.get(nodeId)
    if (!node) return
    setForkPoint(null)
    setError('')
    commit(openBranch(latest, indexed, nodeId), node, false)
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
    id, messages, history, busy: reply !== null, loading, error, send, edit, stop, select, remove,
    fork, forkPoint, cancelFork: () => setForkPoint(null), siblings: index.children, switchBranch,
  }
}
