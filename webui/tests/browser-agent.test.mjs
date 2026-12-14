import { writePreference, lockUser } from '../src/chat/localUsers.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runAgent } from '../src/chat/browser-agent.js'
import { connectMcp } from '../src/chat/mcp-client.js'
import { transcriptRows } from '../src/chat/transcriptRows.ts'
import { saveSetting } from '../src/chat/settings.ts'

const clock = { mcpServers: { clock: { type: 'clock' } } }
const prompt = [{ type: 'user', parts: [{ type: 'text', payload: { text: 'Use the clock.' } }], created_time: 1 }]
const settings = { api: 'openai-completions', id: 'test-model', baseUrl: 'https://model.example/v1', apiKey: 'fixture' }
function stream(frames) {
  return new Response(frames.map(frame => 'data: ' + (typeof frame === 'string' ? frame : JSON.stringify(frame)) + '\r\n\r\n').join(''),
    { headers: { 'Content-Type': 'text/event-stream' } })
}
function openai(delta, reason) { return { choices: [{ index: 0, delta, finish_reason: reason }] } }

test('switching prompts replaces the persona on the next turn and keeps voice and project instructions', async t => {
  t.after(lockUser)
  const requests = []
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const body = JSON.parse(options.body)
    requests.push(body)
    return body.system
      ? stream([{ type: 'content_block_delta', delta: { type: 'text_delta', text: 'OK' } }, { type: 'message_stop' }])
      : stream([openai({ content: 'OK' }, 'stop'), '[DONE]'])
  })
  const mcp = { mcpServers: {} }
  const signal = new AbortController().signal
  const first = await saveSetting('prompts', { activeId: 'momo', entries: [] }, null)
  const events = await Array.fromAsync(runAgent(prompt, settings, mcp, signal))
  const reply = events.at(-1).message
  assert.match(requests[0].messages[0].content, /You are Momo/)
  assert.equal(events[0].assistantName, 'Momo')
  assert.equal(reply.assistantName, 'Momo')

  const custom = { id: 'editor', name: '小编', text: 'Edit the text.\nUse plain language.' }
  await saveSetting('prompts', { activeId: custom.id, entries: [custom] }, first.revision)
  const workspace = { chatId: 'chat', project: { id: 'project', instructions: 'Review this draft.', files: [] } }
  const model = { ...settings, api: 'anthropic-messages' }
  const next = await Array.fromAsync(runAgent([...prompt, reply, ...prompt], model, mcp, signal, undefined, true, undefined, true, workspace))
  assert.equal(next.at(-1).message.assistantName, custom.name)
  assert.equal(reply.assistantName, 'Momo')
  assert.ok(requests[1].system.endsWith(custom.text))
  assert.equal(requests[1].system.split(custom.text).length, 2)
  assert.match(requests[1].system, /voice call/)
  assert.match(requests[1].system, /Review this draft/)
  assert.doesNotMatch(JSON.stringify(requests[1]), /Momo|Huajuan|meow~|小编/)
  assert.ok(!JSON.stringify(next).includes('Edit the text.'))
  await Array.fromAsync(runAgent(prompt, settings, mcp, signal, 32))
  assert.doesNotMatch(JSON.stringify(requests[2]), /Edit the text/)
})

test('only official DeepSeek calls disable thinking, and a typed follow-up keeps the conversation', async t => {
  const official = { ...settings, provider: 'deepseek-official', baseUrl: 'https://api.deepseek.com', id: 'deepseek-flash' }
  const requests = []
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    requests.push(JSON.parse(options.body))
    return stream([openai({content: '回答。'}, 'stop'), '[DONE]'])
  })
  const signal = new AbortController().signal
  const mcp = { mcpServers: {} }
  const voice = await Array.fromAsync(runAgent(prompt, official, mcp, signal, undefined, true, undefined, true))
  assert.deepEqual(requests[0].thinking, { type: 'disabled' })
  assert.match(requests[0].messages[0].content, /voice call/)
  const answer = voice.at(-1).message
  await Array.fromAsync(runAgent([...prompt, answer, ...prompt], official, mcp, signal))
  assert.equal(requests[1].thinking, undefined)
  assert.doesNotMatch(requests[1].messages[0].content, /voice call/)
  assert.equal(requests[1].messages.at(-2).content, '回答。')
  await Array.fromAsync(runAgent(prompt, settings, mcp, signal, undefined, true, undefined, true))
  assert.equal(requests[2].thinking, undefined)
})

