export interface Message {
  type: 'user' | 'bot'
  content: string
  created_time: number
  edited?: boolean
}

export interface Conversation {
  id: string
  uid: string
  name: string
  messages: Message[]
}

export interface HistoryItem {
  id: string
  name: string
  date: number
}

export function newChatId() {
  return crypto.randomUUID().replaceAll('-', '')
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
