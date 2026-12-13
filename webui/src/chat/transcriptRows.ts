import { worldSources } from './map.ts'
import { isArtifactTool } from './artifacts.ts'
import { readPlaceList, type PlaceList } from './amap-places.ts'
import type { MessageNode } from './messageTree'

type ToolActivity = {
  kind: 'tools'
  id: string
  entries: { message: MessageNode; showActions: boolean; places?: PlaceList }[]
  calls: number
  results: number
  errors: number
  sources: string[]
}
type Row = ToolActivity | { kind: 'message'; message: MessageNode; compact: boolean }

// Only the transcript is grouped. The original nodes remain available for replay and branching.
export function transcriptRows(messages: MessageNode[]): Row[] {
  const rows: Row[] = []
  const shownArtifacts = new Set<string>()
  let activity: ToolActivity | undefined
  for (const message of messages) {
    if (message.type === 'user') {
      activity = undefined
      shownArtifacts.clear()
    }
    let hasArtifact = false
    const body: MessageNode['parts'] = []
    const records: MessageNode['parts'] = []
    for (const part of message.parts) {
      if (part.type !== 'tool_call' && part.type !== 'tool_output') body.push(part)
      else if (!isArtifactTool(part.payload.tool_name)) records.push(part)
      else {
        hasArtifact = true
        if (part.type === 'tool_output') {
          const id = part.payload.content[0]?.text
          if (part.payload.is_error || !id || !shownArtifacts.has(id)) body.push(part)
          if (id && !part.payload.is_error) shownArtifacts.add(id)
        }
      }
    }
    const hasBody = body.some(part => part.type === 'attachment' || part.type === 'tool_output'
      || (part.type === 'text' && part.payload.text.trim()))
    if (records.length && !hasBody) {
      records.unshift(...body)
      body.length = 0
    }
    if (body.length || !records.length) {
      const compact = hasArtifact && !body.some(part => part.type === 'attachment' || (part.type === 'text' && part.payload.text.trim()))
      rows.push({ kind: 'message', message: body.length === message.parts.length ? message : { ...message, parts: body }, compact })
    }
    if (!records.length) continue
    if (!activity) {
      activity = { kind: 'tools', id: message.id, entries: [], calls: 0, results: 0, errors: 0, sources: [] }
      rows.push(activity)
    }
    activity.entries.push({ message: { ...message, parts: records }, showActions: !hasBody, places: readPlaceList(message) })
    for (const part of records) {
      if (part.type === 'tool_call') activity.calls++
      if (part.type === 'tool_output') {
        activity.results++
        if (part.payload.is_error) activity.errors++
        else if (['search_world_places', 'plan_world_route'].includes(part.payload.tool_name)) {
          try {
            const { source } = JSON.parse(part.payload.content[0].text)
            if (worldSources.includes(source) && !activity.sources.includes(source)) activity.sources.push(source)
          } catch { /* An imported result may be incomplete. */ }
        }
      }
    }
  }
  return rows
}
