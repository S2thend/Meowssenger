import { newChatId, type Message } from './types.ts'
import { isAmapRoute, routeSchema, type AmapRoute } from './amap-route.ts'
import { MapSources, mapInstructions, mapSchema, resolveMap, type MapContent } from './map.ts'

type ArtifactBody =
  | { type: 'map'; content: MapContent }
  | { type: 'html' | 'javascript' | 'python'; content: string }
  | { type: 'amap_route'; content: AmapRoute }

function artifactBody(type: unknown, content: unknown, sources: MapSources): ArtifactBody | null {
  if (type === 'map') return { type, content: resolveMap(content, sources) }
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
  type: { type: 'string', enum: ['html', 'javascript', 'python', 'amap_route', 'map'] },
  content: { anyOf: [{ type: 'string', minLength: 1 }, routeSchema, mapSchema] },
}
const create = 'create_artifact'
const update = 'update_artifact'
export function isArtifactTool(name: string) { return name === create || name === update }

type Args = { id?: string; title: string; type: Artifact['type']; content: unknown }

export type ArtifactRevisions = WeakMap<Message['parts'][number], Artifact>

export function readArtifacts(history: Message[], sources = new MapSources(), revisions?: ArtifactRevisions) {
  const artifacts = new Map<string, Artifact>()
  const pending = new Map<string, Extract<Message['parts'][number], { type: 'tool_call' }>['payload']>()
  for (const message of history) {
    sources.add(message)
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
      let body
      try { body = artifactBody(type, content, sources) } catch { continue }
      if (!id || typeof title !== 'string' || !body) continue
      if (call.tool_name === update && (call.arguments.id !== id || !artifacts.has(id))) continue
      artifacts.delete(id)
      // Some providers restart their call IDs on every request. Message IDs
      // disambiguate results from different turns and sibling branches.
      const revision = 'id' in message ? JSON.stringify([message.id, result.tool_call_id]) : result.tool_call_id
      const artifact = { ...body, id, title, revision }
      revisions?.set(part, artifact)
      artifacts.set(id, artifact)
    }
  }
  return artifacts
}

export function artifactTools(history: Message[], sources = new MapSources()) {
  const ids = new Set(readArtifacts(history, sources).keys())
  return [create, update].map(name => ({
    name,
    description: (name === create
      ? 'Create a standalone artifact in the chat preview when the user wants an interactive page or runnable program. Returns its ID.'
      : 'Replace an existing artifact on this branch using the ID returned by create_artifact. Supply the complete updated source.') +
      mapInstructions + ' HTML must be self-contained, with inline CSS/JS and no external dependencies. JavaScript and Python (Skulpt, partial Python 3 standard library) scripts can print output. For explanations just use ordinary Markdown.',
    parameters: { type: 'object', additionalProperties: false,
      properties: name === create ? fields : { ...fields, id: { type: 'string', minLength: 1 } },
      required: name === create ? Object.keys(fields) : [...Object.keys(fields), 'id'],
    },
    async execute(_callId: string, args: Args, signal: AbortSignal) {
      signal.throwIfAborted()
      if (!artifactBody(args.type, args.content, sources)) throw new Error('Supply matching map, route or source content for the artifact type.')
      const id = name === create ? newChatId() : args.id
      if (!id || (name === update && !ids.has(id))) throw new Error('Unknown artifact ID on this branch.')
      ids.add(id)
      return { content: [{ type: 'text', text: id }], details: {} }
    },
  }))
}
