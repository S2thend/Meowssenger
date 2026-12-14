import type JSZip from 'jszip'
import { decodeAttachmentData } from './attachments.ts'
import { addressedTo } from './answers.ts'
import { check, decodeChat, extensions, identifier, object } from './backupFormat.ts'
import { indexNodes, pathTo, type MessageNode } from './messageTree.ts'
import type { BackupChat } from './storage.ts'
import type { AttachmentPart } from './types.ts'

export type ExportFormat = 'backup' | 'zip' | 'markdown'
type ReadBudget = { remaining: number }
type Attachment = AttachmentPart['payload']
type Source = Pick<BackupChat, 'id' | 'name'> & { load: () => Promise<BackupChat['tree']> }
type Summary = Pick<BackupChat, 'id' | 'name'> & { messageCount: number; omittedCount: number }
export type ImportEntry = Summary & { read: (budget?: ReadBudget) => Promise<BackupChat> }
type ManifestItem = Summary & { file: string; sha256: string }

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const maxBytes = 512 * 1024 * 1024
const tooLarge = 'This backup is too large. Choose fewer chats or omit attachments.'
const missingFile = 'An attachment is missing or damaged. Nothing was imported.'

async function hash(bytes: Uint8Array<ArrayBuffer>) {
  if (!crypto.subtle) {
    // Plain HTTP deployments on a local network lack Web Crypto.
    const { default: hashJs } = await import('hash.js')
    return hashJs.sha256().update(bytes).digest('hex')
  }
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

function textFile(mime: string) {
  return mime === 'text/plain' || mime === 'image/svg+xml'
}

function asBase64(bytes: Uint8Array) {
  const chunks: string[] = []
  for (let i = 0; i < bytes.length; i += 0x6000) {
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 0x6000))))
  }
  return chunks.join('')
}

function markdown(name: string, nodes: MessageNode[], links: Map<Attachment, string>) {
  const lines = ['# ' + name.replace(/[\r\n]+/g, ' ')]
  const label = (value: string) => value.replace(/[\\[\]<>*_~\x60|]/g, '\\$&')
  for (const [index, node] of nodes.entries()) {
    const recipient = addressedTo(node, nodes[index + 1])
    const speaker = node.type === 'user' ? 'User' + (recipient ? ' → @' + label(recipient) : '')
      : node.type === 'bot' ? 'Assistant' + (node.assistantName ? ' · ' + label(node.assistantName) : '') : 'Tool'
    lines.push('## ' + speaker + ' · ' + new Date(node.created_time).toISOString())
    for (const part of node.parts) {
      if (part.type === 'text') lines.push(part.payload.text)
      if (part.type === 'attachment') {
        const link = links.get(part.payload)
        const label = part.payload.name.replace(/[\\[\]]/g, '\\$&')
        lines.push(link ? '[' + label + '](../' + link + ')' : label + ' (attachment not included)')
      }
      if (part.type === 'tool_call' || part.type === 'tool_output') {
        lines.push('    ' + JSON.stringify(part.payload, null, 2).replace(/\n/g, '\n    '))
      }
    }
  }
  return lines.join('\n\n') + '\n'
}

function summary(chat: BackupChat, includeFiles: boolean): Summary {
  let omittedCount = 0
  for (const node of chat.tree.nodes) {
    for (const part of node.parts) {
      if (part.type === 'attachment' && (!includeFiles || part.payload.omitted)) omittedCount++
    }
  }
  return { id: chat.id, name: chat.name, messageCount: chat.tree.nodes.length, omittedCount }
}

