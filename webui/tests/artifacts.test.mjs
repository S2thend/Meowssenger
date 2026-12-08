import assert from 'node:assert/strict'
import test from 'node:test'
import { artifactTools, readArtifacts } from '../src/chat/artifacts.ts'
import { amapRouteUrl } from '../src/chat/amap-route.ts'

test('an artifact revision only becomes visible and editable after its successful result on this branch', async () => {
  const controller = new AbortController()
  const [create, update] = artifactTools([])
  const args = { title: 'Counter', type: 'html', content: '<button>0</button>' }
  const { content } = await create.execute('call-1', args, controller.signal)
  const id = content[0].text
  function messages(tool, callId, args, isError = false) {
    const reference = { tool_call_id: callId, tool_name: tool.name }
    return [
      { type: 'bot', parts: [{ type: 'tool_call', payload: { ...reference, arguments: args } }] },
      { type: 'tool', parts: [{ type: 'tool_output', payload: { ...reference, is_error: isError, content } }] },
    ]
  }
  const original = messages(create, 'call-1', args)
  const edit = { ...args, id, content: '<button>1</button>' }
  const revision = messages(update, 'call-2', edit)
  assert.equal(readArtifacts(original.slice(0, 1)).size, 0)
  assert.equal(readArtifacts([...original, revision[0]]).get(id).content, args.content)
  assert.equal(readArtifacts([...original, ...messages(update, 'call-2', edit, true)]).get(id).content, args.content)
  assert.equal(readArtifacts([...original, ...revision]).get(id).content, edit.content)
  assert.equal(readArtifacts(revision).size, 0)
  const freshBranch = artifactTools(original.slice(0, 1))
  await assert.rejects(freshBranch[1].execute('call-3', edit, controller.signal), /Unknown artifact/)
  assert.equal((await artifactTools(original)[1].execute('call-4', edit, controller.signal)).content[0].text, id)
})

test('Amap routes are constructed on the official origin and retain GCJ-02 coordinate order on updates', async () => {
  const signal = new AbortController().signal
  const [create, update] = artifactTools([])
  const content = { from: { lng: 116.481028, lat: 39.989643, name: '望京 & A' },
    to: { lng: 116.407428, lat: 39.904178, name: '天安门' }, mode: 'car' }
  const args = { type: 'amap_route', title: 'Beijing', content }
  const history = []
  async function call(tool, callId, args) {
    const result = await tool.execute(callId, args, signal)
    const ref = { tool_call_id: callId, tool_name: tool.name }
    history.push({ type: 'bot', parts: [{ type: 'tool_call', payload: { ...ref, arguments: args } }] },
      { type: 'tool', parts: [{ type: 'tool_output', payload: { ...ref, content: result.content, is_error: false } }] })
    return result.content[0].text
  }
  const id = await call(create, 'route-1', args)
  const route = readArtifacts(history).get(id)
  const url = new URL(amapRouteUrl(route.content))
  assert.equal(url.origin + url.pathname, 'https://www.amap.com/ssr/embed/dir')
  assert.equal(url.searchParams.get('from'), '116.481028,39.989643,望京 & A')
  assert.equal(url.searchParams.get('platform'), 'pc')
  await call(update, 'route-2', { ...args, id, content: { ...content, mode: 'walk' } })
  assert.equal(new URL(amapRouteUrl(readArtifacts(history).get(id).content)).searchParams.get('type'), 'walk')
  for (const invalid of ['https://example.org', { ...content, from: { lng: 0, lat: 91 } },
    { ...content, mode: 'walk', via: [content.to] }, { ...content, url: 'https://example.org' }]) {
    await assert.rejects(create.execute('invalid', { ...args, content: invalid }, signal))
  }
})
