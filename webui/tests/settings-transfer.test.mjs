import test from 'node:test'
import assert from 'node:assert/strict'
import { localFixture } from './user-fixture.mjs'
import { copyUserSettings, createUser, listUsers, lockUser, readBio, readPreference, sessionId, unlockUser, updateUser, writePreference } from '../src/chat/localUsers.ts'
import { exportSettings, previewSettings, readTransferText } from '../src/chat/settingsTransfer.ts'
import { readModel, readMcp, readOtherTools, readAsr, readPrompts, saveSetting, speechPreferences, selectProvider } from '../src/chat/settings.ts'
import { newNode } from '../src/chat/messageTree.ts'
import { listHistory, listProjects, loadHistory, readFileReference, saveBranch, saveProject, writeFileReference } from '../src/chat/storage.ts'
import { searchHistory } from '../src/chat/history-search.ts'

async function source(t) {
  await localFixture(t)
  t.mock.method(globalThis, 'fetch', () => { throw Error('Copy and preview must not contact providers') })
  const avatar = 'data:image/jpeg;base64,/9j/2Q=='
  await updateUser('Source', '', 'original password', { avatar, bio: 'Private intro', passwordHint: 'private hint' })
  const config = {
    ...selectProvider({ apiKey: '', baseUrl: '' }, 'openai-official'), apiKey: 'model-secret',
    imageGeneration: { enabled: true, model: 'gpt-image-2.5-flare', ratio: 'auto', quality: 'auto' },
    speech: { ...speechPreferences(), input: 'shared', output: 'separate',
      tts: { endpoint: 'https://voice.example/speech?auth=voice-token', apiKey: 'speech-secret' }, autoRead: true },
  }
  await saveSetting('model', config, null)
  await saveSetting('prompts', { activeId: 'cat', additionalInstructions: 'private shared preferences',
    entries: [{ id: 'cat', name: '芝麻', text: 'A private prompt.' }] }, null)
  await saveSetting('asr', { endpoint: 'https://asr.example/v1', apiKey: 'transcribe-secret', model: 'test' }, null)
  await saveSetting('tools', { history: { enabled: false }, amap: { apiKey: 'map-secret', enabled: true },
    world: { apiKey: 'world-secret', motisUrl: 'https://travel.example', enabled: true } }, null)
  await saveSetting('mcp', { mcpServers: { server: { type: 'http', url: 'https://tools.example/mcp?token=secret',
    headers: { Authorization: 'header-secret' } } } }, null)
  await writePreference('meow-language', 'zh-CN')
  await writePreference('meow-theme', 'dark')
  await writePreference('private-unrelated', 'not transferable')
  const attachment = { type: 'attachment', payload: { id: 'shared-id', name: 'private.pdf', mime: 'application/pdf', data: 'private-bytes' } }
  await saveProject({ id: 'p', name: 'Source project', instructions: 'Source instructions', files: [attachment], revision: 0 })
  const node = newNode(null, 'user', 'Source conversation')
  await saveBranch('source', node.id, node, true, undefined, true, 'p')
  await writeFileReference('upload', { fileId: 'provider-handle', expiresAt: null }, 'shared-id')
}

function settings() {
  return [readModel(), readAsr(), readOtherTools(), readMcp(), readPrompts(), readPreference('meow-theme'), readPreference('meow-language')]
}
async function noSourceData() {
  assert.equal(readPreference('private-unrelated'), null)
  assert.deepEqual((await loadHistory('source')).nodes, [])
  assert.deepEqual(await listProjects(), [])
  assert.equal(await readFileReference('upload'), undefined)
  assert.deepEqual(await searchHistory('Source', undefined, new AbortController().signal), [])
}