export async function exportChats(sources: Source[], format: ExportFormat, includeFiles: boolean) {
  check(sources.length)
  const isMarkdown = format === 'markdown'
  const single = sources.length === 1
  const inline = single && format === 'backup'
  const zip = inline ? null : new (await import('jszip')).default()
  const paths = new Map<string, string>()
  const conversations: ManifestItem[] = []
  let size = 0
  for (const { id, name, load } of sources) {
    identifier(id)
    const tree = await load()
    check(tree.nodes.length, 'A selected chat no longer exists. Reopen the list and try again.')
    const nodes = isMarkdown ? pathTo(indexNodes(tree.nodes).byId, tree.leafId) : tree.nodes
    const links = new Map<Attachment, string>()
    if (includeFiles && zip) {
      for (const node of nodes) {
        for (const part of node.parts) {
          if (part.type !== 'attachment' || part.payload.omitted) continue
          const { data, mime } = part.payload
          const bytes = textFile(mime) ? encoder.encode(data) : decodeAttachmentData(data)
          const digest = await hash(bytes)
          let path = paths.get(digest)
          size += bytes.length
          check(size <= maxBytes, tooLarge)
          if (!path) {
            path = 'attachments/' + digest + '.' + extensions[mime]
            paths.set(digest, path)
            zip.file(path, bytes, { compression: textFile(mime) ? 'DEFLATE' : 'STORE' })
          }
          links.set(part.payload, path)
        }
      }
    }
    if (isMarkdown && zip) {
      const text = markdown(name, nodes, links)
      if (single && !links.size) return { blob: new Blob([text], { type: 'text/markdown' }), filename: 'meowssenger-' + id + '.md' }
      size += encoder.encode(text).length
      check(size <= maxBytes, tooLarge)
      zip.file('conversations/' + id + '.md', text)
      continue
    }
    const exported = nodes.map(node => ({ ...node, parts: node.parts.map(part => {
      if (part.type !== 'attachment' || (inline && includeFiles)) return part
      const { id, name, mime } = part.payload
      const file = links.get(part.payload)
      return { type: 'attachment', payload: { id, name, mime, ...(file ? { file } : { omitted: true }) } }
    }) }))
    const json = JSON.stringify({ version: 1, id, name, tree: { ...tree, nodes: exported } }, null, 2)
    if (!zip) {
      const blob = new Blob([json], { type: 'application/json' })
      check(blob.size <= maxBytes, tooLarge)
      return { blob, filename: 'meowssenger-' + id + '.json' }
    }
    const file = 'conversations/' + id + '.json'
    const bytes = encoder.encode(json)
    size += bytes.length
    check(size <= maxBytes, tooLarge)
    zip.file(file, bytes)
    conversations.push({ ...summary({ id, name, tree }, includeFiles), file, sha256: await hash(bytes) })
  }
  check(zip)
  const now = new Date().toISOString()
  if (!isMarkdown) {
    const manifest = encoder.encode(JSON.stringify({ format: 'meowssenger', version: 1, exportedAt: now, conversations }, null, 2))
    check(size + manifest.length <= maxBytes, tooLarge)
    zip.file('manifest.json', manifest)
  }
  check(Object.keys(zip.files).length < 65535, tooLarge)
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' })
  check(blob.size <= maxBytes, tooLarge)
  return { blob, filename: 'meowssenger-' + (isMarkdown ? 'markdown-' : '') + now.slice(0, 10) + '.zip' }
}

// Count actual decompressed bytes, including when ZIP headers lie about sizes.
// JSZip exposes internalStream on entries but only types the helper itself.
function readEntry(zip: JSZip, path: string, budget: ReadBudget) {
  const entry = zip.file(path)
  check(entry && entry.unsafeOriginalName === path)
  const stream = (entry as JSZip.JSZipObject & {
    internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array>
  }).internalStream('uint8array')
  return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    const chunks: Uint8Array[] = []
    let size = 0
    stream.on('data', chunk => {
      budget.remaining -= chunk.length
      if (budget.remaining < 0) {
        stream.pause()
        reject(new Error(tooLarge))
        return
      }
      size += chunk.length
      chunks.push(chunk)
    }).on('error', reject).on('end', () => {
      const bytes = new Uint8Array(size)
      let offset = 0
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
      resolve(bytes)
    }).resume()
  })
}