test('the browser Pi loop executes the MCP clock and streams a follow-up directly from OpenAI', async t => {
  let requests = 0
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://model.example/v1/chat/completions')
    assert.equal(options.headers.Authorization, 'Bearer fixture')
    const { messages, tools, model } = JSON.parse(options.body)
    assert.equal(model, 'test-model')
    if (++requests === 1) {
      const name = tools[0].function.name
      assert.match(name, /current_time$/)
      return stream([openai({ tool_calls: [{ index: 0, id: 'c1', function: { name, arguments: '{' } }] }),
        openai({ tool_calls: [{ index: 0, function: { arguments: '}' } }] }, 'tool_calls'), '[DONE]'])
    }
    assert.equal(messages.at(-1).role, 'tool')
    assert.equal(messages.at(-1).tool_call_id, 'c1')
    assert.match(messages.at(-1).content, /\d{4}-\d\d-\d\dT/)
    return stream([openai({ content: 'Time ' }), openai({ content: 'checked.' }, 'stop'), '[DONE]'])
  })
  const events = await Array.fromAsync(runAgent(prompt, settings, clock, new AbortController().signal))
  assert.deepEqual(events.filter(event => event.type === 'message').map(event => event.naturalEnd), [false, false, true])
  const history = events.filter(event => event.type === 'message').map(event => event.message)
  assert.deepEqual(history.map(node => node.type), ['bot', 'tool', 'bot'])
  assert.equal(history[0].parts[0].payload.tool_call_id, 'c1')
  assert.equal(history[1].parts[0].payload.tool_call_id, 'c1')
  assert.equal(history[2].parts[0].payload.text, 'Time checked.')
  assert.deepEqual(events.filter(e => e.type === 'text_delta').map(e => e.text), ['Time ', 'checked.'])
  assert.equal(requests, 2)
})

test('the browser Pi loop sends Anthropic tool results and browser access headers', async t => {
  let requests = 0
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://anthropic.example/v1/messages')
    assert.equal(options.headers['x-api-key'], 'fixture')
    assert.equal(options.headers['anthropic-dangerous-direct-browser-access'], 'true')
    const { messages, tools } = JSON.parse(options.body)
    if (++requests === 1) return stream([
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'opaque-fixture' } },
      { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', name: tools[0].name, id: 'c2', input: {} } },
      { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{}' } },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' } }, { type: 'message_stop' },
    ])
    const blocks = messages.find(message => message.role === 'assistant').content
    assert.deepEqual(blocks[0], { type: 'thinking', thinking: '', signature: 'opaque-fixture' })
    assert.equal(blocks[1].type, 'tool_use')
    const result = messages.find(message => message.content[0]?.type === 'tool_result').content[0]
    assert.equal(result.type, 'tool_result')
    assert.equal(result.tool_use_id, 'c2')
    return stream([{ type: 'content_block_delta', delta: { type: 'text_delta', text: 'OK' } }, { type: 'message_stop' }])
  })
  const anthropic = { ...settings, api: 'anthropic-messages', baseUrl: 'https://anthropic.example' }
  const events = await Array.fromAsync(runAgent(prompt, anthropic, clock, new AbortController().signal))
  const records = events.filter(e => e.type === 'message').map(e => e.message)
  assert.deepEqual(records[0].parts.map(part => part.type), ['metadata', 'tool_call'])
  assert.equal(records[1].type, 'tool')
  assert.deepEqual(events.filter(e => e.type === 'text_delta').map(e => e.text), ['OK'])
  // Simulate reopening the branch just after the result and adding a new user message.
  await Array.fromAsync(runAgent([...prompt, ...structuredClone(records.slice(0, 2)), ...prompt], anthropic, clock, new AbortController().signal))
  assert.equal(requests, 3)
})

