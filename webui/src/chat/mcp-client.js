import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { CallToolRequestSchema, CallToolResultSchema, ListToolsRequestSchema, ListToolsResultSchema } from '@modelcontextprotocol/sdk/types.js'
import { events, browserFetch, checkResponse } from './events.js'

const identity = { name: 'Meowssenger', version: '1.0.0' }
async function clockTransport() {
  const server = new Server({ name: 'clock', version: '1.0.0' }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [{ name: 'current_time', description: 'Get the current UTC time.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false } }] }))
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    if (params.name !== 'current_time') throw new Error('Unknown clock tool')
    return { content: [{ type: 'text', text: new Date().toISOString() }] }
  })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  return clientSide
}

// Streamable HTTP uses a POST per JSON-RPC message. Servers may reply with JSON or an SSE stream.
function httpClient(config) {
  const url = new URL(config.url)
  const amap = url.origin === 'https://mcp.amap.com' && url.pathname === '/mcp'
  const key = amap && url.searchParams.get('key')
  if (key && key !== key.trim()) url.searchParams.set('key', key.trim())

  let session, version, sequence = 0
  function headers() {
    const result = new Headers(config.headers)
    result.set('Accept', 'application/json, text/event-stream')
    result.set('Content-Type', 'application/json')
    if (session) result.set('Mcp-Session-Id', session)
    if (version) result.set('MCP-Protocol-Version', version)
    return result
  }
  async function send(method, params, signal, notify = false) {
    const id = notify ? undefined : ++sequence
    let response
    try {
      response = await browserFetch(url.href, { method: 'POST', headers: headers(), signal,
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) })
    } catch (error) {
      signal.throwIfAborted()
      // Amap's 202 for notifications/initialized omits Access-Control-Allow-Origin.
      // The POST may already have arrived. Continue to tools/list without replaying it.
      if (amap && notify && method === 'notifications/initialized' && error.cause instanceof TypeError) return
      if (amap && method === 'initialize' && error.cause instanceof TypeError) {
        throw new Error('Amap MCP initialization failed. Check your network. If the browser blocks the CORS preflight, use an MCP endpoint that allows this site.')
      }
      throw error
    }
    await checkResponse(response)
    if (method === 'initialize') session = response.headers.get('Mcp-Session-Id')
    if (notify) { await response.body?.cancel(); return }
    function result(message) {
      if (amap && message?.status === '0' && typeof message.info === 'string') {
        throw new Error('Amap MCP: ' + message.info + (message.infocode ? ' (' + message.infocode + ')' : ''))
      }
      if (message?.jsonrpc !== '2.0') throw new Error('The endpoint did not return a JSON-RPC 2.0 response.')
      if (message.id === null && typeof message.error?.message === 'string') throw new Error(message.error.message)
      if (message.id !== id) throw new Error('Invalid MCP response ID')
      if (message.error) throw new Error(message.error.message)
      return message.result
    }
    if (response.headers.get('Content-Type')?.includes('text/event-stream')) {
      for await (const data of events(response)) {
        const message = JSON.parse(data)
        if (message.id === id && !message.method) return result(message)
      }
      throw new Error('MCP stream ended before its response')
    }
    return result(await response.json())
  }
  return {
    async open(signal) {
      const hello = await send('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: identity }, signal)
      if (!['2025-03-26','2025-06-18','2025-11-25'].includes(hello.protocolVersion)) throw new Error('Unsupported MCP version ' + hello.protocolVersion)
      version = hello.protocolVersion
      await send('notifications/initialized', {}, signal, true)
      return Boolean(hello.capabilities?.tools)
    },
    list: (cursor, signal) => send('tools/list', { cursor }, signal),
    call: (name, args, signal) => send('tools/call', { name, arguments: args }, signal),
    async close() {
      if (session) await browserFetch(url.href, { method: 'DELETE', headers: headers(), signal: AbortSignal.timeout(2500) })
        .then(response => response.body?.cancel()).catch(() => {})
    },
  }
}

function sdkClient(config) {
  const client = new Client(identity)
  return {
    async open(signal) {
      const transport = config.type === 'clock' ? await clockTransport() : new SSEClientTransport(new URL(config.url), {
        requestInit: { headers: config.headers, credentials: 'omit', redirect: 'error' },
        eventSourceInit: { fetch: (url, init) => {
          const headers = new Headers(init?.headers)
          headers.set('Accept', 'text/event-stream')
          for (const [key, value] of Object.entries(config.headers || {})) headers.set(key, value)
          return browserFetch(url, { ...init, headers })
        } },
      })
      signal.throwIfAborted()
      // The legacy SSE SDK can still be waiting for its endpoint event when cancelled.
      let abort
      const cancelled = new Promise((_, reject) => {
        abort = () => { void client.close(); reject(signal.reason) }
        signal.addEventListener('abort', abort, { once: true })
      })
      try { await Promise.race([client.connect(transport), cancelled]) }
      finally { signal.removeEventListener('abort', abort) }
      return Boolean(client.getServerCapabilities()?.tools)
    },
    list: (cursor, signal) => client.listTools({ cursor }, { signal }),
    call: (name, args, signal) => client.callTool({ name, arguments: args }, undefined, { signal }),
    close: () => client.close(),
  }
}

export async function connectMcp(config, signal) {
  const clients = []
  const tools = []
  const servers = []
  const close = () => Promise.allSettled(clients.map(client => client.close()))
  try {
    for (const [name, cfg] of Object.entries(config.mcpServers)) {
      if (cfg.enabled === false) continue
      signal.throwIfAborted()
      const client = cfg.type === 'clock' || cfg.type === 'sse' ? sdkClient(cfg) : httpClient(cfg)
      clients.push(client)
      try {
        const discovery = AbortSignal.any([signal, AbortSignal.timeout(10000)])
        const items = []
        if (await client.open(discovery)) {
          let cursor
          const seen = new Set()
          do {
            const page = ListToolsResultSchema.parse(await client.list(cursor, discovery))
            items.push(...page.tools)
            cursor = page.nextCursor
            if (cursor && seen.has(cursor)) throw new Error('MCP server repeated a page')
            seen.add(cursor)
          } while (cursor)
        }
        for (const item of items) {
          const alias = ('mcp_' + tools.length + '_' + name + '_' + item.name).replace(/[^\w-]/g, '_').slice(0, 64)
          tools.push({ name: alias, description: item.description || item.name, parameters: item.inputSchema,
            async execute(_id, args, runSignal) {
              runSignal.throwIfAborted()
              const raw = await client.call(item.name, args, AbortSignal.any([runSignal, AbortSignal.timeout(60000)]))
              const result = CallToolResultSchema.parse(raw)
              const content = result.content.map(block => block.type === 'text' ? block : { type: 'text', text: JSON.stringify(block) })
              if (raw.structuredContent) content.push({ type: 'text', text: JSON.stringify(raw.structuredContent) })
              if (result.isError) throw new Error(content.map(block => block.text).join('\n') || 'MCP tool failed')
              return { content, details: {} }
            } })
        }
        servers.push({ name, tools: items.map(item => item.name) })
      } catch (cause) {
        signal.throwIfAborted()
        servers.push({ name, tools: [], error: cause.message })
      }
    }
    return { tools, servers, close }
  } catch (cause) {
    await close()
    throw cause
  }
}
