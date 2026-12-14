import type { Message } from './types.ts'
import type { indexNodes, MessageNode, MessageTree } from './messageTree.ts'

// A question may have multiple sibling answers. The selected branch's byline
// takes precedence over the original recipient once an answer is present.
export function addressedTo(question: Message, next?: Message) {
  if (question.type !== 'user') return
  if (next?.type === 'bot') return next.group ? next.assistantName : undefined
  return question.group ? question.recipient?.name : undefined
}

// The UI can show more than the provider receives. A boundary also applies
// on every continuation, including voice turns and optional recaps.
export function modelContext<T extends Message>(history: T[], questionOnly = false) {
  let isolated = questionOnly
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].questionOnly) isolated = true
    if (isolated && history[i].type === 'user') return { messages: history.slice(i), isolated: true }
  }
  return { messages: isolated ? [] : history, isolated }
}

export type AnswerVersion = { root: MessageNode; tail: MessageNode; nodes: MessageNode[] }
export type AnswerTurn = { question: MessageNode; active: MessageNode; versions: AnswerVersion[] }

/** One answer may span several assistant messages and tool results. Stop
 * before the next question to avoid including follow-ups in a comparison. */
export function answerTurns(tree: MessageTree, index: ReturnType<typeof indexNodes>, path: MessageNode[]) {
  const turns = new Map<string, AnswerTurn>()
  for (let i = 0; i < path.length; i++) {
    const question = path[i]
    if (question.type !== 'user' || path[i + 1]?.type !== 'bot') continue
    const active = path[i + 1]
    let end = i + 1
    while (path[end + 1] && path[end + 1].type !== 'user') end++
    const versions: AnswerVersion[] = []
    for (const id of index.children.get(question.id) ?? []) {
      const root = index.byId.get(id)!
      if (root.type !== 'bot') continue
      const nodes = id === active.id ? path.slice(i + 1, end + 1) : [root]
      if (id !== active.id) {
        let tail = root
        while (true) {
          const next = tree.preferred[tail.id] ?? index.children.get(tail.id)?.at(-1)
          const node = next && index.byId.get(next)
          if (!node || node.type === 'user' || node.parentId !== tail.id) break
          nodes.push(node)
          tail = node
        }
      }
      versions.push({ root, nodes, tail: nodes.at(-1)! })
    }
    turns.set(path[end].id, { question, active, versions })
    i = end
  }
  return turns
}
