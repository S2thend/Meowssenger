import { sessionId } from './localUsers.ts'
import { decodeAttachmentData, isDeepSeekFlash } from './attachments.ts'
import { uploadWithProgress } from './upload-progress.ts'
import { browserFetch, checkResponse } from './events.js'
import { readFileReference, writeFileReference } from './storage.ts'

const lifetimeSeconds = 24 * 60 * 60
const memory = new Map()

async function uploadPdf(url, headers, file, signal, temporary, report) {
  const bytes = decodeAttachmentData(file.data)
  const form = new FormData()
  form.append('purpose', 'rich_layout_recognition')
  if (temporary) {
    form.append('expires_after[anchor]', 'created_at')
    form.append('expires_after[seconds]', String(lifetimeSeconds))
  }
  form.append('file', new Blob([bytes], { type: 'application/pdf' }), file.name)
  const response = report
    ? await uploadWithProgress(url, headers, form, file.name, signal, report)
    : await browserFetch(url, { method: 'POST', headers, body: form, signal })
  await checkResponse(response)
  const result = await response.json()
  if (typeof result.id !== 'string' || !result.id.trim()) throw new Error('The Files API returned no file ID.')
  const expiresAt = typeof result.expires_at === 'number' ? result.expires_at * 1000 : (temporary ? Date.now() + lifetimeSeconds * 1000 : null)
  return { fileId: result.id, expiresAt }
}

export async function deepSeekPdfReferences(history, model, signal, persist, report) {
  const user = sessionId()
  const temporary = !persist
  const official = new URL(model.baseUrl).hostname === 'api.deepseek.com'
  if (!isDeepSeekFlash(model.id)) return
  const files = history.filter(message => message.type === 'user').flatMap(message =>
    message.parts.filter(part => part.type === 'attachment' && !part.payload.omitted && part.payload.mime === 'application/pdf').map(part => part.payload))
  if (!files.length) return

  const anthropic = model.api === 'anthropic-messages'
  // DeepSeek file IDs work across both API families on the same account.
  const url = official ? new URL('/files', model.baseUrl).href : model.baseUrl + (anthropic ? '/v1/files' : '/files')
  const headers = {}
  if (anthropic && !official) {
    headers['anthropic-beta'] = 'files-api-2025-04-14'
    headers['anthropic-version'] = '2023-06-01'
    headers['anthropic-dangerous-direct-browser-access'] = 'true'
    if (model.apiKey) headers['x-api-key'] = model.apiKey
  } else if (model.apiKey) headers.Authorization = 'Bearer ' + model.apiKey

  // Never persist an API key. In non-secure contexts only use the in-memory cache.
  let account = model.apiKey
  if (globalThis.crypto?.subtle) {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(account))
    account = Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('')
  } else persist = false

  for (const [key, ref] of memory) {
    if (ref.expiresAt !== null && ref.expiresAt <= Date.now()) memory.delete(key)
  }
  async function resolveFile(file, key) {
    signal.throwIfAborted()
    if (sessionId() !== user) throw new Error('Local user changed. Sign in again.')
    const cacheKey = JSON.stringify([user, key])
    let ref = memory.get(cacheKey)
    if (!ref && persist) ref = await readFileReference(key).catch(() => undefined)
    if (!ref || (ref.expiresAt !== null && ref.expiresAt <= Date.now())) {
      try {
        signal.throwIfAborted()
        ref = await uploadPdf(url, headers, file, signal, temporary, report)
      } catch (cause) {
        signal.throwIfAborted()
        throw new Error('Could not upload PDF "' + file.name + '" to the configured Files API: ' + cause.message)
      }
      signal.throwIfAborted()
      if (sessionId() !== user) throw new Error('Local user changed. Sign in again.')
      if (persist) await writeFileReference(key, ref, file.id).catch(() => {})
    }
    memory.set(cacheKey, ref)
    return ref.fileId
  }

  const refs = new Map()
  for (const file of files) {
    const key = JSON.stringify(temporary ? [url, account, file.id, 'temporary'] : [url, account, file.id])
    // Concurrent tabs can fork a conversation containing the same billable document.
    const resolve = () => resolveFile(file, key)
    const id = persist && globalThis.navigator?.locks
      ? await navigator.locks.request('meow-pdf:' + key, { signal }, resolve)
      : await resolve()
    refs.set(file.id, id)
  }
  return refs
}
