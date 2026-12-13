import assert from 'node:assert/strict'
import test from 'node:test'
import { localFixture } from './user-fixture.mjs'
import { createDefaultUser, createUser, deleteUser, updateUser, listUsers, lockUser, closeAccounts, openAccounts, unlockUser, readBio, readPreference, writePreference } from '../src/chat/localUsers.ts'
import { readModel, readMcp, readOtherTools, readAsr, saveSetting } from '../src/chat/settings.ts'
import { saveBranch, listHistory, loadHistory, deleteHistory, importHistory, saveProject, listProjects, deleteProject, readFileReference, writeFileReference } from '../src/chat/storage.ts'
import { newNode } from '../src/chat/messageTree.ts'
import { searchHistory } from '../src/chat/history-search.ts'
import { exportChats } from '../src/chat/chatBackup.ts'
import { messageText } from '../src/chat/types.ts'

function connect(factory, version, upgrade) {
  return new Promise((resolve, reject) => {
    const request = factory.open('MeowssengerDB', version)
    request.onupgradeneeded = () => upgrade(request.result)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
async function inspect(factory, store, modify) {
  const db = await connect(factory)
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(store, modify ? 'readwrite' : 'readonly')
      const table = tx.objectStore(store)
      const read = table.getAll()
      read.onsuccess = () => modify?.(read.result, table)
      tx.oncomplete = () => resolve(read.result)
      tx.onabort = () => reject(tx.error)
    })
  } finally { db.close() }
}
const model = { api: 'openai-completions', id: 'private-model', apiKey: 'private-key', baseUrl: 'https://example.org/v1' }
const mcp = { mcpServers: { m: { url: 'https://example.org/mcp', headers: { Authorization: 'private-header' } } } }
const ref = JSON.stringify(['https://private-endpoint.example', 'provider', 'pdf'])
const file = { type: 'attachment', payload: { id: 'pdf', name: 'private-file.pdf', mime: 'application/pdf', data: 'private-bytes' } }
const folder = { id: 'same-folder', name: 'private-folder', instructions: 'private-instructions', files: [file], revision: 1 }
const signal = new AbortController().signal

test('v5 upgrade adopts existing settings and data once, then protects the default user across reloads', async t => {
  const legacy = new Map([['meow-theme', 'dark'], ['meow-language', 'zh-CN'], ['meow-settings-v1-model', JSON.stringify(model)],
    ['meow-settings-v1-mcp', JSON.stringify(mcp)], ['meow-settings-v1-asr', JSON.stringify({ apiKey: 'private-asr' })],
    ['meow-settings-v1-tools', JSON.stringify({ amap: { enabled: true, apiKey: 'private-amap' } })], ['unrelated', 'untouched']])
  const factory = await localFixture(t, { legacy, async prepare(factory) {
    const old = await connect(factory, 5, db => {
      db.createObjectStore('chatHistory', { keyPath: 'id' }).add({ id: 'chat', name: 'private-title',
        projectId: folder.id, messages: [{ type: 'user', content: 'private-text', created_time: 2 }] })
      db.createObjectStore('projects', { keyPath: 'id' }).add(folder)
      db.createObjectStore('files', { keyPath: 'id' }).add({ id: ref, fileId: 'private-file-id', attachmentId: 'pdf' })
    })
    old.close()
  } })
  assert.deepEqual([...legacy], [['unrelated', 'untouched']])
  assert.deepEqual(await listUsers(), [{ id: 'default', name: '', protected: false }])
  const check = async () => {
    assert.equal((await listHistory())[0].projectId, folder.id)
    assert.equal(messageText((await loadHistory('chat')).nodes[0]), 'private-text')
    assert.equal((await listProjects())[0].files[0].payload.data, 'private-bytes')
    assert.equal((await readFileReference(ref)).fileId, 'private-file-id')
    assert.deepEqual(readModel(), model)
    assert.deepEqual(readMcp(), mcp)
    assert.equal(readAsr().apiKey, 'private-asr')
    assert.equal(readOtherTools().amap.apiKey, 'private-amap')
    assert.equal(readPreference('meow-theme'), 'dark')
    assert.equal(readPreference('meow-language'), 'zh-CN')
  }
  await check()
  await updateUser('', '', 'my password')
  const db = await connect(factory)
  assert.deepEqual([...db.objectStoreNames], ['chats', 'folders', 'references', 'users'])
  db.close()
  for (const store of ['users', 'chats', 'folders', 'references']) {
    const [row] = await inspect(factory, store)
    assert.doesNotMatch(JSON.stringify(row), /private-|my password/)
    assert.ok((row.data ?? row.prefs).ciphertext instanceof Uint8Array)
  }
  closeAccounts()
  assert.equal((await openAccounts())[0].protected, true)
  await assert.rejects(unlockUser('default', ''), /Incorrect password/)
  await assert.rejects(unlockUser('default', 'wrong'), /Incorrect password/)
  await assert.rejects(listHistory(), /Sign in/)
  await assert.rejects(writePreference('meow-theme', 'light'), /Sign in/)
  assert.equal(readModel().apiKey, '')
  await unlockUser('default', 'my password')
  await check()
  await assert.rejects(updateUser('Renamed', 'wrong', ''), /Incorrect password/)
  const encryptedChat = await inspect(factory, 'chats')
  await updateUser('Renamed', 'my password', 'new password')
  assert.deepEqual(await inspect(factory, 'chats'), encryptedChat)
  lockUser()
  await assert.rejects(unlockUser('default', 'my password'), /Incorrect password/)
  await unlockUser('default', 'new password')
  await check()
  await updateUser('', 'new password', '')
  lockUser()
  assert.equal((await unlockUser('default', '')).protected, false)
  await check()
})

