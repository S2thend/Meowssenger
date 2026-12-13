import assert from 'node:assert/strict'
import { test } from 'node:test'
import { streamSpeech, streamingVoiceUrl } from '../src/chat/streaming-tts.ts'

function fixture(t, call) {
  const sockets = [], sources = []
  class Socket {
    static OPEN = 1
    readyState = 0
    events = []
    constructor(url, protocols) { Object.assign(this, { url, protocols }); sockets.push(this) }
    send(data) { this.events.push(JSON.parse(data)) }
    open() { this.readyState = 1; this.onopen() }
    close() { this.readyState = 3 }
    finish() { this.onmessage({data: JSON.stringify({event:'finish',code:'success'})}) }
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket')
  Object.defineProperty(globalThis, 'WebSocket', { value: Socket, configurable: true })
  t.after(() => Object.defineProperty(globalThis, 'WebSocket', original))
  const ctx = {
    currentTime: 1, destination: {},
    createBuffer(channels, count, rate) {
      assert.equal(channels, 1)
      assert.equal(rate, 24000)
      const pcm = new Float32Array(count)
      return { duration: count/rate, getChannelData: () => pcm }
    },
    createBufferSource() {
      const source = { connect: t.mock.fn(), disconnect() {}, stop: t.mock.fn(), start: t.mock.fn() }
      sources.push(source)
      return source
    },
  }
  const url = streamingVoiceUrl({endpoint:'https://api.deepseek.com/v1/tools/tts',voice:'tide'})
  assert.equal(new URL(url).protocol, 'wss:')
  assert.equal(new URL(url).searchParams.get('voice_id'), 'tide')
  assert.equal(streamingVoiceUrl({endpoint:'https://example.com/tts'}), undefined)
  const controller = new AbortController()
  const done = t.mock.fn()
  const stream = streamSpeech(url, 'dummy', ctx, controller.signal, done, call)
  return { sockets, sources, done, stream, controller }
}

test('calls connect before ASR completes and send the first word without waiting for punctuation', t => {
  const call = { output: {}, onAudio: t.mock.fn() }
  const { stream, sockets, sources, done } = fixture(t, call)
  stream.preconnect()
  const socket = sockets[0]
  socket.open()
  assert.deepEqual(socket.events, [])
  stream.update('<think>hidden', false)
  assert.deepEqual(socket.events, [])
  stream.update('<think>hidden</think>你好', false)
  assert.deepEqual(socket.events, [{event: 'text', text: '你好'}])
  socket.onmessage({data: new Int16Array([180, 250]).buffer})
  socket.onmessage({data: new Int16Array([220, 160]).buffer})
  assert.equal(sources[0].connect.mock.calls[0].arguments[0], call.output)
  assert.equal(call.onAudio.mock.callCount(), 1)
  assert.equal(Math.round(call.onAudio.mock.calls[0].arguments[0]), 15)
  stream.update('<think>hidden</think>你好', true)
  socket.finish()
  assert.equal(done.mock.callCount(), 0)
  sources.forEach(source => source.onended())
  assert.equal(done.mock.callCount(), 1)
})

test('an unused call socket closes on cancellation before the connection opens', t => {
  const { stream, sockets, controller } = fixture(t, { output: {}, onAudio() {} })
  stream.preconnect()
  controller.abort()
  assert.equal(sockets[0].readyState, 3)
  assert.deepEqual(sockets[0].events, [])
})

test('stopping text input drains scheduled and in-flight audio until explicitly interrupted', t => {
  const { stream, sockets, sources, done, controller } = fixture(t, { output: {}, onAudio() {} })
  stream.update('already spoken', false)
  const socket = sockets[0]
  socket.open()
  const data = new Int16Array([100, 200]).buffer
  socket.onmessage({ data })
  stream.finishInput()
  stream.finishInput()
  stream.update('already spoken and more', false)
  assert.deepEqual(socket.events, [{ event: 'text', text: 'already spoken' }, { event: 'finish_text' }])
  socket.onmessage({ data })
  socket.finish()
  assert.equal(sources.length, 2)
  assert.ok(sources.every(source => !source.stop.mock.callCount()))
  assert.equal(done.mock.callCount(), 0)
  sources[0].onended()
  controller.abort()
  assert.equal(sources[1].stop.mock.callCount(), 1)
  assert.equal(done.mock.callCount(), 1)
})

test('speaks incremental visible text before finish and drains scheduled PCM in order', t => {
  const { sockets, sources, done, stream } = fixture(t)
  stream.update('<thi', false)
  stream.update('<think>hidden!</think>你好。', false)
  const socket = sockets[0]
  socket.open()
  assert.deepEqual(socket.protocols, ['tts','bearer.dummy'])
  assert.deepEqual(socket.events, [{event:'text',text:'你好。'}])
  const frame = new Int16Array([-32768, 16384]).buffer
  socket.onmessage({data:frame})
  assert.deepEqual([...sources[0].buffer.getChannelData(0)], [-1,0.5])
  assert.equal(sources[0].start.mock.callCount(), 1)
  stream.update('<think>hidden!</think>你好。世界！', true)
  assert.deepEqual(socket.events.slice(1), [{event:'text',text:'世界！'},{event:'finish_text'}])
  socket.onmessage({data:frame})
  assert.ok(sources[1].start.mock.calls[0].arguments[0] > sources[0].start.mock.calls[0].arguments[0])
  socket.finish()
  assert.equal(done.mock.callCount(), 0)
  sources.forEach(source => source.onended())
  assert.equal(done.mock.callCount(), 1)
})

test('rotates long replies without losing text and aborts queued playback', t => {
  const { sockets, sources, done, stream, controller } = fixture(t)
  const text = '好'.repeat(4200)
  stream.update(text,true)
  sockets[0].open()
  sockets[0].finish()
  sockets[1].open()
  assert.equal(sockets.flatMap(s => s.events.filter(e => e.event === 'text').map(e => e.text)).join(''), text)
  sockets[1].onmessage({data:new Int16Array([100]).buffer})
  controller.abort()
  assert.equal(sockets[1].readyState, 3)
  assert.equal(sources[0].stop.mock.callCount(), 1)
  assert.equal(done.mock.callCount(), 1)
})