test('Streamable HTTP uses the configured browser endpoint and closes its session', async t => {
  const methods = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://mcp.example/mcp')
    assert.equal(options.headers.get('Authorization'), 'Bearer mcp-test')
    if (options.method === 'DELETE') { methods.push('DELETE'); return new Response(null, { status: 204 }) }
    const { method, params, id } = JSON.parse(options.body)
    methods.push(method)
    if (method === 'initialize') return Response.json({ jsonrpc: '2.0', id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} } } },
      { headers: { 'Mcp-Session-Id': 'session1' } })
    assert.equal(options.headers.get('Mcp-Session-Id'), 'session1')
    if (method === 'notifications/initialized') return new Response(null, { status: 202 })
    if (method === 'tools/list') return stream([{ jsonrpc: '2.0', id, result: { tools: [{ name: 'echo', inputSchema: { type: 'object' } }] } }])
    assert.equal(params.name, 'echo')
    return Response.json({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'OK' }] } })
  })
  const signal = new AbortController().signal
  const c = await connectMcp({ mcpServers: { example: { url: 'https://mcp.example/mcp', headers: { Authorization: 'Bearer mcp-test' } } } }, signal)
  try {
    assert.deepEqual(c.servers[0].tools, ['echo'])
    assert.equal((await c.tools[0].execute('id', {}, signal)).content[0].text, 'OK')
  } finally { await c.close() }
  assert.deepEqual(methods, ['initialize','notifications/initialized','tools/list','tools/call','DELETE'])
})

test('cancelled turns do not contact the model or MCP endpoint', async t => {
  const fetch = t.mock.method(globalThis, 'fetch')
  await assert.rejects(Array.fromAsync(runAgent(prompt, settings, clock, AbortSignal.abort())), { name: 'AbortError' })
  assert.equal(fetch.mock.callCount(), 0)
})

test('the browser SSE transport discovers tools on the configured origin', async t => {
  const encoder = new TextEncoder()
  let channel
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const address = new URL(url)
    assert.equal(address.origin, 'https://sse.example')
    assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer sse-test')
    if (address.pathname === '/sse') {
      const body = new ReadableStream({ start(controller) {
        channel = controller
        controller.enqueue(encoder.encode('event: endpoint\ndata: /messages\n\n'))
        options.signal.addEventListener('abort', () => controller.close(), { once: true })
      } })
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } })
    }
    assert.equal(address.pathname, '/messages')
    const msg = JSON.parse(options.body)
    if (msg.id !== undefined) {
      const result = msg.method === 'initialize'
        ? { protocolVersion: msg.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } }
        : { tools: [{ name: 'hello', inputSchema: { type: 'object' } }] }
      channel.enqueue(encoder.encode('event: message\ndata: ' + JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\n\n'))
    }
    return new Response(null, { status: 202 })
  })
  const connection = await connectMcp({ mcpServers: { example: { type: 'sse', url: 'https://sse.example/sse', headers: { Authorization: 'Bearer sse-test' } } } }, AbortSignal.timeout(2500))
  try { assert.deepEqual(connection.servers, [{ name: 'example', tools: ['hello'] }]) }
  finally { await connection.close() }
})

test('a fork after result A includes A and never executes the outstanding historic B', async t => {
  const modelCall = name => ({ type: 'tool_call', payload: { tool_call_id: name, tool_name: name, arguments: {} } })
  const fork = [...prompt, { type: 'bot', created_time: 2, parts: [modelCall('A'), modelCall('B')] },
    { type: 'tool', created_time: 3, parts: [{ type: 'tool_output', payload: { tool_call_id: 'A', tool_name: 'A',
      content: [{ type: 'text', text: 'result A' }], is_error: false } }] }, ...prompt]
  const fetch = t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const { messages } = JSON.parse(options.body)
    assert.deepEqual(messages.map(m => m.role), ['system', 'user', 'assistant', 'tool', 'tool', 'user'])
    assert.equal(messages[3].content, 'result A')
    assert.equal(messages[4].tool_call_id, 'B')
    assert.match(messages[4].content, /No tool result/)
    return stream([openai({ content: 'Continued.' }, 'stop'), '[DONE]'])
  })
  await Array.fromAsync(runAgent(fork, settings, { mcpServers: {} }, new AbortController().signal))
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(fork.filter(node => node.type === 'tool').length, 1)
})

