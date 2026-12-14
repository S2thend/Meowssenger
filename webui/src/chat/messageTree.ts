import { newChatId, textParts, type LegacyMessage, type Message } from './types.ts'

export interface MessageNode extends Message {
  id: string
  parentId: string | null
}

export interface MessageTree {
  nodes: MessageNode[]
  leafId: string | null
  // Remember which continuation to reopen below each branch point.
  preferred: Record<string, string>
}

export function emptyTree(): MessageTree {
  return { nodes: [], leafId: null, preferred: {} }
}

export function upgradeMessage<T extends LegacyMessage>(message: T) {
  const { content, ...node } = message
  return { ...node, parts: textParts(content) }
}

export function fromLinearHistory(messages: LegacyMessage[]): MessageTree {
  const nodes = messages.map((message, index) => ({
    ...upgradeMessage(message), id: `legacy-${index}`, parentId: index ? `legacy-${index - 1}` : null,
  }))
  return { nodes, leafId: nodes.at(-1)?.id ?? null, preferred: {} }
}

export function newNode(parentId: string | null, type: Message['type'], content: string): MessageNode {
  return { id: newChatId(), parentId, type, parts: textParts(content), created_time: Date.now() }
}

export function updateBranch(tree: MessageTree, leafId: string, edge: MessageNode, writeNode: boolean): MessageTree {
  let nodes = tree.nodes
  if (writeNode) {
    const index = nodes.findIndex(node => node.id === edge.id)
    nodes = nodes.slice()
    if (index < 0) nodes.push(edge)
    else {
      // Another tab can bookmark a partial response while it is streaming.
      // An annotation should survive a later token from the generating tab.
      nodes[index] = nodes[index].bookmarked ? { ...edge, bookmarked: true } : edge
    }
  }
  const preferred = edge.parentId ? { ...tree.preferred, [edge.parentId]: edge.id } : tree.preferred
  return { nodes, leafId, preferred }
}

export function indexNodes(nodes: MessageNode[]) {
  const byId = new Map<string, MessageNode>()
  const children = new Map<string | null, string[]>()
  for (const node of nodes) {
    byId.set(node.id, node)
    const siblings = children.get(node.parentId)
    if (siblings) siblings.push(node.id)
    else children.set(node.parentId, [node.id])
  }
  return { byId, children }
}

export function pathTo(byId: Map<string, MessageNode>, leafId: string | null) {
  const path: MessageNode[] = []
  let node = leafId ? byId.get(leafId) : undefined
  while (node) {
    path.push(node)
    node = node.parentId ? byId.get(node.parentId) : undefined
  }
  return path.reverse()
}

export function openBranch(tree: MessageTree, index: ReturnType<typeof indexNodes>, id: string): MessageTree {
  const node = index.byId.get(id)
  if (!node) return tree
  let leaf = id
  let next: string | undefined
  while ((next = tree.preferred[leaf] ?? index.children.get(leaf)?.at(-1))) leaf = next
  const preferred = node.parentId ? { ...tree.preferred, [node.parentId]: id } : tree.preferred
  return { ...tree, preferred, leafId: leaf }
}
