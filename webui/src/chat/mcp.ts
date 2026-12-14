import { useI18n } from '../i18n/useI18n'
import { useEffect, useState } from 'react'
import { readMcp, validateMcp, type McpSettings } from './settings'
import type { McpServerStatus } from './mcp-client.js'
import { errorMessage } from './types'

export async function discoverMcp(value: McpSettings, signal: AbortSignal) {
  validateMcp(value)
  const { connectMcp } = await import('./mcp-client.js')
  const connection = await connectMcp(value, signal)
  try { return connection.servers } finally { await connection.close() }
}
export function useMcpStatus(enabled: boolean) {
  const { t } = useI18n()
  const [servers, setServers] = useState<McpServerStatus[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    setLoading(true)
    setError('')
    async function check() {
      try {
        const live = await discoverMcp(readMcp(), controller.signal)
        if (!controller.signal.aborted) setServers(live)
      } catch (cause) {
        if (!controller.signal.aborted) { setError(errorMessage(cause)); setServers([]) }
      } finally { if (!controller.signal.aborted) setLoading(false) }
    }
    void check()
    return () => controller.abort()
  }, [enabled, revision])
  useEffect(() => {
    const changed = (e: StorageEvent) => { if (e.key === 'meow-settings-v1-mcp' || e.key === null) setRevision(r => r + 1) }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])
  const available = servers.filter(server => !server.error).length
  const label = loading ? t('Checking…') : error ? t('Unavailable') : servers.length
    ? t('{available} of {total} available', { available, total: servers.length }) : t('Not configured')
  return { servers, error, loading, label, refresh: () => setRevision(r => r + 1) }
}