test('selected attachments reach both model protocols on later turns of the same branch', async t => {
  const { readAttachment } = await import('../src/chat/attachments.ts')
  const text = await readAttachment(new File(['附件正文 ✓'], 'notes.md'))
  await assert.rejects(readAttachment(new File([new Uint8Array([80, 75, 3, 4])], 'archive.zip')), /Unsupported file/)
  const binary = (name, mime, data) => ({ type: 'attachment', payload: { id: name, name, mime, data } })
  const image = binary('photo.png', 'image/png', 'aW1hZ2U=')
  const pdf = binary('report.pdf', 'application/pdf', 'JVBERi0=')
  const svgSource = '<svg xmlns="http://www.w3.org/2000/svg"><title>示例</title></svg>'
  const svg = await readAttachment(new File([svgSource], 'diagram.SVG'))
  assert.equal(svg.payload.mime, 'image/svg+xml')
  const user = { ...prompt[0], parts: [text, image, pdf, svg] }
  const history = [user, { type: 'bot', parts: [{ type: 'text', payload: { text: 'OK' } }], created_time: 2 }, ...prompt]
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const body = JSON.parse(options.body)
    const blocks = body.messages.find(message => message.role === 'user').content
    assert.deepEqual(blocks[5], { type: 'text', text: 'File: diagram.SVG\n' + svgSource })
    assert.match(blocks[0].text, /notes\.md\n附件正文 ✓/)
    assert.equal(body.messages.at(-1).content, 'Use the clock.')
    if (body.model === 'claude') {
      assert.deepEqual(blocks[2], { type: 'image', source: { type: 'base64', media_type: 'image/png', data: image.payload.data } })
      assert.deepEqual(blocks[4], { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdf.payload.data } })
      return stream([{ type: 'message_stop' }])
    }
    assert.deepEqual(blocks[2], { type: 'image_url', image_url: { url: 'data:image/png;base64,aW1hZ2U=' } })
    assert.deepEqual(blocks[4], { type: 'file', file: { filename: 'report.pdf', file_data: 'data:application/pdf;base64,JVBERi0=' } })
    return stream([openai({ content: 'OK' }, 'stop'), '[DONE]'])
  })
  for (const model of [settings, { ...settings, id: 'claude', api: 'anthropic-messages' }]) {
    await Array.fromAsync(runAgent(history, model, { mcpServers: {} }, new AbortController().signal))
  }
})

test('DeepSeek Flash parses a historical PDF once and reuses its file ID in subsequent requests', async t => {
  const file = { type: 'attachment', payload: { id: 'pdf-replay', name: 'notes.pdf', mime: 'application/pdf', data: btoa('%PDF-1.7\nnotes') } }
  const assistant = { type: 'bot', parts: [{ type: 'text', payload: { text: 'OK' } }], created_time: 2 }
  const history = [...prompt, assistant, ...prompt, assistant, { ...prompt[0], parts: [...prompt[0].parts, file] }]
  const model = { ...settings, baseUrl: 'https://api.deepseek.com/v1', id: 'deepseek-flash' }
  const paths = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    paths.push(new URL(url).pathname)
    if (url.endsWith('/files')) {
      assert.equal(init.headers.Authorization, 'Bearer fixture')
      assert.equal(init.headers['Content-Type'], undefined)
      const form = init.body
      assert.equal(form.get('purpose'), 'rich_layout_recognition')
      assert.ok([...form.keys()].indexOf('purpose') < [...form.keys()].indexOf('file'))
      assert.equal(form.has('expires_after[seconds]'), false)
      assert.equal(form.has('expires_after[anchor]'), false)
      assert.equal(form.get('file').name, 'notes.pdf')
      assert.equal(await form.get('file').text(), '%PDF-1.7\nnotes')
      return Response.json({ id: 'file-api-parsed' })
    }
    const body = JSON.parse(init.body)
    const block = body.messages.find(message => Array.isArray(message.content)).content[2]
    assert.deepEqual(block, { type: 'file', file_id: 'file-api-parsed' })
    assert.ok(!init.body.includes(file.payload.data))
    return stream([openai({ content: 'Read it' }, 'stop'), '[DONE]'])
  })
  for (const path of [history, structuredClone([...history, assistant, ...prompt])]) {
    await Array.fromAsync(runAgent(path, model, { mcpServers: {} }, new AbortController().signal, undefined, true))
  }
  assert.deepEqual(paths, ['/files', '/v1/chat/completions', '/v1/chat/completions'])
  assert.equal(file.payload.data, btoa('%PDF-1.7\nnotes'))
})