test('two users with identical imported IDs have separate search, exports, projects, PDF handles and preferences', async t => {
  await localFixture(t)
  async function populate(label) {
    await saveProject({ ...folder, name: label, revision: 0 })
    const node = newNode(null, 'user', label)
    await importHistory([{ id: 'same', name: label, tree: { leafId: node.id, nodes: [node] } }], 'skip', new Set())
    await writeFileReference(ref, { fileId: label, expiresAt: null }, 'pdf')
    await saveSetting('model', { ...model, apiKey: label }, null)
    await saveSetting('mcp', { mcpServers: { [label]: { type: 'clock' } } }, null)
    await writePreference('meow-language', label === 'Alice' ? 'zh-CN' : 'en')
  }
  async function check(label, other) {
    assert.equal((await listProjects())[0].name, label)
    assert.equal((await readFileReference(ref)).fileId, label)
    assert.equal(readModel().apiKey, label)
    assert.deepEqual(Object.keys(readMcp().mcpServers), [label])
    assert.equal(readPreference('meow-language'), label === 'Alice' ? 'zh-CN' : 'en')
    assert.equal((await searchHistory(other, undefined, signal)).length, 0)
    assert.equal((await searchHistory(label, {}, signal)).length, 1)
    const [{ id, name }] = await listHistory()
    const { blob } = await exportChats([{ id, name, load: () => loadHistory(id) }], 'backup', true)
    const text = await blob.text()
    assert.ok(text.includes(label) && !text.includes(other))
  }
  await updateUser('Alice', '')
  await populate('Alice')
  lockUser()
  await assert.rejects(createUser('  ALICE ', ''), /already taken/)
  const bob = await createUser('Bob', 'secret')
  assert.deepEqual(await listProjects(), [])
  assert.deepEqual(await listHistory(), [])
  assert.equal((await loadHistory('same')).nodes.length, 0)
  assert.equal(await readFileReference(ref), undefined)
  assert.equal(readModel().apiKey, '')
  assert.equal(readPreference('meow-language'), null)
  await populate('Bob')
  await check('Bob', 'Alice')
  await deleteProject((await listProjects())[0])
  await deleteHistory('same')
  assert.equal(await readFileReference(ref), undefined)
  lockUser()
  await unlockUser('default', '')
  await check('Alice', 'Bob')
  lockUser()
  await unlockUser(bob.id, 'secret')
  assert.deepEqual(await listHistory(), [])
  assert.equal(readModel().apiKey, 'Bob')
  lockUser()
  const guest = await createUser('Guest', '')
  lockUser()
  assert.deepEqual(await unlockUser(guest.id, ''), guest)
  assert.equal(readModel().apiKey, '')
})

test('an older tab cannot overwrite settings or write plaintext after a password change', async t => {
  await localFixture(t)
  const tab = await import('../src/chat/localUsers.ts?second-tab')
  t.after(tab.closeAccounts)
  await tab.openAccounts()
  await tab.unlockUser('default', '')
  await tab.writePreference('meow-settings-v1-model', JSON.stringify(model))
  await assert.rejects(saveSetting('model', model, null), /another tab/)
  await tab.updateUser('', '', 'changed')
  const node = newNode(null, 'user', 'should not persist')
  await assert.rejects(saveBranch('new', node.id, node, true), /Sign in/)
  await assert.rejects(writePreference('meow-theme', 'light'), /Sign in/)
  lockUser()
  await unlockUser('default', 'changed')
  assert.deepEqual(await listHistory(), [])
  assert.deepEqual(readModel(), model)
})

