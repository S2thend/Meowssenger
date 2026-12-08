import { EventSourceParserStream } from 'eventsource-parser/stream'

export async function* events(response) {
  if (!response.body) throw new Error('The endpoint returned an empty stream')
  const reader = response.body.pipeThrough(new TextDecoderStream()).pipeThrough(new EventSourceParserStream()).getReader()
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) return
      yield value.data
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export async function checkResponse(response) {
  if (response.ok) return
  const body = await response.json().catch(() => ({}))
  const detail = body.error?.message || (typeof body.error === 'string' ? body.error : '')
  throw new Error('HTTP ' + response.status + (detail ? ' · ' + detail : ''))
}

export async function browserFetch(url, options) {
  try { return await fetch(url, { ...options, credentials: 'omit', redirect: 'error' }) }
  catch (cause) {
    options?.signal?.throwIfAborted()
    throw new Error('The browser could not reach ' + new URL(url).origin + '. Check the endpoint, HTTPS and its CORS settings.', { cause })
  }
}
