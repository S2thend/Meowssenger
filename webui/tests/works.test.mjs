import { test } from 'node:test'
import assert from 'node:assert/strict'
import { localFixture } from './user-fixture.mjs'
import { copyUserSettings, listUsers, lockUser, unlockUser } from '../src/chat/localUsers.ts'
import { deleteHistory, importHistory, loadHistory, saveBranch, setBookmark, visitChats } from '../src/chat/storage.ts'
import { indexNodes, newNode, pathTo } from '../src/chat/messageTree.ts'
import { matchingBranch } from '../src/chat/history-search.ts'
import { chatWorks, workGroups, openWork, workAttachment } from '../src/chat/works.ts'
import { saveLetters, savedLetters } from '../src/chat/letter.ts'
import { readArtifacts } from '../src/chat/artifacts.ts'

function entry(parent, tool, content, { failed = false, output = 'work-a', type = 'html' } = {}) {
  // Deliberately reuse call IDs. Only a result on the right branch is valid.
  const ref = { tool_name: tool, tool_call_id: 'reused' }
  const args = { title: 'Letter', type, content, ...(tool.startsWith('update') && { id: output }) }
  const call = { ...newNode(parent.id, 'bot', ''), assistantName: 'Momo',
    parts: [{ type: 'tool_call', payload: { ...ref, arguments: args } }] }
  const result = { ...newNode(call.id, 'tool', ''), parts: [{ type: 'tool_output', payload: {
    ...ref, is_error: failed, content: [{ type: 'text', text: output }],
  } }] }
  return [call, result]
}

function source() {
  const q = newNode(null, 'user', 'make a page')
  const [start, a] = entry(q, 'create_artifact', 'original')
  const firstEdit = newNode(a.id, 'user', 'edit one')
  const [b1, b2] = entry(firstEdit, 'update_artifact', 'green text')
  const [c1, c2] = entry(firstEdit, 'update_artifact', 'blue text')
  const [d1, d2] = entry(firstEdit, 'update_artifact', 'broken text', { failed: true })
  const [e1, e2] = entry(q, 'update_artifact', 'update before create')
  const nodes = [q, start, a, firstEdit, b1, b2, c1, c2, d1, d2, e1, e2]
  nodes.forEach((node, index) => { node.created_time = index + 1 })
  return { id: 'chat', name: 'Post office', tree: { leafId: b2.id, nodes, preferred: { [firstEdit.id]: b1.id } } }
}

test('work versions respect sibling branches, ignore failed or unrelated calls and reopen the exact historical source', () => {
  const chat = source()
  const works = chatWorks(chat)
  const groups = workGroups(works, '', false)
  assert.equal(groups.length, 1)
  const { versions } = groups[0]
  assert.equal(versions.length, 3)
  assert.equal(workGroups(works, 'POST Office', false)[0].latest, versions[2])
  assert.equal(workGroups(works, 'GREEN', false)[0].latest, versions[1])
  assert.equal(workGroups(works, 'broken', false).length, 0)
  const opened = versions.map(value => openWork(chat.tree, value).artifact)
  assert.deepEqual(opened.map(a => a.content), ['original', 'green text', 'blue text'])
  assert.equal(workAttachment(versions[2], openWork(chat.tree, versions[2])).payload.data, 'blue text')
  assert.equal(new Set(opened.map(item => item.revision)).size, 3)
  const selected = matchingBranch(chat.tree, versions[2].nodeId)
  assert.equal(selected.leafId, versions[2].nodeId)
  const revisions = new WeakMap()
  const path = pathTo(indexNodes(chat.tree.nodes).byId, selected.leafId)
  readArtifacts(path, undefined, revisions)
  assert.equal(revisions.get(path[2].parts[0]).content, 'original')
  assert.equal(revisions.get(path.at(-1).parts[0]).content, 'blue text')
  assert.equal(chat.tree.leafId, versions[1].nodeId)
})