test('authentication failure rolls back the entire conversion, including preferences', async t => {
  const factory = await localFixture(t)
  await updateUser('', '', 'original')
  await writePreference('meow-theme', 'dark')
  for (const id of ['a', 'b']) {
    const node = newNode(null, 'user', 'private-' + id)
    await saveBranch(id, node.id, node, true)
  }
  await inspect(factory, 'chats', ([a, b], table) => table.put({ ...b, data: a.data }))
  await assert.rejects(loadHistory('b'))
  await assert.rejects(updateUser('', 'original', ''))
  const [record] = await inspect(factory, 'users')
  assert.ok(record.protection && record.prefs.ciphertext)
  assert.ok((await inspect(factory, 'chats')).every(row => row.data.ciphertext))
  lockUser()
  await unlockUser('default', 'original')
  assert.equal(readPreference('meow-theme'), 'dark')
  assert.equal(messageText((await loadHistory('a')).nodes[0]), 'private-a')
})

test('v2 file-only installs retain legacy file bytes through encryption and removal', async t => {
  const factory = await localFixture(t, { async prepare(factory) {
    const old = await connect(factory, 2, db => {
      db.createObjectStore('files', { keyPath: 'id' }).add({ id: 'original', name: 'private-document',
        type: 'text/plain', lastModified: 1234, handle: new Blob(['private-contents']) })
    })
    old.close()
  } })
  await updateUser('', '', 'password')
  const [row] = await inspect(factory, 'references')
  assert.ok(row.file.ciphertext instanceof Uint8Array)
  assert.doesNotMatch(JSON.stringify(row), /private-document|private-contents/)
  const saved = await readFileReference('original')
  assert.equal(await saved.handle.text(), 'private-contents')
  await updateUser('', 'password', '')
  assert.equal(await (await readFileReference('original')).handle.text(), 'private-contents')
})

test('locking cancels already queued writes and never exposes preferences while locked', async t => {
  await localFixture(t)
  await writePreference('meow-language', 'en')
  const pending = writePreference('meow-language', 'zh-CN')
  lockUser()
  await assert.rejects(pending, /Sign in/)
  assert.equal(readPreference('meow-language'), null)
  await unlockUser('default', '')
  assert.equal(readPreference('meow-language'), 'en')
})

test('deleting an extra user requires confirmation and only erases that user’s rows', async t => {
  const factory = await localFixture(t)
  await assert.rejects(deleteUser('', ''), /does not match/)
  await saveProject({ ...folder, revision: 0 })
  lockUser()
  const bob = await createUser('Bob', 'current password')
  await saveProject({ ...folder, revision: 0 })
  await writeFileReference(ref, { fileId: 'bob', expiresAt: null }, 'pdf')
  const node = newNode(null, 'user', 'message')
  await saveBranch('new', node.id, node, true)
  await assert.rejects(deleteUser('Bob', 'wrong'), /Incorrect password/)
  await assert.rejects(deleteUser('Alice', 'current password'), /does not match/)
  assert.equal((await listHistory()).length, 1)
  await deleteUser('Bob', 'current password')
  for (const store of ['users', 'folders', 'references', 'chats']) {
    assert.ok((await inspect(factory, store)).every(r => (r.owner ?? r.id) !== bob.id))
  }
  await unlockUser('default', '')
  assert.equal((await listProjects())[0].name, folder.name)
})

test('local profile keeps the bio private and displays only the avatar and hint before unlock', async t => {
  const factory = await localFixture(t)
  const avatar = 'data:image/jpeg;base64,/9j/2Q=='
  const bio = 'A private introduction'
  const passwordHint = 'The old library'
  await updateUser('Alice', '', 'orange orchard', { bio, passwordHint, avatar })
  assert.equal(readBio(), bio)
  assert.equal(JSON.stringify(await inspect(factory, 'users')).includes(bio), false)
  closeAccounts()
  const [alice] = await openAccounts()
  assert.deepEqual(alice, { id: 'default', name: 'Alice', protected: true, passwordHint, avatar })
  assert.equal(readBio(), '')
  await assert.rejects(unlockUser(alice.id, passwordHint), /Incorrect password/)
  const guest = await createUser('Visitor', '', { bio: 'Visitor bio', passwordHint: 'Discard this' })
  assert.equal(guest.passwordHint, undefined)
  assert.equal(guest.avatar, undefined)
  assert.equal(readBio(), 'Visitor bio')
  lockUser()
  await unlockUser(alice.id, 'orange orchard')
  assert.equal(readBio(), bio)
  await assert.rejects(updateUser('Alice', 'wrong', undefined, { bio: 'overwrite' }), /Incorrect password/)
  await assert.rejects(updateUser('Alice', 'orange orchard', undefined, { passwordHint: 'My ORANGE ORCHARD' }), /does not contain/)
  assert.equal(readBio(), bio)
  const changed = await updateUser('Alice', 'orange orchard', 'different', { avatar: '', bio: 'Edited bio' })
  assert.equal(changed.avatar, undefined)
  assert.equal(changed.passwordHint, undefined)
  lockUser()
  await unlockUser(alice.id, 'different')
  assert.equal(readBio(), 'Edited bio')
  const edited = await updateUser('Alice', 'different', undefined, { passwordHint: 'Third shelf' })
  assert.equal(edited.passwordHint, 'Third shelf')
  await updateUser('Alice', 'different', '', { bio: '', passwordHint: 'Third shelf' })
  assert.equal(readBio(), '')
  assert.equal((await listUsers())[0].passwordHint, undefined)
})