test('a failed PDF upload is reported with its filename and a retry uses the configured gateway', async t => {
  const history = [{ ...prompt[0], parts: [{ type: 'attachment', payload: {
    id: 'retry-pdf', name: 'paper.pdf', mime: 'application/pdf', data: btoa('%PDF-test'),
  } }] }]
  const model = { ...settings, id: 'deepseek-v4-flash' }
  let uploads = 0
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(new URL(url).origin, new URL(settings.baseUrl).origin)
    if (url === settings.baseUrl + '/files') {
      assert.equal(init.body.get('expires_after[seconds]'), '86400')
      if (++uploads === 1) return Response.json({ error: { message: 'Could not parse document' } }, { status: 400 })
      return Response.json({ id: 'file-api-retried' })
    }
    assert.equal(JSON.parse(init.body).messages.at(-1).content[1].file_id, 'file-api-retried')
    return stream([openai({ content: 'OK' }, 'stop'), '[DONE]'])
  })
  const run = () => Array.fromAsync(runAgent(history, model, { mcpServers: {} }, new AbortController().signal))
  await assert.rejects(run(), /paper.pdf.*HTTP 400.*Could not parse/)
  await run()
  assert.equal(uploads, 2)
})

test('truncated or filtered answers do not trigger automatic reading', async t => {
  let reason
  t.mock.method(globalThis, 'fetch', async () => stream([openai({ content: 'partial' }, reason), '[DONE]']))
  for (reason of ['length', 'content_filter']) {
    const events = await Array.fromAsync(runAgent(prompt, settings, { mcpServers: {} }, new AbortController().signal))
    assert.equal(events.at(-1).naturalEnd, false)
  }
})

test('Amap discovers tools after an unreadable notification acknowledgement, without resending', async t => {
  const methods = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://mcp.amap.com/mcp?key=test-only')
    const { method, id } = JSON.parse(options.body)
    methods.push(method)
    if (method === 'notifications/initialized') throw new TypeError('Failed to fetch')
    const result = method === 'initialize' ? { protocolVersion: '2025-06-18', capabilities: { tools: {} } }
      : { tools: [{ name: 'maps', inputSchema: { type: 'object' } }] }
    return Response.json({ jsonrpc: '2.0', id, result })
  })
  const c = await connectMcp({ mcpServers: { amap: { url: 'https://mcp.amap.com/mcp?key=%20test-only' } } }, new AbortController().signal)
  try { assert.deepEqual(c.servers[0].tools, ['maps']) }
  finally { await c.close() }
  assert.deepEqual(methods, ['initialize', 'notifications/initialized', 'tools/list'])
})

test('an invalid Amap key and a mismatched RPC response have distinct errors', async t => {
  let reply
  t.mock.method(globalThis, 'fetch', async () => Response.json(reply))
  for (const [body, diagnostic] of [
    [{ status: '0', info: 'INVALID_USER_KEY', infocode: '10001' }, /INVALID_USER_KEY.*10001/],
    [{ jsonrpc: '2.0', id: 999, result: {} }, /Invalid MCP response ID/],
  ]) {
    reply = body
    const c = await connectMcp({ mcpServers: { amap: { url: 'https://mcp.amap.com/mcp?key=test-only' } } }, new AbortController().signal)
    try { assert.match(c.servers[0].error, diagnostic); assert.equal(c.tools.length, 0) }
    finally { await c.close() }
  }
})

test('a voice search reaches the model and the saved map list without disclosing the Amap key', async t => {
  const key = 'secret-amap-voice-fixture'
  t.after(() => lockUser())
  await writePreference('meow-settings-v1-tools', JSON.stringify({ amap: { enabled: true, apiKey: key } }))
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const endpoint = new URL(url)
    if (endpoint.hostname === 'restapi.amap.com') {
      assert.equal(endpoint.pathname, '/v5/place/text')
      assert.equal(endpoint.searchParams.get('key'), key)
      assert.equal(endpoint.searchParams.get('keywords'), '博物馆')
      return Response.json({ status: '1', pois: [{ id: 'B123', name: '杭州博物馆', location: '120.16,30.23' }] })
    }
    assert.ok(!options.body.includes(key))
    const { tools, messages } = JSON.parse(options.body)
    assert.ok(tools.some(item => item.function.name === 'search_places'))
    if (messages.at(-1).role === 'tool') {
      assert.equal(JSON.parse(messages.at(-1).content).places[0].name, '杭州博物馆')
      return stream([openai({ content: '找到杭州博物馆。' }, 'stop'), '[DONE]'])
    }
    const args = { city: '杭州市', keyword: '博物馆' }
    return stream([openai({ tool_calls: [{ index: 0, id: 'places', function: { name: 'search_places', arguments: JSON.stringify(args) } }] }, 'tool_calls'), '[DONE]'])
  })
  const input = [{ type: 'user', parts: [{ type: 'text', payload: { text: '杭州有哪些博物馆？' } }], created_time: 1 }]
  const events = await Array.fromAsync(runAgent(input, settings, { mcpServers: {} }, new AbortController().signal, undefined, false, undefined, true))
  const messages = events.filter(e => e.type === 'message').map(e => e.message)
  const tools = transcriptRows(messages).find(row => row.kind === 'tools')
  assert.equal(tools.entries.find(entry => entry.places).places.places[0].id, 'B123')
  assert.ok(!JSON.stringify(messages).includes(key))
  assert.equal(events.at(-1).naturalEnd, true)
})

