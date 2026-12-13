import { messageText, newChatId, type LegacyMessage, type Conversation, type HistoryItem, type Project } from './types.ts'
import { emptyTree, fromLinearHistory, updateBranch, upgradeMessage, type MessageNode, type MessageTree } from './messageTree.ts'

type LegacyNode = LegacyMessage & Pick<MessageNode, 'id' | 'parentId'>
type StoredTree = Omit<MessageTree, 'nodes'> & { nodes: (MessageNode | LegacyNode)[] }
type StoredChat = (Conversation | (Omit<Conversation, 'messages'> & { tree: StoredTree })) & { projectId?: string }

function readTree(chat: StoredChat): MessageTree {
  if (!('tree' in chat)) return fromLinearHistory(chat.messages)
  return { ...chat.tree, nodes: chat.tree.nodes.map(node => 'parts' in node ? node : upgradeMessage(node)) }
}

function pdfAttachmentIds(nodes: StoredTree['nodes']) {
  const ids = new Set<string>()
  for (const node of nodes) {
    if (!('parts' in node)) continue
    for (const part of node.parts) {
      if (part.type === 'attachment' && !part.payload.omitted && part.payload.mime === 'application/pdf') ids.add(part.payload.id)
    }
  }
  return [...ids]
}

// Version 3 encoded [endpoint, account hash, attachment ID] in the primary key.
// Earlier file-picker entries have standalone IDs and no conversation owner.
function legacyReferenceAttachment(key: IDBValidKey) {
  if (typeof key !== 'string' || !key.startsWith('[')) return
  try {
    const parts: unknown = JSON.parse(key)
    if (Array.isArray(parts) && parts.length === 3 && parts.every(part => typeof part === 'string')) {
      return parts[2] as string
    }
  } catch { /* Unrecognized keys do not identify a PDF reference. */ }
}

let connection: Promise<IDBDatabase> | undefined

function openDatabase() {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      // Version 2 could contain only one store, depending on which feature ran first.
      const request = indexedDB.open('MeowssengerDB', 5)
      request.onupgradeneeded = event => {
        const db = request.result
        for (const store of ['chatHistory', 'files']) {
          if (!db.objectStoreNames.contains(store)) db.createObjectStore(store, { keyPath: 'id' })
        }
        const tx = request.transaction!
        const chats = tx.objectStore('chatHistory')
        const files = tx.objectStore('files')
        const projects = db.createObjectStore('projects', { keyPath: 'id' })
        projects.createIndex('pdfIds', 'pdfIds', { multiEntry: true })
        chats.createIndex('projectId', 'projectId')
        if (event.oldVersion >= 4) return
        chats.createIndex('pdfIds', 'pdfIds', { multiEntry: true })
        files.createIndex('attachmentId', 'attachmentId')
        const oldChats = chats.openCursor()
        oldChats.onsuccess = () => {
          const cursor = oldChats.result
          if (!cursor) return
          const chat: StoredChat = cursor.value
          const pdfIds = 'tree' in chat ? pdfAttachmentIds(chat.tree.nodes) : []
          if (pdfIds.length) cursor.update({ ...chat, pdfIds })
          cursor.continue()
        }
        const oldFiles = files.openCursor()
        oldFiles.onsuccess = () => {
          const cursor = oldFiles.result
          if (!cursor) return
          const attachmentId = legacyReferenceAttachment(cursor.primaryKey)
          if (attachmentId && typeof cursor.value.fileId === 'string') cursor.update({ ...cursor.value, attachmentId })
          cursor.continue()
        }
      }
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => {
          db.close()
          connection = undefined
        }
        resolve(db)
      }
      request.onerror = () => reject(request.error)
    })
    // Some browsers throw synchronously when storage access is denied.
    connection.catch(() => { connection = undefined })
  }
  return connection
}

async function transact<T>(name: string, mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await openDatabase()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(name, mode)
    const request = action(tx.objectStore(name))
    tx.oncomplete = () => resolve(request.result)
    tx.onabort = () => reject(tx.error ?? new Error('Storage transaction aborted'))
  })
}

// Exercise an actual transaction. Some environments expose indexedDB but deny writes.
export async function checkHistoryStorage() {
  let timer: ReturnType<typeof setTimeout> | undefined
  const probe = async () => {
    const db = await openDatabase()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('chatHistory', 'readwrite')
      const store = tx.objectStore('chatHistory')
      const id = '__meow_storage_probe__'
      // A numeric probe key cannot collide with a chat's string key.
      const key = -1
      store.add({ id: key, marker: id })
      const read = store.get(key)
      read.onsuccess = () => {
        if (read.result?.marker !== id) tx.abort()
        else store.delete(key)
      }
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error ?? new Error('Chat storage is unavailable'))
    })
  }
  try {
    await Promise.race([probe(), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Chat storage did not respond')), 5000)
    })])
  } finally { clearTimeout(timer) }
}

