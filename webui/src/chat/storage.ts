import { libraries, pdfAttachmentIds } from './accountDB.ts'
import { withLibrary } from './localUsers.ts'
import { messageText, newChatId, type LegacyMessage, type Conversation, type HistoryItem, type Project } from './types.ts'
import { emptyTree, fromLinearHistory, updateBranch, upgradeMessage, type MessageNode, type MessageTree } from './messageTree.ts'

type LegacyNode = LegacyMessage & Pick<MessageNode, 'id' | 'parentId'>
type StoredTree = Omit<MessageTree, 'nodes'> & { nodes: (MessageNode | LegacyNode)[] }
type StoredChat = (Conversation | (Omit<Conversation, 'messages'> & { tree: StoredTree })) & { projectId?: string; pdfIds?: string[] }

function readTree(chat: StoredChat): MessageTree {
  if (!('tree' in chat)) return fromLinearHistory(chat.messages)
  return { ...chat.tree, nodes: chat.tree.nodes.map(node => 'parts' in node ? node : upgradeMessage(node)) }
}

type StoredProject = Project & { pdfIds: string[] }
const changed = 'This project changed. Reopen the chat before sending.'

export function checkHistoryStorage() {
  return withLibrary(['chats'], 'readwrite', ({ tx, owner }) => {
    const store = tx.objectStore('chats')
    // Numeric keys cannot collide with a chat's string key.
    store.add({ owner, key: -1 })
    store.delete([owner, -1])
  })
}

export async function listHistory(): Promise<HistoryItem[]> {
  const items: HistoryItem[] = []
  await withLibrary(['chats'], 'readonly', ({ store }) => {
    store('chats').each<StoredChat>(chat => items.push({
      id: chat.id, projectId: chat.projectId, name: chat.name || 'New Chat',
      date: ('tree' in chat ? chat.tree.nodes : chat.messages).at(-1)?.created_time ?? 0,
    }))
  })
  return items.sort((a, b) => b.date - a.date)
}

export function loadHistory(id: string) {
  return withLibrary<MessageTree>(['chats'], 'readonly', ({ store, done }) => {
    store('chats').get<StoredChat>(id, chat => done(chat ? readTree(chat) : emptyTree()))
  })
}

// Change only the annotation on the latest stored node. Reading a work from a
// different branch must not change the conversation's selected continuation.
export function setBookmark(chatId: string, nodeId: string, value: boolean) {
  return withLibrary(['chats'], 'readwrite', ({ store, tx }) => {
    const chats = store('chats')
    chats.get<StoredChat>(chatId, chat => {
      if (!chat) return tx.abort()
      const tree = readTree(chat)
      const node = tree.nodes.find(item => item.id === nodeId)
      if (!node || node.type === 'user') return tx.abort()
      if (value) node.bookmarked = true
      else delete node.bookmarked
      chats.put({ id: chat.id, uid: chat.uid, name: chat.name, projectId: chat.projectId,
        pdfIds: chat.pdfIds ?? pdfAttachmentIds(tree.nodes), tree })
    })
  })
}

// Merge the new or streaming node and the selected edge atomically. Two tabs can
// fork the same conversation without replacing each other's descendants.
export function saveBranch(id: string, leafId: string, edge: MessageNode, writeNode: boolean, signal?: AbortSignal, allowCreate = true, projectId?: string) {
  return withLibrary<MessageTree>(projectId && allowCreate ? ['chats', 'folders'] : ['chats'], 'readwrite', ({ tx, store, done }) => {
    const chats = store('chats')
    chats.get<StoredChat>(id, previous => {
      const tree = previous ? readTree(previous) : emptyTree()
      if ((edge.parentId && !tree.nodes.some(node => node.id === edge.parentId)) || (!previous && (!writeNode || !allowCreate))) {
        return tx.abort()
      }
      const saved = updateBranch(tree, leafId, edge, writeNode)
      const first = saved.nodes[0]
      const name = previous?.name || messageText(first) || first.parts.find(part => part.type === 'attachment')?.payload.name || 'New Chat'
      const folder = previous ? previous.projectId : projectId
      if (!previous && folder) store('folders').require(folder)
      chats.put({ id, uid: previous?.uid ?? 'local_user', name, tree: saved, pdfIds: pdfAttachmentIds(saved.nodes), projectId: folder })
      done(saved)
    })
  }, signal)
}

// Chat, project and PDF writes lock the same stores. A late upload either commits
// before deletion or sees that the last owner has already gone.
function checkPdf(tx: IDBTransaction, owner: string, attachmentId: string, action: (used: boolean) => void) {
  const key = owner + '/' + attachmentId
  const project = tx.objectStore('folders').index('pdfIds').getKey(key)
  const chat = tx.objectStore('chats').index('pdfIds').getKey(key)
  chat.onsuccess = () => action(chat.result !== undefined || project.result !== undefined)
}
function cleanFiles(tx: IDBTransaction, owner: string, ids: string[] = []) {
  for (const id of ids) checkPdf(tx, owner, id, used => {
    if (used) return
    const files = tx.objectStore('references')
    const refs = files.index('attachmentId').getAllKeys([owner, id])
    refs.onsuccess = () => { for (const key of refs.result) files.delete(key) }
  })
}

