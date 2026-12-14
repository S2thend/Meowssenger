import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Suggestion } from './auto-suggest'
import { readModel, validateModel } from './settings'
import type { useChat } from './useChat'

export function useAutoSuggest(chat: ReturnType<typeof useChat>, enabled: boolean, modelRevision: number) {
  const messages = chat.context.messages
  // Bookmarking or opening a preview may replace the local tree without a
  // new reply. Only a newly completed answer can trigger a billable request.
  const branch = useRef(messages)
  useLayoutEffect(() => { branch.current = messages }, [messages])
  const requested = useRef<string | null>(null)
  const replyId = enabled && !chat.busy && !chat.loading &&
    !chat.forkPoint && messages.at(-1)?.id === chat.completedReply ? chat.completedReply : null
  const [completion, setCompletion] = useState<{ replyId: string; suggestion: Suggestion } | null>(null)
  useEffect(() => {
    setCompletion(null)
    const history = branch.current
    if (!replyId || requested.current === replyId || history.filter(node => node.type === 'user').length < 2) return
    const controller = new AbortController()
    async function generate(id: string) {
      try {
        const { suggestNext } = await import('./auto-suggest.js')
        if (controller.signal.aborted) return
        requested.current = id
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(60000)])
        const suggestion = await suggestNext(history, validateModel(readModel()), signal)
        if (suggestion && !signal.aborted) setCompletion({ replyId: id, suggestion })
      } catch { /* Suggestions are optional when the model is unavailable. */ }
    }
    void generate(replyId)
    return () => controller.abort()
  }, [replyId, modelRevision])
  return completion && completion.replyId === replyId ? completion.suggestion : null
}
