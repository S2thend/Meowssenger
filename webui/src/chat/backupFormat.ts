import { messageText, newChatId, type AttachmentPart, type MessagePart } from './types.ts'
import type { MessageNode, MessageTree } from './messageTree.ts'
import type { BackupChat } from './storage.ts'
import { maxPromptName } from './systemPrompts.ts'

export const extensions: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp',
  'application/pdf': 'pdf', 'text/plain': 'txt', 'image/svg+xml': 'svg',
}

export function check(ok: unknown, message = 'Invalid Meowssenger backup.'): asserts ok {
  if (!ok) throw new Error(message)
}

export function object(value: unknown): asserts value is Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value))
}

export function identifier(value: unknown): asserts value is string {
  check(typeof value === 'string' && /^[a-zA-Z0-9_-]+$/.test(value) && !(value in Object.prototype))
}

function speakerName(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= maxPromptName && !/[\r\n]/.test(value)
}

export function chatName(tree: MessageTree) {
  const first = tree.nodes[0]
  return messageText(first) || first.parts.find(part => part.type === 'attachment')?.payload.name || 'New Chat'
}

function validatePart(part: unknown): asserts part is Exclude<MessagePart, AttachmentPart> {
  object(part)
  const data = part.payload
  object(data)
  switch (part.type) {
    case 'text':
      check(typeof data.text === 'string')
      break
    case 'metadata':
      check(typeof part.source === 'string')
      check((data.type === 'thinking' && typeof data.thinking === 'string' && typeof data.signature === 'string')
        || (data.type === 'redacted_thinking' && typeof data.data === 'string')
        || (data.type === 'reasoning_content' && typeof data.text === 'string'))
      break
    case 'tool_call':
    case 'tool_output':
      check(typeof data.tool_call_id === 'string' && typeof data.tool_name === 'string')
      if (part.type === 'tool_call') object(data.arguments)
      else {
        check(typeof data.is_error === 'boolean' && Array.isArray(data.content))
        for (const block of data.content) {
          object(block)
          check(block.type === 'text' && typeof block.text === 'string')
        }
      }
      break
    default: check(false)
  }
}

type ReadFile = (path: string, mime: string) => Promise<string>

async function attachment(value: unknown, readFile?: ReadFile): Promise<AttachmentPart['payload']> {
  object(value)
  const { id, name, mime, omitted, data, file } = value
  identifier(id)
  check(typeof name === 'string' && typeof mime === 'string' && Object.hasOwn(extensions, mime))
  if (omitted === true) {
    check(data === undefined && file === undefined)
    return { id, name, mime, omitted: true }
  }
  check(omitted === undefined)
  if (readFile) {
    check(data === undefined && typeof file === 'string' && /^attachments\/[a-f0-9]{64}\.[a-z]+$/.test(file))
    return { id, name, mime, data: await readFile(file, mime) }
  }
  check(file === undefined && typeof data === 'string')
  if (mime !== 'text/plain' && mime !== 'image/svg+xml') {
    try { check(atob(data).length) } catch { throw new Error('Invalid attachment data.') }
  }
  return { id, name, mime, data }
}

// A local attachment ID can have a cached remote PDF handle. Remap it on
// import, preserving shared references between edits of the same message.
export async function decodeChat(value: unknown, readFile?: ReadFile): Promise<BackupChat> {
  object(value)
  check(value.version === 1)
  const { id, name, tree } = value
  identifier(id)
  object(tree)
  check(Array.isArray(tree.nodes) && tree.nodes.length)
  const nodes: MessageNode[] = []
  const userIds = new Set<string>()
  const parents = new Map<string, string | null>()
  const files = new Map<string, AttachmentPart['payload']>()
  for (const node of tree.nodes) {
    object(node)
    identifier(node.id)
    // Appends always follow their parent. This also rules out cycles.
    check(!parents.has(node.id) && (node.parentId === null || (typeof node.parentId === 'string' && parents.has(node.parentId))))
    parents.set(node.id, node.parentId)
    check(node.type === 'user' || node.type === 'bot' || node.type === 'tool')
    check(typeof node.created_time === 'number' && Number.isFinite(new Date(node.created_time).getTime()))
    check(node.edited === undefined || typeof node.edited === 'boolean')
    check(node.assistantName === undefined || (node.type === 'bot' && speakerName(node.assistantName)))
    check(node.assistantId === undefined || (node.type === 'bot' && typeof node.assistantId === 'string' && /^[a-zA-Z0-9_-]+$/.test(node.assistantId)))
    let recipient: MessageNode['recipient']
    if (node.recipient !== undefined) {
      object(node.recipient)
      const { id, name } = node.recipient
      check(node.type === 'user' && typeof id === 'string' && /^[a-zA-Z0-9_-]+$/.test(id) && speakerName(name))
      recipient = { id, name }
    }
    check(node.questionOnly === undefined || (node.questionOnly === true && (node.type === 'user' ||
      (node.type === 'bot' && node.parentId !== null && userIds.has(node.parentId)))))
    check(node.bookmarked === undefined || (node.bookmarked === true && node.type !== 'user'))
    check(node.group === undefined || (node.group === true && node.type !== 'tool'))
    if (node.type === 'user') userIds.add(node.id)
    check(Array.isArray(node.parts))
    const parts: MessagePart[] = []
    for (const part of node.parts) {
      object(part)
      if (part.type !== 'attachment') {
        validatePart(part)
        parts.push(part)
        continue
      }
      const file = await attachment(part.payload, readFile)
      const previous = files.get(file.id)
      if (previous) check(previous.name === file.name && previous.mime === file.mime && previous.data === file.data)
      const payload = previous ?? { ...file, id: newChatId() }
      files.set(file.id, payload)
      parts.push({ type: 'attachment', payload })
    }
    nodes.push({ id: node.id, parentId: node.parentId, type: node.type, created_time: node.created_time, parts,
      ...(node.assistantName && { assistantName: node.assistantName }),
      ...(node.assistantId && { assistantId: node.assistantId }),
      ...(recipient && { recipient }),
      ...(node.questionOnly && { questionOnly: true }),
      ...(node.bookmarked && { bookmarked: true }),
      ...(node.group && { group: true }),
      ...(node.edited === undefined ? {} : { edited: node.edited }) })
  }
  check(typeof tree.leafId === 'string' && parents.has(tree.leafId))
  object(tree.preferred)
  const preferred: Record<string, string> = {}
  for (const [parent, child] of Object.entries(tree.preferred)) {
    check(typeof child === 'string' && parents.get(child) === parent)
    preferred[parent] = child
  }
  const restored = { nodes, preferred, leafId: tree.leafId }
  check(name === undefined || typeof name === 'string')
  return { id, name: name || chatName(restored), tree: restored }
}
