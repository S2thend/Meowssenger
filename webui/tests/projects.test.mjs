import test from 'node:test'
import assert from 'node:assert/strict'
import { IDBFactory } from 'fake-indexeddb'
import { chatProject, checkHistoryStorage, deleteProject, importHistory, listHistory, listProjects, loadHistory, moveChats,
  readFileReference, saveBranch, saveProject, writeFileReference } from '../src/chat/storage.ts'
import { historyTools, matchingBranch, searchHistory } from '../src/chat/history-search.ts'
import { newNode } from '../src/chat/messageTree.ts'
import { runAgent } from '../src/chat/browser-agent.js'

const signal = new AbortController().signal
const file = (id, mime, data) => ({ type: 'attachment', payload: { id, name: id, mime, data } })
const folder = (id, files = []) => saveProject({ id, name: ' ' + id + ' ', files, instructions: 'Context for ' + id, revision: 0 })
async function createChat(id, projectId, prompt) {
  const node = newNode(null, 'user', prompt)
  await saveBranch(id, node.id, node, true, signal, true, projectId)
  return node
}

test('projects, saved conversations and private history retrieval', async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
  Object.defineProperty(globalThis, 'indexedDB', { value: new IDBFactory(), configurable: true })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'indexedDB', original)
    else delete globalThis.indexedDB
  })
  await t.test('v4 migration preserves legacy chats, PDF indexes and existing file handles', async () => {
    await new Promise((resolve, reject) => {
      const request = globalThis.indexedDB.open('MeowssengerDB', 4)
      request.onerror = () => reject(request.error)
      request.onupgradeneeded = () => {
        const db = request.result
        const chats = db.createObjectStore('chatHistory', { keyPath: 'id' })
        chats.createIndex('pdfIds', 'pdfIds', { multiEntry: true })
        const files = db.createObjectStore('files', { keyPath: 'id' })
        files.createIndex('attachmentId', 'attachmentId')
        files.add({ id: 'old', attachmentId: 'old-attachment', fileId: 'original' })
        chats.add({ id: 'legacy', name: 'From v4', messages: [{ type: 'user', content: 'Previous recipe', created_time: 7 }] })
      }
      request.onsuccess = () => { request.result.close(); resolve() }
    })
    await checkHistoryStorage()
    assert.equal((await listHistory())[0].name, 'From v4')
    assert.equal((await readFileReference('old')).fileId, 'original')
    assert.deepEqual(await listProjects(), [])
    assert.equal((await searchHistory('RECIPE', {}, signal))[0].id, 'legacy')
  })

  const alpha = await folder('alpha', [file('notes.txt', 'text/plain', 'ginkgo tree')])
  const beta = await folder('beta')
  const first = await createChat('one', alpha.id, 'Travel notes')
  const match = newNode(first.id, 'bot', '<think>private note</think>京都旅行 in March')
  match.parts.push(file('secret.png', 'image/png', 'private-bytes'))
  await saveBranch('one', match.id, match, true)
  const other = newNode(first.id, 'bot', 'Alternate branch')
  await saveBranch('one', other.id, other, true)
  await createChat('two', beta.id, '京都旅行 outside')
  const current = await createChat('current', alpha.id, '京都旅行 earlier?')

  await t.test('manual search reaches alternative branches without exposing reasoning, file bytes or other projects to tools', async () => {
    const hits = await searchHistory('京都', undefined, signal)
    assert.equal(hits.length, 3)
    const [hit] = await searchHistory('京都', { projectId: alpha.id, excludeId: 'current' }, signal)
    assert.equal(hit.nodeId, match.id)
    const tree = await loadHistory(hit.id)
    assert.equal(tree.leafId, other.id)
    assert.equal(matchingBranch(tree, hit.nodeId).leafId, match.id)
    assert.equal((await loadHistory(hit.id)).leafId, other.id)
    assert.equal((await searchHistory('private', undefined, signal)).length, 0)
    assert.deepEqual((await searchHistory('', {}, signal)).map(h => h.id), ['legacy'])
    await assert.rejects(searchHistory('x', undefined, AbortSignal.abort()), { name: 'AbortError' })

    const [search, read] = historyTools({ projectId: alpha.id, excludeId: 'current' })
    const result = await search.execute('s', { query: '京都' }, signal)
    const { matches } = JSON.parse(result.content[0].text)
    assert.equal(matches.length, 1)
    const { ref } = matches[0]
    const page = JSON.parse((await read.execute('r', { ref }, signal)).content[0].text)
    assert.match(page.text, /京都旅行 in March/)
    assert.doesNotMatch(page.text, /private|Alternate|outside/)
    await assert.rejects(read.execute('r', { ref: 'two' }, signal), /unavailable/)
    await moveChats(['one'], beta.id)
    await assert.rejects(read.execute('r', { ref }, signal), /unavailable/)
    await moveChats(['one'], alpha.id)
    await moveChats(['current'], beta.id)
    await assert.rejects(read.execute('r', { ref }, signal), /project changed/)
    await assert.rejects(search.execute('s', { query: '' }, signal), /project changed/)
    await moveChats(['current'], alpha.id)
  })

  await t.test('a match in each branch opens its own context, and long messages can be read in pages', async () => {
    const root = await createChat('book', beta.id, 'Read me')
    const chapter = newNode(root.id, 'bot', 'match A ' + 'x'.repeat(6200) + 'The end')
    const sibling = newNode(root.id, 'bot', 'match B')
    await saveBranch('book', chapter.id, chapter, true)
    await saveBranch('book', sibling.id, sibling, true)
    const [search, read] = historyTools({ projectId: beta.id, excludeId: 'two' })
    const found = JSON.parse((await search.execute('s', { query: 'match' }, signal)).content[0].text)
    assert.equal(found.matches.length, 2)
    const { ref } = found.matches.find(hit => hit.excerpt.includes('match A'))
    const first = JSON.parse((await read.execute('r', { ref }, signal)).content[0].text)
    assert.equal(first.next, 6000)
    const last = JSON.parse((await read.execute('r', { ref, offset: first.next }, signal)).content[0].text)
    assert.match(last.text, /The end/)
    assert.doesNotMatch(first.text + last.text, /match B/)
    assert.equal(last.next, undefined)
  })

  await t.test('moving, streaming, renaming and removing a project preserve chats and PDF ownership', async () => {
    const files = await folder('files', [file('shared.pdf', 'application/pdf', btoa('pdf'))])
    await writeFileReference('shared', { fileId: 'project-upload', expiresAt: null }, 'shared.pdf')
    assert.equal((await readFileReference('shared')).fileId, 'project-upload')
    await moveChats(['two', 'legacy'], files.id)
    const renamed = await saveProject({ ...files, name: '  Books ' })
    assert.equal(renamed.name, 'Books')
    await assert.rejects(saveProject(files))
    await assert.rejects(deleteProject(files))
    await assert.rejects(chatProject('two', beta), /changed/)
    const copy = await loadHistory('two')
    await importHistory([{ id: 'two', name: 'Restored', tree: copy }], 'replace', new Set(['two']))
    assert.equal((await chatProject('two', renamed)).id, files.id)
    const reply = newNode(copy.leafId, 'bot', 'Late answer')
    await saveBranch('two', reply.id, reply, true, signal, false, beta.id)
    assert.equal((await listHistory()).find(item => item.id === 'two').projectId, files.id)
    await deleteProject(renamed)
    assert.equal(await readFileReference('shared'), undefined)
    assert.equal((await loadHistory('two')).nodes.length, 2)
    assert.equal((await loadHistory('legacy')).nodes.length, 1)
    await assert.rejects(moveChats(['one'], 'missing'))
    await assert.rejects(createChat('invalid', files.id, 'Should not persist'))
    assert.equal((await listHistory()).find(item => item.id === 'invalid'), undefined)
    assert.equal((await listHistory()).find(item => item.id === 'legacy').projectId, undefined)
    await saveBranch('two', reply.id, reply, true, signal, false, files.id)
    assert.equal((await listHistory()).find(item => item.id === 'two').projectId, undefined)
    await moveChats(['two'], beta.id)
  })

  await t.test('only the saved, enabled agent reads project history, without persisting excerpts or shared files', async t => {
    const project = await chatProject('current', alpha)
    const workspace = { chatId: 'current', project }
    const model = { baseUrl: 'https://example.invalid', api: 'openai-completions', apiKey: 'fixture', id: 'test' }
    const mcp = { mcpServers: {} }
    let turn = 0
    const bodies = []
    t.mock.method(globalThis, 'fetch', async (_url, init) => {
      const body = JSON.parse(init.body)
      bodies.push(body)
      const call = (name, args) => ({ tool_calls: [{ index: 0, id: 'c' + turn, function: { name, arguments: JSON.stringify(args) } }] })
      const delta = ++turn === 1 ? call('search_chat_history', { query: '京都' }) : turn === 2
        ? call('read_chat_history', { ref: JSON.parse(body.messages.at(-1).content).matches[0].ref }) : { content: 'Done' }
      const frame = JSON.stringify({ choices: [{ delta, finish_reason: delta.tool_calls ? 'tool_calls' : 'stop' }] })
      return new Response('data: ' + frame + '\n\ndata: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
    })
    const run = (persist, maxTokens) => Array.fromAsync(runAgent([current], model, mcp, signal, maxTokens, persist, undefined, false, workspace))
    const saved = await run(true)
    assert.ok(bodies[0].tools.some(item => item.function.name === 'read_chat_history'))
    assert.match(bodies[0].messages[0].content, /Context for alpha/)
    assert.match(JSON.stringify(bodies[0].messages), /ginkgo tree/)
    assert.doesNotMatch(JSON.stringify(bodies[0]), /March/)
    assert.match(bodies[2].messages.at(-1).content, /March/)
    assert.doesNotMatch(JSON.stringify(bodies.map(body => body.messages)), /private-bytes|京都旅行 outside|private note|Context for beta/)
    assert.doesNotMatch(JSON.stringify([saved, current]), /March|ginkgo tree/)
    await run(false)
    await run(true, 32)
    assert.doesNotMatch(JSON.stringify(bodies.slice(3)), /search_chat_history|read_chat_history|Context for alpha|ginkgo tree/)
    const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
      getItem: () => JSON.stringify({ version: 2, plugins: { history: { enabled: false } } }),
    } })
    try {
      await run(true)
      assert.doesNotMatch(JSON.stringify(bodies.at(-1)), /search_chat_history|read_chat_history/)
      assert.match(JSON.stringify(bodies.at(-1)), /ginkgo tree/)
    } finally {
      if (storage) Object.defineProperty(globalThis, 'localStorage', storage)
      else delete globalThis.localStorage
    }
  })
})