export async function listHistory(): Promise<HistoryItem[]> {
  const chats = await transact<StoredChat[]>('chatHistory', 'readonly', store => store.getAll())
  return chats.map(chat => ({
    id: chat.id, projectId: chat.projectId,
    name: chat.name || 'New Chat',
    date: ('tree' in chat ? chat.tree.nodes : chat.messages).at(-1)?.created_time ?? 0,
  })).sort((a, b) => b.date - a.date)
}

export async function loadHistory(id: string) {
  const chat = await transact<StoredChat | undefined>('chatHistory', 'readonly', store => store.get(id))
  return chat ? readTree(chat) : emptyTree()
}

// Merge the new or streaming node and the selected edge atomically. Two tabs can
// fork the same conversation without replacing each other's descendants.
export async function saveBranch(id: string, leafId: string, edge: MessageNode, writeNode: boolean, signal?: AbortSignal, allowCreate = true, projectId?: string) {
  const db = await openDatabase()
  signal?.throwIfAborted()
  return new Promise<MessageTree>((resolve, reject) => {
    let saved: MessageTree
    const tx = db.transaction(projectId && allowCreate ? ['chatHistory', 'projects'] : 'chatHistory', 'readwrite')
    const abort = () => tx.abort()
    signal?.addEventListener('abort', abort, { once: true })
    tx.oncomplete = () => {
      signal?.removeEventListener('abort', abort)
      resolve(saved)
    }
    tx.onabort = () => {
      signal?.removeEventListener('abort', abort)
      reject(signal?.reason ?? tx.error ?? new Error('Could not save branch'))
    }
    const store = tx.objectStore('chatHistory')
    const request: IDBRequest<StoredChat | undefined> = store.get(id)
    request.onsuccess = () => {
      const previous = request.result
      const tree = previous ? readTree(previous) : emptyTree()
      if ((edge.parentId && !tree.nodes.some(node => node.id === edge.parentId)) || (!previous && (!writeNode || !allowCreate))) {
        tx.abort()
        return
      }
      saved = updateBranch(tree, leafId, edge, writeNode)
      const first = saved.nodes[0]
      const name = previous?.name || messageText(first) || first.parts.find(part => part.type === 'attachment')?.payload.name || 'New Chat'
      // A concurrent move must survive subsequent streaming writes, including a move out.
      const owner = previous ? previous.projectId : projectId
      if (!previous && owner) {
        const project = tx.objectStore('projects').getKey(owner)
        project.onsuccess = () => { if (!project.result) tx.abort() }
      }
      store.put({ id, uid: previous?.uid ?? 'local_user', name, tree: saved, pdfIds: pdfAttachmentIds(saved.nodes), projectId: owner })
    }
  })
}

// Chat, project and PDF writes lock the same stores. A late upload either commits before
// deletion (and gets cleaned up) or sees that the last owner has already gone.
async function changeLibrary(action: (chats: IDBObjectStore, files: IDBObjectStore) => void) {
  const db = await openDatabase()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['chatHistory', 'files', 'projects'], 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('The chat or project changed. Reopen it and try again.'))
    action(tx.objectStore('chatHistory'), tx.objectStore('files'))
  })
}

function removeUnownedFiles(chats: IDBObjectStore, files: IDBObjectStore, ids: string[]) {
  for (const attachmentId of ids) {
    const projectOwner = chats.transaction.objectStore('projects').index('pdfIds').getKey(attachmentId)
    const otherOwner = chats.index('pdfIds').getKey(attachmentId)
    otherOwner.onsuccess = () => {
      if (otherOwner.result !== undefined || projectOwner.result !== undefined) return
      const refs = files.index('attachmentId').getAllKeys(attachmentId)
      refs.onsuccess = () => { for (const key of refs.result) files.delete(key) }
    }
  }
}

export function deleteHistory(ids: string | string[]) {
  return changeLibrary((chats, files) => {
    for (const id of typeof ids === 'string' ? [ids] : ids) {
      const read = chats.get(id)
      chats.delete(id)
      read.onsuccess = () => removeUnownedFiles(chats, files, read.result?.pdfIds ?? [])
    }
  })
}

export type BackupChat = { id: string; name: string; tree: MessageTree }
export type ConflictMode = 'skip' | 'copy' | 'replace'

// Check conflicts inside the write transaction. Never overwrite a chat that
// appeared in another tab after the user reviewed the list.
export async function importHistory(records: BackupChat[], mode: ConflictMode, reviewed: Set<string>) {
  const saved: string[] = []
  await changeLibrary((chats, files) => {
    for (const record of records) {
      const read = chats.get(record.id)
      read.onsuccess = () => {
        const previous = read.result
        if (previous && (mode === 'skip' || !reviewed.has(record.id))) return
        const id = previous && mode === 'copy' ? newChatId() : record.id
        const next = { ...record, id, uid: 'local_user', pdfIds: pdfAttachmentIds(record.tree.nodes) }
        if (previous && mode === 'replace') {
          chats.put({ ...next, projectId: previous.projectId })
          removeUnownedFiles(chats, files, previous.pdfIds ?? [])
        } else chats.add(next)
        saved.push(id)
      }
    }
  })
  return saved
}

interface FileReference { fileId: string; expiresAt: number | null }

