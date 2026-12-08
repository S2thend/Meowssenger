import { messageText, type LegacyMessage, type Conversation, type HistoryItem } from './types.ts'
import { emptyTree, fromLinearHistory, updateBranch, upgradeMessage, type MessageNode, type MessageTree } from './messageTree.ts'

type LegacyNode = LegacyMessage & Pick<MessageNode, 'id' | 'parentId'>
type StoredTree = Omit<MessageTree, 'nodes'> & { nodes: (MessageNode | LegacyNode)[] }
type StoredChat = Conversation | (Omit<Conversation, 'messages'> & { tree: StoredTree })

function readTree(chat: StoredChat): MessageTree {
  if (!('tree' in chat)) return fromLinearHistory(chat.messages)
  return { ...chat.tree, nodes: chat.tree.nodes.map(node => 'parts' in node ? node : upgradeMessage(node)) }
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
    id: chat.id,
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
export async function saveBranch(id: string, leafId: string, edge: MessageNode, writeNode: boolean, signal?: AbortSignal) {
  const db = await openDatabase()
  signal?.throwIfAborted()
  return new Promise<MessageTree>((resolve, reject) => {
    let saved: MessageTree
    const tx = db.transaction('chatHistory', 'readwrite')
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
      if ((edge.parentId && !tree.nodes.some(node => node.id === edge.parentId)) || (!writeNode && !previous)) {
        tx.abort()
        return
      }
      saved = updateBranch(tree, leafId, edge, writeNode)
      const first = saved.nodes[0]
      const name = previous?.name || messageText(first) || first.parts.find(part => part.type === 'attachment')?.payload.name || 'New Chat'
      store.put({ id, uid: previous?.uid ?? 'local_user', name, tree: saved })
    }
  })
}

export function deleteHistory(id: string) {
  return transact('chatHistory', 'readwrite', store => store.delete(id))
}

interface FileReference { fileId: string; expiresAt: number | null }

export function readFileReference(key: string) {
  return transact<FileReference | undefined>('files', 'readonly', store => store.get(key))
}

export function writeFileReference(key: string, ref: FileReference) {
  return transact('files', 'readwrite', store => store.put({ id: key, ...ref }))
}
