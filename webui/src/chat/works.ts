import { isArtifactTool, readArtifacts, type Artifact, type ArtifactRevisions } from './artifacts.ts'
import { indexNodes, pathTo, type MessageNode, type MessageTree } from './messageTree.ts'
import type { StoredConversation } from './storage.ts'
import { spokenText } from './tts.ts'
import { textParts } from './types.ts'

type Kind = Artifact['type'] | 'answer' | 'image'
export type Work = {
  chatId: string
  chatName: string
  nodeId: string
  part: number
  group: string
  kind: Kind
  title: string
  author?: string
  date: number
  saved: boolean
  search: string
}

const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp'])
const normalize = (text: string) => text.normalize('NFKC').toLowerCase()

function answerTitle(body: string) {
  const plain = body.slice(0, 300).replace(/^\s*(?:#{1,6}|>+|[-+*])\s+/gm, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|__|~~|\x60/g, '')
    .replace(/\s+/g, ' ').trim()
  return (plain || body).slice(0, 96)
}

// Resolve the actual output on each branch. Walking backwards lets a single
// replay populate all revisions on a long linear path, even across many turns.
export function chatWorks({ tree, id, name }: StoredConversation) {
  const { byId } = indexNodes(tree.nodes)
  const revisions: ArtifactRevisions = new WeakMap()
  const works: Work[] = []
  for (let i = tree.nodes.length - 1; i >= 0; i--) {
    const node = tree.nodes[i]
    if (node.type !== 'tool' || !node.parts.some(part => part.type === 'tool_output' && !part.payload.is_error
      && isArtifactTool(part.payload.tool_name) && !revisions.has(part))) continue
    readArtifacts(pathTo(byId, node.id), undefined, revisions)
  }

  for (const node of tree.nodes) {
    if (node.type === 'user' || (node.type === 'bot' && !node.bookmarked)) continue
    let origin: MessageNode | undefined = node
    while (origin?.type === 'tool') origin = origin.parentId ? byId.get(origin.parentId) : undefined
    const author = origin?.assistantName
    function add(kind: Kind, key: string, part: number, title: string, text = '') {
      works.push({
        chatId: id, nodeId: node.id, part, kind, title, chatName: name, author,
        group: JSON.stringify([id, kind === 'answer' || kind === 'image' ? kind : 'artifact', key]),
        saved: !!node.bookmarked, date: node.created_time,
        search: normalize([name, title, text, author].join(' ')),
      })
    }
    if (node.type === 'bot') {
      const body = spokenText(node)
      if (body) add('answer', node.parentId ?? node.id, -1, answerTitle(body), body)
      continue
    }
    node.parts.forEach((part, index) => {
      if (part.type === 'attachment' && !part.payload.omitted && imageTypes.has(part.payload.mime)) {
        add('image', part.payload.id, index, part.payload.name)
      }
      const artifact = revisions.get(part)
      if (artifact) add(artifact.type, artifact.id, index, artifact.title,
        typeof artifact.content === 'string' ? artifact.content : JSON.stringify(artifact.content))
    })
  }
  return works
}

export function workGroups(works: Work[], query: string, favorites: boolean) {
  const groups = new Map<string, Work[]>()
  const filter = normalize(query.trim())
  for (const item of works) {
    const versions = groups.get(item.group)
    if (versions) versions.push(item)
    else groups.set(item.group, [item])
  }
  return Array.from(groups.values()).flatMap(versions => {
    versions.sort((a, b) => a.date - b.date)
    const matching = versions.filter(item => (item.kind !== 'answer' && !favorites || item.saved) && item.search.includes(filter))
    const latest = matching.at(-1)
    return latest ? [{ latest, versions: versions.filter(item => item.kind !== 'answer' || item.saved) }] : []
  }).sort((a, b) => b.latest.date - a.latest.date)
}

// The catalog holds no attachment bytes. Load just the selected message and
// reconstruct the revision from its ancestors, never the chat's current leaf.
export function openWork(tree: MessageTree, work: Work) {
  const { byId } = indexNodes(tree.nodes)
  const node = byId.get(work.nodeId)
  if (!node) return
  if (work.kind === 'answer') {
    if (node.type === 'bot') return { message: { ...node, parts: textParts(spokenText(node)) } }
    return
  }
  const part = node.parts[work.part]
  if (node.type !== 'tool' || !part) return
  if (work.kind === 'image') {
    if (part.type === 'attachment' && !part.payload.omitted && imageTypes.has(part.payload.mime)) {
      return { message: { ...node, parts: [part] } }
    }
    return
  }
  const revisions: ArtifactRevisions = new WeakMap()
  readArtifacts(pathTo(byId, node.id), undefined, revisions)
  const artifact = revisions.get(part)
  if (artifact) return { artifact }
}