test('profile creation validates optional fields and never accepts a remote avatar URL', async t => {
  await localFixture(t)
  lockUser()
  await assert.rejects(createUser('Pat', 'pass', { passwordHint: 'pass' }), /does not contain/)
  await assert.rejects(createUser('Pat', '', { avatar: 'https://example.org/track.png' }), /valid avatar/)
  await assert.rejects(createUser('Pat', '', { avatar: 'data:image/svg+xml;base64,SGVsbG8=' }), /valid avatar/)
  await assert.rejects(createUser('Pat', '', { bio: 'x'.repeat(501) }), /too long/)
  await assert.rejects(createUser('Pat', 'pass', { passwordHint: 'x'.repeat(121) }), /too long/)
  assert.equal((await listUsers()).length, 1)
  const user = await createUser('Pat', 'pass', { passwordHint: 'What was the title?', bio: 'Private text' })
  assert.equal(user.passwordHint, 'What was the title?')
  assert.equal(readBio(), 'Private text')
  lockUser()
  assert.equal(readBio(), '')
})

test('deleting the last default user requires a typed name, clears all stores and stays empty until explicit recreation', async t => {
  const factory = await localFixture(t, { legacy: new Map([['meow-settings-v1-model', JSON.stringify(model)]]) })
  await saveProject({ ...folder, revision: 0 })
  await writeFileReference(ref, { fileId: 'private-handle', expiresAt: null }, 'pdf')
  const node = newNode(null, 'user', 'private chat')
  await saveBranch('chat', node.id, node, true)
  await updateUser('', '', 'secret', { passwordHint: 'hint', bio: 'intro' })
  await assert.rejects(deleteUser('', 'secret'), /does not match/)
  await assert.rejects(deleteUser('wrong', 'secret'), /does not match/)
  await assert.rejects(deleteUser('默认用户', 'wrong'), /Incorrect password/)
  assert.equal((await listHistory()).length, 1)
  assert.equal(readModel().apiKey, 'private-key')
  const [old] = await inspect(factory, 'users')
  await deleteUser('默认用户', 'secret')
  await assert.rejects(listHistory(), /Sign in/)
  for (const name of ['users', 'chats', 'folders', 'references']) assert.deepEqual(await inspect(factory, name), [])
  closeAccounts()
  assert.deepEqual(await openAccounts(), [])
  await assert.rejects(unlockUser('default', 'secret'), /Sign in/)
  assert.deepEqual(await createDefaultUser(), { id: 'default', name: '', protected: false })
  assert.equal(readBio(), '')
  assert.equal(readModel().apiKey, '')
  assert.deepEqual(await listHistory(), [])
  const [fresh] = await inspect(factory, 'users')
  assert.notEqual(fresh.generation, old.generation)
  await deleteUser('Default user', '')
  assert.deepEqual(await listUsers(), [])
})

test('default can be recreated alongside other users without stale tabs restoring the old settings', async t => {
  await localFixture(t)
  await updateUser('First', '')
  await writePreference('meow-language', 'en')
  const tab = await import('../src/chat/localUsers.ts?old-default')
  t.after(tab.closeAccounts)
  await tab.openAccounts()
  await tab.unlockUser('default', '')
  lockUser()
  const other = await createUser('Second', 'second-password')
  await saveSetting('model', model, null)
  await saveProject({ ...folder, revision: 0 })
  lockUser()
  await assert.rejects(createDefaultUser(), /already exists/)
  await unlockUser('default', '')
  await assert.rejects(deleteUser('Default user', ''), /does not match/)
  await deleteUser('First', '')
  assert.deepEqual(await listUsers(), [other])
  await createDefaultUser()
  await assert.rejects(tab.writePreference('meow-language', 'en'), /Sign in/)
  assert.equal(readPreference('meow-language'), null)
  assert.deepEqual(await listProjects(), [])
  lockUser()
  await unlockUser(other.id, 'second-password')
  assert.equal(readModel().apiKey, model.apiKey)
  assert.equal((await listProjects())[0].name, folder.name)
})
