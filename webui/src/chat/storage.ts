import type { Conversation, HistoryItem } from './types'
import { emptyTree, fromLinearHistory, type MessageNode, type MessageTree } from './messageTree'

type StoredChat = Conversation | (Omit<Conversation, 'messages'> & { tree: MessageTree })

function readTree(chat: StoredChat): MessageTree {
  return 'tree' in chat ? chat.tree : fromLinearHistory(chat.messages)
}

let connection: Promise<IDBDatabase> | undefined

function openDatabase() {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      // Version 2 could contain only one store, depending on which feature ran first.
      const request = indexedDB.open('MeowssengerDB', 3)
      request.onupgradeneeded = () => {
        const db = request.result
        for (const store of ['chatHistory', 'files']) {
          if (!db.objectStoreNames.contains(store)) db.createObjectStore(store, { keyPath: 'id' })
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
      request.onerror = () => {
        connection = undefined
        reject(request.error)
      }
    })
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

export async function listHistory(): Promise<HistoryItem[]> {
  const chats = await transact<StoredChat[]>('chatHistory', 'readonly', store => store.getAll())
  return chats.map(chat => ({
    id: chat.id,
    name: chat.name || 'New Chat',
    date: ('tree' in chat ? chat.tree.nodes : chat.messages).at(-1)?.created_time ?? 0,
  })).sort((a, b) => b.date - a.date)
}

export async function loadHistory(id: string) {
  const chat = await transact<StoredChat | undefined>('chatHistory', 'readonly', store => store.get(id))
  return chat ? readTree(chat) : emptyTree()
}

// Merge the new immutable node and the selected edge atomically. Two tabs can
// fork the same conversation without replacing each other's descendants.
export async function saveBranch(id: string, leafId: string, edge: MessageNode, append: boolean) {
  const db = await openDatabase()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('chatHistory', 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('Could not save branch'))
    const store = tx.objectStore('chatHistory')
    const request: IDBRequest<StoredChat | undefined> = store.get(id)
    request.onsuccess = () => {
      const previous = request.result
      const tree = previous ? readTree(previous) : emptyTree()
      if (!previous && (edge.parentId !== null || !append)) {
        tx.abort()
        return
      }
      if (append && !tree.nodes.some(node => node.id === edge.id)) tree.nodes.push(edge)
      if (edge.parentId) tree.preferred[edge.parentId] = edge.id
      tree.leafId = leafId
      store.put({ id, uid: previous?.uid ?? 'local_user', name: previous?.name || tree.nodes[0]?.content || 'New Chat', tree })
    }
  })
}

export function deleteHistory(id: string) {
  return transact('chatHistory', 'readwrite', store => store.delete(id))
}

export function saveFile(id: string, file: File) {
  return transact('files', 'readwrite', store => store.add({
    id, name: file.name, type: file.type, lastModified: file.lastModified, handle: file,
  }))
}
