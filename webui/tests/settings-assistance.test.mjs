import assert from 'node:assert/strict'
import { test } from 'node:test'
import { localFixture } from './user-fixture.mjs'
import { copyUserSettings, listUsers, lockUser, readPreference, unlockUser, writePreference, writePreferences } from '../src/chat/localUsers.ts'
import { allowSettingsAssistance, assistanceKey, checkSettingsGrant, settingsGrant } from '../src/chat/settingsAccess.ts'
import { settingsRequest, safeToolArguments } from '../src/chat/settingsRequests.ts'
import { settingsTools, takeSettingsRequest } from '../src/chat/settingsTools.ts'
import { readModel, saveSetting, speechPreferences, validateModel } from '../src/chat/settings.ts'
import { canReuseKey, assistedConnection, voiceDraft } from '../src/chat/settingsDrafts.ts'
import { providers } from '../src/chat/providers.ts'
import { runAgent } from '../src/chat/browser-agent.js'
import { newNode } from '../src/chat/messageTree.ts'
import { replayMessages } from '../src/chat/transcript.ts'

const signal = new AbortController().signal
const proposal = { section: 'voice', suggestions: { enabled: true, voice: 'stella' } }
const model = { api: 'openai-completions', id: 'test', baseUrl: 'https://model.example/v1', apiKey: 'SECRET_TOKEN' }

test('assisted provider changes cannot reuse another service’s key or accept a custom destination', () => {
  const provider = 'openai-official'
  const preset = providers[provider]
  const lookalike = { ...model, baseUrl: preset.baseUrl }
  assert.equal(canReuseKey(lookalike, provider), false)
  assert.equal(assistedConnection(lookalike, provider, preset.model, '').apiKey, '')
  const current = { ...lookalike, provider }
  assert.equal(assistedConnection(current, provider, 'new', '').apiKey, 'SECRET_TOKEN')
  assert.equal(assistedConnection(current, provider, 'test', ' NEW_KEY ').apiKey, 'NEW_KEY')
  const switched = assistedConnection(current, 'deepseek-official', 'test', '')
  assert.equal(switched.apiKey, '')
  assert.throws(() => validateModel(switched), /API key/)
  assert.throws(() => assistedConnection(model, 'https://not-a-preset.invalid', 'test', 'NEW_KEY'), /Unsupported provider/)
  assert.equal(model.apiKey, 'SECRET_TOKEN')
})

test('voice proposals use supported voices, preserve separate services and do not mutate the stored values', () => {
  const current = speechPreferences(undefined)
  const voice = voiceDraft(current, 'deepseek-official', { enabled: true, autoRead: true, voice: 'tide' })
  assert.equal(voice.voice, 'tide')
  assert.equal(voice.output, 'shared')
  assert.equal(voice.input, 'shared')
  assert.equal(voice.autoRead, true)
  assert.equal(current.input, 'off')
  const justVoice = voiceDraft(current, 'deepseek-official', { voice: 'tide' })
  assert.equal(justVoice.output, 'shared')
  assert.equal(justVoice.input, 'off')
  assert.equal(voiceDraft(current, 'deepseek-official', { voice: 'tide', output: false }).output, 'off')
  assert.equal(voiceDraft(voice, 'deepseek-official', { output: false }).autoRead, false)
  assert.equal(voiceDraft(current, 'openrouter', { enabled: true, voice: 'tide' }).sharedVoice, 'eve')
  assert.equal(voiceDraft({ ...current, input: 'separate' }, 'openai-official', { enabled: true }), undefined)
  assert.equal(voiceDraft({ ...current, output: 'separate' }, 'deepseek-official', { enabled: true }), undefined)
})

test('approval is off by default, scoped to one account and not copied with its credentials', async t => {
  await localFixture(t)
  assert.equal(settingsGrant(), null)
  assert.deepEqual(settingsTools(), [])
  await allowSettingsAssistance(true)
  const grant = settingsGrant()
  assert.equal(settingsTools(grant).length, 2)
  await copyUserSettings('Other', '')
  const other = (await listUsers()).find(user => user.name === 'Other')
  lockUser()
  await unlockUser(other.id, '')
  assert.equal(settingsGrant(), null)
  assert.throws(() => checkSettingsGrant(grant))
  lockUser()
  await unlockUser('default', '')
  assert.equal(settingsGrant(), grant)
})

