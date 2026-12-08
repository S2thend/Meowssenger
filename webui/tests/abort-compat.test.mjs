import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installAbortCompatibility } from '../src/abort-compat.ts'
import { connectMcp } from '../src/chat/mcp-client.js'

test('older browsers keep cancellation and deadlines during MCP requests', async t => {
  for (const [target, name] of [[AbortSignal, 'any'], [AbortSignal, 'timeout'], [AbortSignal.prototype, 'throwIfAborted']]) {
    const descriptor = Object.getOwnPropertyDescriptor(target, name)
    delete target[name]
    t.after(() => Object.defineProperty(target, name, descriptor))
  }
  installAbortCompatibility()
  const controller = new AbortController()
  const deadline = AbortSignal.timeout(5)
  const combined = AbortSignal.any([controller.signal, deadline])
  const reason = new Error('user stopped')
  controller.abort(reason)
  assert.throws(() => combined.throwIfAborted(), error => error === reason)
  assert.equal(AbortSignal.any([controller.signal]).reason, reason)
  await new Promise(resolve => deadline.addEventListener('abort', resolve, { once: true }))
  assert.equal(deadline.reason.name, 'TimeoutError')
  assert.equal(combined.reason, reason)
  // Exercise the same discovery entry point used on startup.
  const clock = await connectMcp({ mcpServers: { clock: { type: 'clock' } } }, new AbortController().signal)
  try { assert.deepEqual(clock.servers[0].tools, ['current_time']) }
  finally { await clock.close() }
})

test('native abort APIs are retained when available', () => {
  const { any, timeout } = AbortSignal
  const { throwIfAborted } = AbortSignal.prototype
  installAbortCompatibility()
  assert.equal(AbortSignal.any, any)
  assert.equal(AbortSignal.timeout, timeout)
  assert.equal(AbortSignal.prototype.throwIfAborted, throwIfAborted)
})