test('an enabled Amap tool compares modes directly and keeps the key out of the model exchange', async t => {
  const key = 'secret-amap-fixture'
  t.after(() => lockUser())
  await writePreference('meow-settings-v1-tools', JSON.stringify({ amap: { enabled: true, apiKey: key } }))
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const endpoint = new URL(url)
    if (endpoint.hostname === 'restapi.amap.com') {
      assert.equal(endpoint.searchParams.get('key'), key)
      if (endpoint.pathname.endsWith('/geo')) {
        const origin = endpoint.searchParams.get('address') === '北京站'
        return Response.json({ status: '1', geocodes: [{ location: origin ? '116.427,39.902' : '116.322,39.893', citycode: '010' }] })
      }
      if (endpoint.pathname.endsWith('/integrated')) {
        assert.equal(endpoint.searchParams.get('strategy'), '2')
        assert.equal(endpoint.searchParams.get('city2'), '010')
        return Response.json({ status: '1', route: { transits: [{ cost: { duration: '1200' }, segments: [
          { bus: { buslines: [{ name: '地铁2号线', departure_stop: { name: '北京站' }, arrival_stop: { name: '宣武门' } }] } },
        ] }] } })
      }
      if (endpoint.pathname.endsWith('/bicycling')) {
        return Response.json({ status: '1', route: { paths: [{ duration: '1500' }] } })
      }
      assert.ok(endpoint.pathname.endsWith('/driving'))
      return Response.json({ status: '0', info: 'ROUTE_UNAVAILABLE', infocode: 'fixture' })
    }
    assert.ok(!options.body.includes(key))
    const { messages, tools } = JSON.parse(options.body)
    const tool = tools.find(item => item.function.name === 'plan_route')
    assert.ok(tool)
    if (messages.at(-1).role === 'tool') {
      const result = JSON.parse(messages.at(-1).content)
      assert.equal(result.routes[0].options[0].durationSeconds, '1200')
      assert.equal(result.routes[0].options[0].legs[0].lines[0].alight, '宣武门')
      assert.match(result.routes[1].error, /ROUTE_UNAVAILABLE/)
      assert.equal(result.routes[2].options[0].durationSeconds, '1500')
      return stream([openai({ content: 'Done' }, 'stop'), '[DONE]'])
    }
    const args = { origin: '北京站', destination: '北京西站', modes: ['transit','driving','cycling'], transit_preference: 'fewest_transfers' }
    return stream([openai({ tool_calls: [{ index: 0, id: 'route', function: { name: 'plan_route', arguments: JSON.stringify(args) } }] }, 'tool_calls'), '[DONE]'])
  })
  const events = await Array.fromAsync(runAgent(prompt, settings, { mcpServers: {} }, new AbortController().signal))
  assert.equal(events.at(-1).naturalEnd, true)
})

test('a reply can use all configured rounds and a looping reply stops before the next request', async t => {
  let requests, finish, limit
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    requests++
    if (finish && requests === limit) return stream([openai({ content: 'Done' }, 'stop'), '[DONE]'])
    const name = JSON.parse(options.body).tools[0].function.name
    return stream([openai({ tool_calls: [{ index: 0, id: 'c' + requests, function: { name, arguments: '{}' } }] }, 'tool_calls'), '[DONE]'])
  })
  for (const configured of [undefined, 3]) {
    limit = configured ?? 160
    for (finish of [true, false]) {
      requests = 0
      const model = { ...settings, maxRoundsPerReply: configured }
      const run = Array.fromAsync(runAgent(prompt, model, clock, new AbortController().signal))
      if (finish) assert.equal((await run).at(-1).naturalEnd, true)
      else await assert.rejects(run, { message: 'The model exceeded ' + limit + ' tool rounds for this reply.' })
      assert.equal(requests, limit)
    }
  }
})