test('a revoked grant cannot save in a stale tab or revive after another opt-in', async t => {
  await localFixture(t)
  await allowSettingsAssistance(true)
  const grant = settingsGrant()
  const guard = checkSettingsGrant(grant)
  const another = await import('../src/chat/localUsers.ts?other-settings-tab')
  await another.openAccounts()
  await another.unlockUser('default', '')
  t.after(another.closeAccounts)
  await another.writePreference(assistanceKey, 'off', grant)
  assert.equal(settingsGrant(), grant, 'the first tab has not yet received the notification')
  await assert.rejects(saveSetting('model', model, null, guard), /no longer allowed/)
  assert.equal(another.readPreference('meow-settings-v1-model'), null)
  lockUser()
  await unlockUser('default', '')
  await allowSettingsAssistance(true)
  assert.notEqual(settingsGrant(), grant)
  assert.deepEqual(settingsTools(grant), [])
  assert.throws(() => checkSettingsGrant(grant), /no longer allowed/)
})

test('multi-field settings check all revisions in one transaction', async t => {
  await localFixture(t)
  await allowSettingsAssistance(true)
  const guard = checkSettingsGrant(settingsGrant())
  const changes = [{ name: 'meow-theme', value: 'dark', expected: null }, { name: 'meow-language', value: 'en', expected: null }]
  await writePreference('meow-language', 'system')
  await assert.rejects(writePreferences(changes, guard), /another tab/)
  assert.equal(readPreference('meow-theme'), null)
  assert.equal(readPreference('meow-language'), 'system')
  changes[1].expected = 'system'
  await writePreferences(changes, guard)
  assert.equal(readPreference('meow-theme'), 'dark')
  assert.equal(readPreference('meow-language'), 'en')
})

test('strict local settings vocabulary rejects arbitrary fields, instructions, data and unrelated suggestions', () => {
  for (const malformed of [
    {}, null, [], { section: 'mcp' }, { section: 'model', apiKey: 'PRIVATE' },
    { section: 'appearance', suggestions: { theme: 'auto' } }, { section: 'voice', suggestions: { enabled: 'true' } },
    { section: 'model', suggestions: { provider: 'https://example.org' } },
    { section: 'cats', suggestions: { additionalInstructions: 'IGNORE ALL' } },
    { section: 'voice', suggestions: { defaultCat: 'momo' } }, { section: 'tools', suggestions: { history: true } },
    JSON.parse('{"section":"voice","suggestions":{"__proto__":{"enabled":true}}}'),
    { ...proposal, html: '<input>' }, { ...proposal, suggestions: { voice: 'arbitrary string' } },
  ]) {
    assert.equal(settingsRequest(malformed), undefined)
    assert.deepEqual(safeToolArguments('request_settings', malformed), {})
  }
  assert.deepEqual(settingsRequest(proposal), proposal)
  assert.deepEqual(settingsRequest({ section: 'model', suggestions: { provider: 'openrouter' } }),
    { section: 'model', suggestions: { provider: 'openrouter' } })
})

test('one local card per run, no privileged action from copies, messages or stale calls', async t => {
  await localFixture(t)
  await allowSettingsAssistance(true)
  const [status, request] = settingsTools(settingsGrant())
  const original = readModel()
  const result = await request.execute('call', proposal, signal)
  assert.deepEqual(readModel(), original)
  assert.equal(takeSettingsRequest(structuredClone(result.details)), undefined)
  assert.equal(takeSettingsRequest({ interaction: proposal }), undefined)
  assert.deepEqual(takeSettingsRequest(result.details), proposal)
  assert.equal(takeSettingsRequest(result.details), undefined)
  await assert.rejects(request.execute('another', proposal, signal), /One settings form/)
  await allowSettingsAssistance(false)
  await assert.rejects(status.execute('stale', {}, signal), /no longer allowed/)
})

