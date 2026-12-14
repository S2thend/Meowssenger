import { userContent } from './attachments.ts'
import type { AttachmentPart, Message, MessagePart } from './types.ts'
import type { ModelSettings } from './settings'
import type { SystemPrompt } from './systemPrompts'
import { safeToolArguments, statusToolName } from './settingsRequests.ts'

type Text = { type: 'text'; text: string }
type ToolCall = { type: 'toolCall'; id: string; name: string; arguments: Record<string, unknown> }
type Reasoning = Extract<MessagePart, { type: 'metadata' }>['payload']
type AssistantBlock = ToolCall | Text | Reasoning
type Assistant = { role: 'assistant'; content: AssistantBlock[]; timestamp: number }
type ToolResult = { role: 'toolResult'; toolCallId: string; toolName: string; content: Text[]; isError: boolean; timestamp: number; details?: { routeGeometry?: unknown; generatedImage?: AttachmentPart } }
type User = { role: 'user'; content: ReturnType<typeof userContent>; timestamp: number }

function source(model: ModelSettings) {
  return JSON.stringify([model.api, model.baseUrl, model.id])
}

export function recordMessage(message: Assistant | ToolResult, model: ModelSettings): Message {
  if (message.role === 'toolResult') {
    // Store image bytes alongside the result for display and backup. Replay only sends tool_output.
    // Retrieval snippets are for this reply only. Don't copy another chat into backups or future turns.
    const recall = ['search_chat_history', 'read_chat_history'].includes(message.toolName)
    const image = message.toolName === 'generate_image' && !message.isError && message.details?.generatedImage
    return {
      type: 'tool', created_time: message.timestamp,
      parts: [{ type: 'tool_output', payload: {
        tool_call_id: message.toolCallId, tool_name: message.toolName,
        content: message.toolName === statusToolName && !message.isError
          ? [{ type: 'text', text: 'Settings status was available only during that reply.' }]
          : recall && !message.isError
          ? [{ type: 'text', text: 'History results were available only during that reply.' }] : message.content,
        is_error: message.isError,
        // Keep exact geometry locally and out of the model's context on replay.
        ...(message.toolName === 'plan_world_route' && message.details?.routeGeometry
          ? { routeGeometry: message.details.routeGeometry } : {}),
      } }, ...(image ? [image] : [])],
    }
  }
  const parts = message.content.map((block): MessagePart => {
    if (block.type === 'text') return { type: 'text', payload: { text: block.text } }
    if (block.type === 'toolCall') return { type: 'tool_call', payload: {
      tool_call_id: block.id, tool_name: block.name, arguments: safeToolArguments(block.name, block.arguments),
    } }
    return { type: 'metadata', source: source(model), payload: block }
  })
  return { type: 'bot', created_time: message.timestamp, parts }
}

// Keep signatures, file blocks, assistant output and tool pairs intact. One
// label on a user turn attributes the whole answer, including tool rounds.
// The current profile comes last and is never persisted into the transcript.
function groupContent(content: User['content'], replyBy: string, profile?: string): User['content'] {
  const turn = { replyBy, ...(profile && { profile }) }
  if (typeof content === 'string') return JSON.stringify({ from: 'user', message: content, ...turn })
  return [...content.map(block => block.type === 'text'
    ? { ...block, text: JSON.stringify({ message: block.text }) } : block),
    { type: 'text', text: JSON.stringify({ from: 'user', ...turn }) }]
}

// A fork can end between two tool results. Mark unanswered calls in the outgoing
// protocol only, so resuming never executes a historic call or borrows a sibling's result.
export function replayMessages(history: Message[], model: ModelSettings, pdfRefs?: Map<string, string>, speaker?: SystemPrompt) {
  const messages: (User | Assistant | ToolResult)[] = []
  const pending = new Map<string, ToolCall>()
  for (const [index, node] of history.entries()) {
    const timestamp = node.created_time
    if (node.type === 'tool') {
      for (const part of node.parts) {
        if (part.type !== 'tool_output') continue
        const result = part.payload
        if (!pending.delete(result.tool_call_id)) continue
        messages.push({ role: 'toolResult', toolCallId: result.tool_call_id, toolName: result.tool_name,
          content: result.content, isError: result.is_error, timestamp })
      }
      continue
    }
    for (const call of pending.values()) {
      messages.push({ role: 'toolResult', toolCallId: call.id, toolName: call.name, isError: true, timestamp,
        content: [{ type: 'text', text: 'No tool result is available on this conversation branch.' }] })
    }
    pending.clear()
    if (node.type === 'user') {
      const raw = userContent(node, model.api, pdfRefs)
      const current = index === history.length - 1
      const author = current ? speaker?.name : history[index + 1]?.assistantName ?? node.recipient?.name
      const content = speaker ? groupContent(raw, author ?? 'assistant', current ? speaker.text : undefined) : raw
      messages.push({ role: 'user', content, timestamp })
      continue
    }
    const content: AssistantBlock[] = []
    for (const part of node.parts) {
      if (part.type === 'text') content.push({ type: 'text', text: part.payload.text })
      if (part.type === 'metadata' && part.source === source(model)) content.push(part.payload)
      if (part.type === 'tool_call') {
        const call: ToolCall = { type: 'toolCall', id: part.payload.tool_call_id,
          name: part.payload.tool_name, arguments: safeToolArguments(part.payload.tool_name, part.payload.arguments) }
        content.push(call)
        pending.set(call.id, call)
      }
    }
    if (content.length) messages.push({ role: 'assistant', content, timestamp })
  }
  return messages
}