async function zipEntries(file: File, previewBudget: ReadBudget): Promise<ImportEntry[]> {
  const zip = await (await import('jszip')).default.loadAsync(await file.arrayBuffer())
    .catch(() => { throw new Error('Invalid Meowssenger backup.') })
  const header = await readEntry(zip, 'manifest.json', previewBudget)
  const manifest: unknown = JSON.parse(decoder.decode(header))
  object(manifest)
  check(manifest.format === 'meowssenger' && manifest.version === 1 && Array.isArray(manifest.conversations))
  check(manifest.conversations.length)
  // Preview reads only the manifest. Selected chats share a cache of checked files.
  const cache = new Map<string, { data: string; size: number }>()
  async function readFile(path: string, mime: string, budget: ReadBudget) {
    try {
      const key = (textFile(mime) ? 'text:' : 'binary:') + path
      const cached = cache.get(key)
      if (cached) {
        budget.remaining -= cached.size
        check(budget.remaining >= 0, tooLarge)
        return cached.data
      }
      const bytes = await readEntry(zip, path, budget)
      check(path.split('/')[1].split('.')[0] === await hash(bytes))
      const data = textFile(mime) ? decoder.decode(bytes) : asBase64(bytes)
      cache.set(key, { data, size: bytes.length })
      return data
    } catch (error) {
      if (error instanceof Error && error.message === tooLarge) throw error
      throw new Error(missingFile)
    }
  }
  return manifest.conversations.map((item: unknown) => {
    object(item)
    const { id, name, messageCount, omittedCount, file, sha256 } = item
    identifier(id)
    check(typeof name === 'string' && file === 'conversations/' + id + '.json')
    check(typeof messageCount === 'number' && Number.isSafeInteger(messageCount) && messageCount > 0)
    check(typeof omittedCount === 'number' && Number.isSafeInteger(omittedCount) && omittedCount >= 0)
    return { id, name, messageCount, omittedCount, async read(budget = { remaining: maxBytes }) {
      const content = await readEntry(zip, file, budget)
      check(sha256 === await hash(content))
      const chat = await decodeChat(JSON.parse(decoder.decode(content)), (path, mime) => readFile(path, mime, budget))
      check(chat.id === id && chat.name === name && chat.tree.nodes.length === messageCount
        && summary(chat, true).omittedCount === omittedCount)
      return chat
    } }
  })
}

export async function previewBackups(files: File[]): Promise<ImportEntry[]> {
  const entries: ImportEntry[] = []
  check(files.reduce((total, file) => total + file.size, 0) <= maxBytes, tooLarge)
  const budget = { remaining: maxBytes }
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) entries.push(...await zipEntries(file, budget))
    else {
      const chat = await decodeChat(JSON.parse(await file.text()))
      entries.push({ ...summary(chat, true), read: async budget => {
        if (budget) {
          budget.remaining -= file.size
          check(budget.remaining >= 0, tooLarge)
        }
        return chat
      } })
    }
  }
  check(entries.length)
  check(new Set(entries.map(entry => entry.id)).size === entries.length, 'Choose only one backup of each chat.')
  return entries
}

export class ChatReadError extends Error {
  readonly chatName: string
  constructor(name: string, cause: unknown) {
    super('Could not read chat: ' + name, { cause })
    this.chatName = name
  }
}

// Each attempt gets a new budget, so retrying with fewer chats works even
// after a missing file or an oversized selection.
export async function readSelection(entries: ImportEntry[]) {
  const budget = { remaining: maxBytes }
  const chats: BackupChat[] = []
  for (const entry of entries) {
    try { chats.push(await entry.read(budget)) }
    catch (error) { throw new ChatReadError(entry.name, error) }
  }
  return chats
}

export function download({ blob, filename }: { blob: Blob; filename: string }) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  try { link.click() } finally {
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  }
}