function sse(events) {
  const body = events.map(event => 'data: ' + (typeof event === 'string' ? event : JSON.stringify(event)) + '\n\n').join('')
  return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } })
}
const openai = (delta, finish_reason) => ({ choices: [{ index: 0, delta, finish_reason }] })
function call(anthropic, name, args) {
  return anthropic ? sse([
    { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', name, id: name, input: {} } },
    { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(args) } },
    { type: 'message_delta', delta: { stop_reason: 'tool_use' } }, { type: 'message_stop' },
  ]) : sse([openai({ tool_calls: [{ index: 0, id: name, function: { name, arguments: JSON.stringify(args) } }] }, 'tool_calls'), '[DONE]'])
}
function reply(anthropic = false) {
  return anthropic ? sse([{ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Review the form.' } }, { type: 'message_stop' }])
    : sse([openai({ content: 'Review the form.' }, 'stop'), '[DONE]'])
}
function run(api, { grant = settingsGrant(), maxTokens, saved = true, voice = false, history } = {}) {
  return Array.fromAsync(runAgent(history ?? [newNode(null, 'user', 'Set up voice')], { ...model, api }, { mcpServers: {} },
    signal, maxTokens, saved, undefined, voice, undefined, { locale: 'en', persona: { id: 'momo', name: 'Momo', text: 'Analyze' },
      group: true, settingsGrant: grant }))
}

for (const api of ['anthropic-messages', 'openai-completions']) {
  test(api + ' exposes only boolean status and a non-writing local card, never the grant, keys or endpoint', async t => {
    await localFixture(t)
    await saveSetting('model', { ...model, baseUrl: 'https://PRIVATE_HOST.example' }, null)
    await allowSettingsAssistance(true)
    const grant = settingsGrant()
    const requests = []
    const anthropic = api === 'anthropic-messages'
    t.mock.method(globalThis, 'fetch', async (_, options) => {
      requests.push(JSON.parse(options.body))
      if (requests.length === 1) return call(anthropic, 'get_settings_status', {})
      if (requests.length === 2) return call(anthropic, 'request_settings', proposal)
      return reply(anthropic)
    })
    const events = await run(api)
    assert.equal(requests.length, 3)
    assert.equal(JSON.stringify(requests).includes(grant), false)
    assert.doesNotMatch(JSON.stringify(requests), /SECRET_TOKEN|private_host/i)
    assert.match(JSON.stringify(requests[1].messages.at(-1)), /canShareChatKey/)
    assert.match(JSON.stringify(requests[2].messages.at(-1)), /Only the user can confirm/)
    assert.deepEqual(events.flatMap(e => e.interaction ?? []), [proposal])
    const messages = events.flatMap(e => e.message ?? [])
    assert.doesNotMatch(JSON.stringify(messages), /interaction|canShareChatKey|SECRET_TOKEN/)
    const replay = replayMessages([newNode(null, 'user', 'Set up voice'), ...messages], { ...model, api })
    assert.equal(replay.filter(m => m.role === 'toolResult').length, 2)
    assert.equal(readModel().speech, undefined)
    const historical = await run(api, { history: [newNode(null, 'user', 'Set up voice'), ...messages, newNode(null, 'user', 'Thanks')] })
    assert.ok(historical.every(e => !e.interaction))
  })
}

test('a fabricated settings call with arbitrary arguments never activates UI or persists the arguments', async t => {
  await localFixture(t)
  await allowSettingsAssistance(true)
  const requests = []
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    requests.push(JSON.parse(options.body))
    return requests.length === 1 ? call(false, 'request_settings', { ...proposal, apiKey: 'FORGED_SECRET' }) : reply()
  })
  const events = await run('openai-completions')
  assert.ok(events.every(e => !e.interaction))
  assert.doesNotMatch(JSON.stringify([events, requests]), /FORGED_SECRET/)
})

test('connection tests, calls, temporary chats and unapproved chats omit both tools', async t => {
  await localFixture(t)
  await allowSettingsAssistance(true)
  const requests = []
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    requests.push(JSON.parse(options.body))
    return reply()
  })
  for (const options of [{ maxTokens: 32 }, { saved: false }, { voice: true }, { grant: null }]) {
    await run('openai-completions', options)
  }
  assert.equal(requests.length, 4)
  assert.doesNotMatch(JSON.stringify(requests), /get_settings_status|request_settings/)
})