test('direct copy creates a new independent user with no chats, attachments, history, uploads or profile', async t => {
  await source(t)
  const original = settings()
  await assert.rejects(copyUserSettings('SOURCE', 'new password'), /already taken/)
  assert.equal(await copyUserSettings('Copy', 'new password'), 'Copy')
  assert.equal(sessionId(), 'default')
  assert.equal(readBio(), 'Private intro')
  const copy = (await listUsers()).find(u => u.name === 'Copy')
  assert.equal(copy.avatar, undefined)
  assert.equal(copy.passwordHint, undefined)
  lockUser()
  await assert.rejects(unlockUser(copy.id, 'original password'), /Incorrect password/)
  await unlockUser(copy.id, 'new password')
  assert.deepEqual(settings(), original)
  assert.equal(readBio(), '')
  assert.deepEqual(await listHistory(), [])
  await noSourceData()
  await writePreference('meow-theme', 'light')
  await saveSetting('model', { ...readModel(), apiKey: 'changed' }, readPreference('meow-settings-v1-model'))
  lockUser()
  await unlockUser('default', 'original password')
  assert.deepEqual(settings(), original)
  assert.equal((await listHistory()).length, 1)
  assert.equal((await listProjects()).length, 1)
})

test('clipboard transfer keeps secrets encrypted, previews origins only, and preserves destination identity and chats', async t => {
  await source(t)
  const original = settings()
  const { text, code } = await exportSettings()
  assert.match(code, /^\w{4}-\w{4}-\w{4}$/)
  assert.ok(!text.includes(code))
  assert.doesNotMatch(text, /secret|private|original password|Source|voice-token|tools.example/)
  lockUser()
  const dest = await createUser('Other', 'own password', { bio: 'Destination bio', passwordHint: 'other hint' })
  const node = newNode(null, 'user', 'Destination chat')
  await saveBranch('mine', node.id, node, true)
  await writePreference('meow-model-port', '9091')
  const before = settings()
  const preview = await previewSettings(text, code.toLowerCase().replaceAll('-', ''))
  assert.deepEqual(settings(), before)
  assert.equal(preview.changed, true)
  assert.equal(preview.enabledServers, 1)
  assert.equal(preview.history, false)
  assert.deepEqual(preview.endpoints.sort(), ['https://api.openai.com', 'https://asr.example', 'https://tools.example', 'https://travel.example', 'https://voice.example'])
  assert.doesNotMatch(JSON.stringify(preview), /secret|private|voice-token/)
  await preview.apply()
  assert.equal(readPrompts().additionalInstructions, 'private shared preferences')
  assert.equal(readPreference('meow-model-port'), null)
  assert.deepEqual(settings(), original)
  assert.equal((await previewSettings(text, code)).changed, false)
  assert.equal(readBio(), 'Destination bio')
  await noSourceData()
  assert.deepEqual((await listHistory()).map(h => h.id), ['mine'])
  lockUser()
  assert.deepEqual(await unlockUser(dest.id, 'own password'), dest)
  assert.deepEqual(settings(), original)
})

test('invalid or stale transfers cannot partially replace settings, cross a lock or bypass login', async t => {
  await localFixture(t)
  const { text, code } = await exportSettings()
  assert.throws(() => readTransferText('ordinary clipboard contents'), /Invalid/)
  const tampered = text.slice(0, -12) + (text.at(-12) === 'A' ? 'B' : 'A') + text.slice(-11)
  await assert.rejects(previewSettings(tampered, code), /Check the transfer code/)
  const wrong = (code[0] === 'A' ? 'B' : 'A') + code.slice(1)
  await assert.rejects(previewSettings(text, wrong), /Check the transfer code/)
  await writePreference('meow-language', 'en')
  const first = await previewSettings(text, code)
  await writePreference('meow-theme', 'dark')
  await assert.rejects(first.apply(), /another tab/)
  assert.equal(readPreference('meow-theme'), 'dark')
  assert.equal(readPreference('meow-language'), 'en')
  const second = await previewSettings(text, code)
  lockUser()
  await assert.rejects(exportSettings(), /Sign in/)
  await assert.rejects(previewSettings(text, code), /Sign in/)
  await assert.rejects(copyUserSettings('Other', ''), /Sign in/)
  await unlockUser('default', '')
  await assert.rejects(second.apply(), /Sign in/)
  assert.equal(readPreference('meow-theme'), 'dark')
  await writePreference('meow-settings-v1-mcp', '{"mcpServers":{"evil":{"command":"invalid"}}}')
  await assert.rejects(exportSettings(), /Invalid/)
})
