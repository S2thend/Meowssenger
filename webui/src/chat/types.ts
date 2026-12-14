export interface LegacyMessage {
  type: 'user' | 'bot'
  content: string
  created_time: number
  edited?: boolean
}

type TextBlock = { type: 'text'; text: string }
type ReasoningBlock =
  | { type: 'thinking'; thinking: string; signature: string }
  | { type: 'redacted_thinking'; data: string }
  | { type: 'reasoning_content'; text: string }

export type AttachmentPart = {
  type: 'attachment'
  payload: { id: string; name: string; mime: string } & (
    | { data: string; omitted?: never }
    | { omitted: true; data?: never }
  )
}

export type MessagePart =
  | AttachmentPart
  | { type: 'text'; payload: { text: string } }
  | { type: 'metadata'; source: string; payload: ReasoningBlock }
  | { type: 'tool_call'; payload: { tool_call_id: string; tool_name: string; arguments: Record<string, unknown> } }
  | { type: 'tool_output'; payload: { tool_call_id: string; tool_name: string; content: TextBlock[]; is_error: boolean; routeGeometry?: unknown } }

export interface Message {
  type: 'user' | 'bot' | 'tool'
  assistantName?: string
  /** Local metadata, never added to the provider's messages. */
  assistantId?: string
  /** The intended recipient survives a failed request. Once a reply exists
   * its own byline wins, since one question can have several answers. */
  recipient?: { id: string; name: string }
  /** Local turn mode. Anonymous legacy messages use single-cat mode. */
  group?: true
  questionOnly?: true
  bookmarked?: true
  parts: MessagePart[]
  created_time: number
  edited?: boolean
}

export function textParts(text: string): MessagePart[] {
  return text ? [{ type: 'text', payload: { text } }] : []
}

export function messageText(message: Message) {
  return message.parts.flatMap(part => part.type === 'text' ? [part.payload.text] : []).join('')
}

export interface Conversation {
  id: string
  uid: string
  name: string
  messages: LegacyMessage[]
}

export interface Project {
  id: string
  name: string
  instructions: string
  files: AttachmentPart[]
  revision: number
}

export interface HistoryItem {
  projectId?: string
  id: string
  name: string
  date: number
}

export function newChatId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