test('auto-suggest uses a separate text-only request and leaves the branch unchanged', async t => {
  const { suggestNext } = await import('../src/chat/auto-suggest.js')
  const history = [...prompt, { type: 'bot', parts: [
    { type: 'metadata', payload: { type: 'reasoning_content', text: 'private scratch' } },
    { type: 'text', payload: { text: 'The time is noon.' } },
  ] }]
  const original = structuredClone(history)
  const expected = { recap: 'We checked the time.', prompt: 'What time is it in Tokyo?' }
  let output = JSON.stringify(expected)
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const body = JSON.parse(init.body)
    assert.equal(body.tools, undefined)
    assert.deepEqual(body.messages.map(message => message.role), ['system', 'user'])
    assert.deepEqual(JSON.parse(body.messages[1].content), [
      { role: 'user', text: 'Use the clock.' }, { role: 'assistant', text: 'The time is noon.' },
    ])
    return stream([openai({ content: output }, 'stop'), '[DONE]'])
  })
  const signal = new AbortController().signal
  assert.deepEqual(await suggestNext(history, settings, signal), expected)
  output = '{"recap":"partial"}'
  assert.equal(await suggestNext(history, settings, signal), null)
  assert.deepEqual(history, original)
})

test('text and voice localize the persona while map tools follow the requested places across languages', async t => {
  const html = { lang: 'en' }
  t.after(() => lockUser())
  for (const [name, value] of Object.entries({ document: { documentElement: html } })) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { configurable: true, value })
    t.after(() => { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name] })
  }
  let request
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://model.example/v1/chat/completions')
    request = JSON.parse(options.body)
    return stream([openai({ content: 'OK' }, 'stop'), '[DONE]'])
  })
  async function ask(text, voice = false) {
    const input = [{ type: 'user', parts: [{ type: 'text', payload: { text } }] }]
    await Array.fromAsync(runAgent(input, settings, { mcpServers: {} }, new AbortController().signal, undefined, false, undefined, voice))
    return { instructions: request.messages[0].content, names: request.tools.map(t => t.function.name) }
  }
  for (const voice of [false, true]) {
    const { instructions, names } = await ask('Walk from the Eiffel Tower to the Louvre.', voice)
    assert.match(instructions, /meow~/)
    assert.doesNotMatch(instructions, /喵|花卷|语音通话/)
    assert.equal(instructions.includes('voice call'), voice)
    assert.ok(names.includes('search_world_places') && names.includes('plan_world_route'))
    assert.ok(!names.includes('plan_route') && !names.includes('get_current_location'))
    assert.match(instructions, /Amap lookup is unavailable/)
  }
  await writePreference('meow-settings-v1-tools', JSON.stringify({ amap: { enabled: true, apiKey: 'fixture-amap' } }))
  for (const [lang, text] of [['en', 'Walk from Beijing Station to Tiananmen Square.'], ['zh-CN', '从东京站怎么走到皇居？']]) {
    html.lang = lang
    const { instructions, names } = await ask(text, true)
    if (lang === 'zh-CN') assert.match(instructions, /语音通话[\s\S]*花卷.*喵/)
    else assert.doesNotMatch(instructions, /喵/)
    for (const name of ['search_places', 'plan_route', 'search_world_places', 'plan_world_route']) assert.ok(names.includes(name))
    assert.match(instructions, /actual places and route endpoints/)
    assert.match(instructions, /mainland China.*search_places and plan_route/i)
    assert.match(instructions, /Everywhere else.*search_world_places and plan_world_route/)
    assert.ok(!JSON.stringify(request).includes('fixture-amap'))
  }
  await writePreference('meow-settings-v1-tools', JSON.stringify({ amap: { enabled: true, apiKey: 'fixture-amap' }, world: { enabled: false } }))
  const { instructions, names } = await ask('查巴黎的路线')
  assert.ok(!names.includes('plan_world_route'))
  assert.match(instructions, /Outside mainland China live lookup is unavailable/)
})
