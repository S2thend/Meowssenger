import { newChatId, type Message } from './types.ts'
import { isAmapRoute, routeSchema, type AmapRoute } from './amap-route.ts'

type ArtifactBody =
  | { type: 'html' | 'javascript' | 'python'; content: string }
  | { type: 'amap_route'; content: AmapRoute }

function artifactBody(type: unknown, content: unknown): ArtifactBody | null {
  if (type === 'amap_route' && isAmapRoute(content)) return { type, content }
  if ((type === 'html' || type === 'javascript' || type === 'python') && typeof content === 'string') return { type, content }
  return null
}

export type Artifact = ArtifactBody & {
  id: string
  title: string
  revision: string
}

const fields = {
  title: { type: 'string', minLength: 1 },
  type: { type: 'string', enum: ['html', 'javascript', 'python', 'amap_route'] },
  content: { anyOf: [{ type: 'string', minLength: 1 }, routeSchema] },
}
const create = 'create_artifact'
const update = 'update_artifact'
export function isArtifactTool(name: string) { return name === create || name === update }

type Args = Omit<Artifact, 'revision' | 'id'> & { id?: string }

export function readArtifacts(history: Message[]) {
  const artifacts = new Map<string, Artifact>()
  const pending = new Map<string, Extract<Message['parts'][number], { type: 'tool_call' }>['payload']>()
  for (const message of history) {
    if (message.type !== 'tool') pending.clear()
    for (const part of message.parts) {
      if (part.type === 'tool_call' && message.type === 'bot') {
        const call = part.payload
        if (isArtifactTool(call.tool_name)) pending.set(call.tool_call_id, call)
      }
      if (part.type !== 'tool_output' || message.type !== 'tool') continue
      const result = part.payload
      const call = pending.get(result.tool_call_id)
      pending.delete(result.tool_call_id)
      if (!call || call.tool_name !== result.tool_name || result.is_error) continue
      const id = result.content[0]?.text
      const { title, type, content } = call.arguments
      const body = artifactBody(type, content)
      if (!id || typeof title !== 'string' || !body) continue
      if (call.tool_name === update && (call.arguments.id !== id || !artifacts.has(id))) continue
      artifacts.delete(id)
      artifacts.set(id, { ...body, id, title, revision: result.tool_call_id })
    }
  }
  return artifacts
}

export function artifactTools(history: Message[]) {
  const ids = new Set(readArtifacts(history).keys())
  return [create, update].map(name => ({
    name,
    description: (name === create
      ? 'Create a standalone artifact in the chat preview when the user wants an interactive page or runnable program. Returns its ID.'
      : 'Replace an existing artifact on this branch using the ID returned by create_artifact. Supply the complete updated source.') +
      ' For Amap/高德 directions use type amap_route and a content object with from, to and mode. Use confirmed GCJ-02 coordinates or ask for them. HTML must be self-contained, with inline CSS/JS and no external dependencies. JavaScript and Python (Skulpt, partial Python 3 standard library) scripts can print output. For explanations just use ordinary Markdown.',
    parameters: { type: 'object', additionalProperties: false,
      properties: name === create ? fields : { ...fields, id: { type: 'string', minLength: 1 } },
      required: name === create ? Object.keys(fields) : [...Object.keys(fields), 'id'],
    },
    async execute(_callId: string, args: Args, signal: AbortSignal) {
      signal.throwIfAborted()
      if (!artifactBody(args.type, args.content)) throw new Error('Expected route parameters for amap_route or source text for a code artifact.')
      const id = name === create ? newChatId() : args.id
      if (!id || (name === update && !ids.has(id))) throw new Error('Unknown artifact ID on this branch.')
      ids.add(id)
      return { content: [{ type: 'text', text: id }], details: {} }
    },
  }))
}