export function readFileReference(key: string) {
  return transact<FileReference | undefined>('files', 'readonly', store => store.get(key))
}

export function writeFileReference(key: string, ref: FileReference, attachmentId: string) {
  return changeLibrary((chats, files) => {
    const project = chats.transaction.objectStore('projects').index('pdfIds').getKey(attachmentId)
    const owner = chats.index('pdfIds').getKey(attachmentId)
    owner.onsuccess = () => {
      if (owner.result !== undefined || project.result !== undefined) files.put({ id: key, attachmentId, ...ref })
    }
  })
}

export async function listProjects() {
  const projects = await transact<Project[]>('projects', 'readonly', store => store.getAll())
  return projects.sort((a, b) => b.revision - a.revision)
}

export async function saveProject(input: Project) {
  const name = input.name.trim()
  if (!name) throw new Error('Enter a project name.')
  const project = { ...input, name, instructions: input.instructions.trim(), revision: Math.max(Date.now(), input.revision + 1) }
  const pdfIds = input.files.filter(file => file.payload.mime === 'application/pdf').map(file => file.payload.id)
  await changeLibrary((chats, files) => {
    const projects = chats.transaction.objectStore('projects')
    const read = projects.get(input.id)
    read.onsuccess = () => {
      const previous = read.result
      if ((previous?.revision ?? 0) !== input.revision) return chats.transaction.abort()
      projects.put({ ...project, pdfIds })
      removeUnownedFiles(chats, files, previous?.pdfIds ?? [])
    }
  })
  return project
}

// Removing the folder never deletes conversations, even if another tab has just moved one in.
export function deleteProject(project: Project) {
  return changeLibrary((chats, files) => {
    const projects = chats.transaction.objectStore('projects')
    const read = projects.get(project.id)
    read.onsuccess = () => {
      if (read.result?.revision !== project.revision) return chats.transaction.abort()
      projects.delete(project.id)
      removeUnownedFiles(chats, files, read.result.pdfIds)
      const rows = chats.index('projectId').openCursor(project.id)
      rows.onsuccess = () => {
        const cursor = rows.result
        if (!cursor) return
        cursor.update({ ...cursor.value, projectId: undefined })
        cursor.continue()
      }
    }
  })
}

export function moveChats(ids: string[], projectId?: string) {
  return changeLibrary(chats => {
    if (projectId) {
      const project = chats.transaction.objectStore('projects').getKey(projectId)
      project.onsuccess = () => { if (!project.result) chats.transaction.abort() }
    }
    for (const id of ids) {
      const read = chats.get(id)
      read.onsuccess = () => {
        if (!read.result) return chats.transaction.abort()
        chats.put({ ...read.result, projectId })
      }
    }
  })
}

// Recheck ownership on every turn before including any shared files or instructions.
export async function chatProject(id: string, expected: Project) {
  const db = await openDatabase()
  const tx = db.transaction(['projects', 'chatHistory'])
  const project: IDBRequest<Project | undefined> = tx.objectStore('projects').get(expected.id)
  const chat = tx.objectStore('chatHistory').get(id)
  return new Promise<Project>((resolve, reject) => {
    tx.onabort = () => reject(tx.error)
    tx.oncomplete = () => {
      if (chat.result?.projectId !== expected.id || project.result?.revision !== expected.revision) {
        reject(new Error('This project changed. Reopen the chat before sending.'))
      } else resolve(project.result)
    }
  })
}

export interface StoredConversation extends HistoryItem { tree: MessageTree }
export type HistoryScope = { projectId?: string; excludeId?: string }

// Only manual UI search may omit scope. Walk one record at a time to avoid retaining
// an entire library of attachment data during a search.
export async function visitChats(scope: HistoryScope | undefined, signal: AbortSignal, visit: (chat: StoredConversation) => void, id?: string) {
  const db = await openDatabase()
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('chatHistory')
    const store = tx.objectStore('chatHistory')
    // A move in another tab can change either side between search and read.
    // Validate the requesting chat in the same transaction as the source.
    let changed = false
    if (scope?.excludeId) {
      const owner = store.get(scope.excludeId)
      owner.onsuccess = () => {
        if (!owner.result || owner.result.projectId !== scope.projectId) {
          changed = true
          tx.abort()
        }
      }
    }
    const rows = !id && scope?.projectId ? store.index('projectId').openCursor(scope.projectId) : store.openCursor(id)
    rows.onsuccess = () => {
      if (signal.aborted) return tx.abort()
      const cursor = rows.result
      if (!cursor) return
      const chat: StoredChat = cursor.value
      if (!scope || (chat.projectId === scope.projectId && chat.id !== scope.excludeId)) {
        const tree = readTree(chat)
        visit({ id: chat.id, projectId: chat.projectId, name: chat.name, date: tree.nodes.at(-1)?.created_time ?? 0, tree })
      }
      cursor.continue()
    }
    tx.onabort = () => reject(changed ? new Error('This project changed. Reopen the chat before sending.')
      : signal.reason ?? tx.error ?? new Error('Could not read chat history.'))
    tx.oncomplete = () => resolve()
  })
}
