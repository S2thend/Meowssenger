import { useEffect, useState } from 'react'

export interface ModelSettings {
  api: 'openai-completions' | 'anthropic-messages'
  baseUrl: string
  id: string
  apiKey: string
}
export interface ServerConfig {
  type?: 'clock' | 'sse' | 'http' | 'streamable-http'
  url?: string
  headers?: Record<string, string>
  enabled?: boolean
}
export interface McpSettings { mcpServers: Record<string, ServerConfig> }
type Sections = { model: ModelSettings; mcp: McpSettings }
type Section = keyof Sections
const key = (section: Section) => 'meow-settings-v1-' + section

const tabSettings = new Map<string, string>()
function stored(name: string) {
  if (tabSettings.has(name)) return tabSettings.get(name)!
  try { return localStorage.getItem(name) } catch { return null }
}

function initialModel(): ModelSettings {
  const oldId = stored('meow-model-id')
  const oldPort = stored('meow-model-port')
  return { api: 'openai-completions', id: oldId || (oldPort ? 'Qwen3-0.6B-ONNX' : ''), apiKey: '',
    baseUrl: oldPort || oldId ? 'http://localhost:' + (oldPort || '9070') + '/v1' : '' }
}
export function readModel(): ModelSettings {
  const raw = stored(key('model'))
  return raw ? JSON.parse(raw) : initialModel()
}
export function readMcp(): McpSettings {
  const raw = stored(key('mcp'))
  return raw ? JSON.parse(raw) : { mcpServers: { clock: { type: 'clock' } } }
}
function webUrl(raw: string | undefined, label: string) {
  let url: URL
  try { url = new URL(raw || '') } catch { throw new Error('Enter a valid ' + label) }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new Error(label + ' must be an HTTP(S) URL without embedded credentials or a fragment')
  }
  if (location.protocol === 'https:' && url.protocol === 'http:' &&
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error('This HTTPS page needs an HTTPS ' + label)
  }
  return url
}
export function validateModel(input: ModelSettings): ModelSettings {
  if (!['openai-completions','anthropic-messages'].includes(input.api) || !input.id?.trim() || !input.baseUrl?.trim()) {
    throw new Error('Set the model ID and API base URL in Settings → Model API.')
  }
  const url = webUrl(input.baseUrl, 'API base URL')
  if (url.search) throw new Error('Remove the query string from the API base URL')
  const suffix = input.api === 'anthropic-messages' ? '/v1/messages' : '/chat/completions'
  url.pathname = url.pathname.replace(/\/+$/, '')
  if (url.pathname.endsWith(suffix)) url.pathname = url.pathname.slice(0, -suffix.length)
  if (input.api === 'anthropic-messages' && url.hostname === 'api.anthropic.com' && url.pathname === '/v1') url.pathname = '/'
  return { api: input.api, id: input.id.trim(), apiKey: input.apiKey.trim(), baseUrl: url.href.replace(/\/+$/, '') }
}
export function validateMcp(input: McpSettings): McpSettings {
  if (!input?.mcpServers || typeof input.mcpServers !== 'object' || Array.isArray(input.mcpServers)) {
    throw new Error('Enter a JSON object with a mcpServers property')
  }
  for (const [name, cfg] of Object.entries(input.mcpServers)) {
    if (!name.trim() || !cfg || typeof cfg !== 'object' || Array.isArray(cfg)) throw new Error('Enter a named MCP server object')
    if ('command' in cfg || 'args' in cfg || 'env' in cfg || 'cwd' in cfg || !['clock','http','streamable-http','sse'].includes(cfg.type ?? 'http')) {
      throw new Error(name + ': a browser needs a Streamable HTTP or SSE endpoint. Local commands and stdio are unsupported.')
    }
    if (cfg.type !== 'clock') webUrl(cfg.url, name + ' server URL')
    if (cfg.enabled !== undefined && typeof cfg.enabled !== 'boolean') throw new Error(name + ': enabled must be true or false')
    if (cfg.headers !== undefined && (!cfg.headers || typeof cfg.headers !== 'object' || Array.isArray(cfg.headers) ||
        Object.values(cfg.headers).some(v => typeof v !== 'string'))) throw new Error(name + ': headers must be a JSON object of strings')
  }
  return input
}

function load<S extends Section>(section: S) {
  const value = (section === 'model' ? readModel() : readMcp()) as Sections[S]
  return { value, revision: stored(key(section)) }
}
export function saveSetting<S extends Section>(section: S, input: Sections[S], expectedRevision: string | null) {
  if (stored(key(section)) !== expectedRevision) throw new Error('Settings changed in another tab. Reload before saving.')
  const value = (section === 'model' ? validateModel(input as ModelSettings) : validateMcp(input as McpSettings)) as Sections[S]
  const name = key(section)
  const serialized = JSON.stringify(value)
  try {
    localStorage.setItem(name, serialized)
    tabSettings.delete(name)
  } catch { tabSettings.set(name, serialized) }
  return { value, revision: serialized, temporary: tabSettings.has(name) }
}

export function useSetting<S extends Section>(section: S) {
  const [revision, setRevision] = useState(0)
  function reload() { setRevision(i => i + 1) }
  useEffect(() => {
    const refresh = (event: StorageEvent) => { if (!event.key || event.key === key(section)) setRevision(i => i + 1) }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [section])
  let error = ''
  let record: ReturnType<typeof load<S>> | null = null
  try { record = load(section) } catch { error = 'Could not read settings from browser storage.' }
  function save(input: Sections[S], expectedRevision: string | null) {
    const result = saveSetting(section, input, expectedRevision)
    reload()
    return result
  }
  return { record, error, save, reload, revision }
}
export type Setting<S extends Section> = ReturnType<typeof useSetting<S>>