export function deleteHistory(ids: string | string[]) {
  return withLibrary(libraries, 'readwrite', ({ store, tx, owner }) => {
    const chats = store('chats')
    for (const id of typeof ids === 'string' ? [ids] : ids) {
      chats.get<StoredChat>(id, previous => cleanFiles(tx, owner, previous?.pdfIds))
      chats.remove(id)
    }
  })
}

export type BackupChat = { id: string; name: string; tree: MessageTree }
export type ConflictMode = 'skip' | 'copy' | 'replace'

export async function importHistory(records: BackupChat[], mode: ConflictMode, reviewed: Set<string>) {
  const saved: string[] = []
  await withLibrary(libraries, 'readwrite', ({ store, tx, owner }) => {
    const chats = store('chats')
    for (const record of records) chats.get<StoredChat>(record.id, previous => {
      if (previous && (mode === 'skip' || !reviewed.has(record.id))) return
      const id = previous && mode === 'copy' ? newChatId() : record.id
      const next = { ...record, id, uid: 'local_user', pdfIds: pdfAttachmentIds(record.tree.nodes) }
      if (previous && mode === 'replace') {
        chats.put({ ...next, projectId: previous.projectId })
        cleanFiles(tx, owner, previous.pdfIds)
      } else chats.add(next)
      saved.push(id)
    })
  })
  return saved
}

interface FileReference { fileId: string; expiresAt: number | null }
export function readFileReference(key: string) {
  return withLibrary<FileReference | undefined>(['references'], 'readonly', ({ store, done }) => {
    store('references').get<FileReference>(key, done)
  })
}
export function writeFileReference(key: string, ref: FileReference, attachmentId: string) {
  return withLibrary(libraries, 'readwrite', ({ store, tx, owner }) => {
    checkPdf(tx, owner, attachmentId, used => {
      if (used) store('references').put({ id: key, attachmentId, ...ref })
    })
  })
}

export async function listProjects() {
  const projects: Project[] = []
  await withLibrary(['folders'], 'readonly', ({ store }) => {
    store('folders').each<Project>(project => projects.push(project))
  })
  return projects.sort((a, b) => b.revision - a.revision)
}
export async function saveProject(input: Project) {
  const name = input.name.trim()
  if (!name) throw new Error('Enter a project name.')
  const project = { ...input, name, instructions: input.instructions.trim(), revision: Math.max(Date.now(), input.revision + 1) }
  const pdfIds = input.files.filter(file => file.payload.mime === 'application/pdf').map(file => file.payload.id)
  await withLibrary(libraries, 'readwrite', ({ store, tx, owner }) => {
    const projects = store('folders')
    projects.get<StoredProject>(input.id, previous => {
      if ((previous?.revision ?? 0) !== input.revision) return tx.abort()
      projects.put({ ...project, pdfIds })
      cleanFiles(tx, owner, previous?.pdfIds)
    })
  })
  return project
}

export function deleteProject(project: Project) {
  return withLibrary(libraries, 'readwrite', ({ store, tx, owner }) => {
    const projects = store('folders')
    const chats = store('chats')
    projects.get<StoredProject>(project.id, previous => {
      if (previous?.revision !== project.revision) return tx.abort()
      projects.remove(project.id)
      cleanFiles(tx, owner, previous.pdfIds)
      chats.each<StoredChat>(chat => chats.put({ ...chat, projectId: undefined }), project.id)
    })
  })
}

export function moveChats(ids: string[], projectId?: string) {
  return withLibrary(['chats', 'folders'], 'readwrite', ({ store, tx }) => {
    if (projectId) store('folders').require(projectId)
    const chats = store('chats')
    for (const id of ids) chats.get<StoredChat>(id, previous => {
      if (!previous) return tx.abort()
      chats.put({ ...previous, projectId })
    })
  })
}

export function chatProject(id: string, expected: Project) {
  return withLibrary<Project>(['chats', 'folders'], 'readonly', ({ store, done }) => {
    store('chats').get<StoredChat>(id, chat => {
      if (chat?.projectId !== expected.id) throw new Error(changed)
      store('folders').get<Project>(expected.id, project => {
        if (project?.revision !== expected.revision) throw new Error(changed)
        done(project)
      })
    })
  })
}

export interface StoredConversation extends HistoryItem { tree: MessageTree }
export type HistoryScope = { projectId?: string; excludeId?: string }

// Only manual UI search may omit project scope. Every path is still user-scoped.
export function visitChats(scope: HistoryScope | undefined, signal: AbortSignal, visit: (chat: StoredConversation) => void, id?: string) {
  return withLibrary(['chats'], 'readonly', ({ store }) => {
    const chats = store('chats')
    if (scope?.excludeId) chats.get<StoredChat>(scope.excludeId, owner => {
      if (!owner || owner.projectId !== scope.projectId) throw new Error(changed)
    })
    function read(chat?: StoredChat) {
      signal.throwIfAborted()
      if (chat && (!scope || (chat.projectId === scope.projectId && chat.id !== scope.excludeId))) {
        const tree = readTree(chat)
        visit({ id: chat.id, projectId: chat.projectId, name: chat.name, date: tree.nodes.at(-1)?.created_time ?? 0, tree })
      }
    }
    if (id) chats.get<StoredChat>(id, read)
    else chats.each<StoredChat>(read, scope?.projectId)
  }, signal)
}