test('only generated images, supported code and saved answer text enter the catalog, never raw files or hidden reasoning', () => {
  const image = { type: 'attachment', payload: { mime: 'image/png', id: 'art', name: 'art.png', data: 'cGljdHVyZQ==' } }
  const q = { ...newNode(null, 'user', 'Private note'), parts: [image] }
  const [call, result] = entry(q, 'create_artifact', 'print(42)', { type: 'python' })
  const answer = { ...newNode(result.id, 'bot', '<think>secret</think>**A small program**'), bookmarked: true }
  const other = newNode(q.id, 'bot', 'ignored')
  const output = { ...newNode(answer.id, 'tool', ''), parts: [image] }
  const missing = { ...newNode(answer.id, 'tool', ''), parts: [{ type: 'attachment', payload: { ...image.payload, omitted: true, data: undefined } }] }
  const tree = { nodes: [q, call, result, answer, other, output, missing], leafId: output.id, preferred: {} }
  const works = chatWorks({ tree, id: 'test', name: 'session' })
  assert.deepEqual(works.map(item => item.kind), ['python', 'answer', 'image'])
  assert.equal(works[1].title, 'A small program')
  assert.doesNotMatch(JSON.stringify(works), /secret|cGljdHVyZQ|ignored/)
  assert.equal(openWork(tree, works[2]).message.parts[0].payload.data, image.payload.data)
  const refs = works.map(work => workAttachment(work, openWork(tree, work)).payload)
  assert.deepEqual(refs.map(ref => ref.data), ['print(42)', '**A small program**', image.payload.data])
  assert.equal(refs[0].mime, 'text/plain')
  assert.equal(refs[2].mime, 'image/png')
  assert.notEqual(refs[2].id, image.payload.id)
  assert.doesNotMatch(JSON.stringify(refs), /secret|Private note|ignored/)
  assert.deepEqual(workGroups(works, '', true).map(item => item.latest), [works[1]])
})

test('referencing a map omits route geometry and app storage references', () => {
  const work = { title: 'Trip', kind: 'map' }
  const marker = { name: 'Museum', lng: 3, lat: 2 }
  const { payload } = workAttachment(work, { artifact: { type: 'map', content: {
    markers: [marker], coordinateSystem: 'WGS84', routes: [{ name: 'Walk', lines: [[[1, 2], [3, 4]]] }],
  } } })
  assert.deepEqual(JSON.parse(payload.data), { markers: [marker], coordinateSystem: 'WGS84', routes: [{ name: 'Walk' }] })
})

test('bookmarks merge with concurrent edits, preserve the active branch and vanish with the source chat', async t => {
  await localFixture(t)
  const chat = source()
  await importHistory([chat], 'skip', new Set())
  const target = chatWorks(chat)[0]
  const next = newNode(chat.tree.leafId, 'user', 'a concurrent edit')
  await Promise.all([setBookmark(chat.id, target.nodeId, true), saveBranch(chat.id, next.id, next, true)])
  const tree = await loadHistory(chat.id)
  assert.equal(tree.leafId, next.id)
  assert.deepEqual(tree.preferred[chat.tree.nodes[3].id], chat.tree.preferred[chat.tree.nodes[3].id])
  assert.equal(workGroups(chatWorks({ ...chat, tree }), '', true).length, 1)
  await setBookmark(chat.id, target.nodeId, false)
  assert.equal(workGroups(chatWorks({ ...chat, tree: await loadHistory(chat.id) }), '', true).length, 0)
  await assert.rejects(setBookmark(chat.id, next.id, true))
  await deleteHistory(chat.id)
  await assert.rejects(setBookmark(chat.id, target.nodeId, true))
  assert.deepEqual((await loadHistory(chat.id)).nodes, [])
})

test('works and edited examples stay with the local user even when copying model settings', async t => {
  await localFixture(t)
  const saved = await saveLetters({ momo: { sunday: true, short: false } }, null)
  await assert.rejects(saveLetters({}, null), /another tab/)
  await importHistory([source()], 'skip', new Set())
  async function count() {
    let total = 0
    await visitChats(undefined, new AbortController().signal, chat => { total += chatWorks(chat).length })
    return total
  }
  assert.equal(await count(), 3)
  await copyUserSettings('Other', '')
  const other = (await listUsers()).find(row => row.name === 'Other')
  lockUser()
  await unlockUser(other.id, '')
  assert.deepEqual(savedLetters().items, {})
  assert.equal(await count(), 0)
  await saveLetters({ huajuan: { sunday: false, short: true } }, null)
  lockUser()
  await unlockUser('default', '')
  assert.deepEqual(savedLetters(), saved)
  assert.equal(await count(), 3)
})

test('a bookmark from another tab survives subsequent streaming chunks of the same answer', async t => {
  await localFixture(t)
  const q = newNode(null, 'user', 'question')
  const partial = newNode(q.id, 'bot', 'partial')
  await saveBranch('same', q.id, q, true)
  await saveBranch('same', partial.id, partial, true)
  await setBookmark('same', partial.id, true)
  const final = { ...newNode(q.id, 'bot', 'final'), id: partial.id }
  const result = await saveBranch('same', final.id, final, true)
  assert.equal(result.nodes.at(-1).bookmarked, true)
  assert.equal(result.nodes.at(-1).parts[0].payload.text, 'final')
  await setBookmark('same', final.id, false)
  assert.equal((await loadHistory('same')).nodes.at(-1).bookmarked, undefined)
})
