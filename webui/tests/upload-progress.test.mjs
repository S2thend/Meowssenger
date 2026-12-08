import assert from 'node:assert/strict'
import { test } from 'node:test'
import { events } from '../src/chat/events.js'
import { uploadWithProgress } from '../src/chat/upload-progress.ts'

test('image upload progress ends before the streamed reply, and stopping the reply cancels the request', async t => {
  const requests = []
  class Xhr {
    static HEADERS_RECEIVED = 2
    upload = {}
    aborted = false
    constructor() { requests.push(this) }
    open() {}
    overrideMimeType() {}
    setRequestHeader() {}
    send() {}
    abort() { this.aborted = true }
    getResponseHeader() { return 'text/event-stream' }
  }
  let removed = false
  const frame = {
    contentWindow: { XMLHttpRequest: Xhr },
    setAttribute() {},
    remove() { removed = true },
  }
  globalThis.document = { createElement: () => frame, body: { appendChild: element => element.onload() } }
  globalThis.XMLHttpRequest = Xhr
  t.after(() => { delete globalThis.document; delete globalThis.XMLHttpRequest })

  const updates = []
  const run = new AbortController()
  const response = uploadWithProgress('https://model.example/chat/completions', {}, '{}', 'cat.png', run.signal, update => updates.push(update))
  const [request] = requests
  request.upload.onprogress({ lengthComputable: true, loaded: 1, total: 4 })
  request.upload.onload()
  assert.deepEqual(updates, [
    { filename: 'cat.png', phase: 'uploading', percent: 0 },
    { filename: 'cat.png', phase: 'uploading', percent: 25 },
    null,
  ])

  request.status = 200
  request.readyState = Xhr.HEADERS_RECEIVED
  request.onreadystatechange()
  const reply = events(await response)
  request.responseText = 'data: first\n\ndata: partial'
  request.onprogress()
  assert.equal((await reply.next()).value, 'first')
  request.responseText += ' 🐈\n\n'
  request.onprogress()
  assert.equal((await reply.next()).value, 'partial 🐈')
  const next = reply.next()
  run.abort()
  await assert.rejects(next, { name: 'AbortError' })
  assert.ok(request.aborted && removed)
})
