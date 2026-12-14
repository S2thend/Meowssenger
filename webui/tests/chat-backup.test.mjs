import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import JSZip from 'jszip'
import { ChatReadError, exportChats, previewBackups, readSelection } from '../src/chat/chatBackup.ts'
import { decodeChat } from '../src/chat/backupFormat.ts'
import { userContent } from '../src/chat/attachments.ts'
import { deepSeekPdfReferences } from '../src/chat/deepseek-files.js'
import { indexNodes, openBranch } from '../src/chat/messageTree.ts'

const text = value => ({ type: 'text', payload: { text: value } })
const file = (id, name, mime, data) => ({ type: 'attachment', payload: { id, name, mime, data } })
const pdf = file('doc', '文档.pdf', 'application/pdf', Buffer.from('%PDF-fixture').toString('base64'))
const image = file('png', '猫.png', 'image/png', Buffer.alloc(50001, 235).toString('base64'))
const note = file('note', '../../notes.txt', 'text/plain', 'private text 秘密')
const svg = file('vector', '画.svg', 'image/svg+xml', '<svg>猫</svg>')
const tool = { tool_call_id: 'call', tool_name: 'clock' }

function tree() {
  return {
    nodes: [
      { id: 'u', parentId: null, type: 'user', parts: [text('问候'), pdf, image, note, svg], created_time: 1 },
      { id: 'a', parentId: 'u', type: 'bot', assistantName: '跳跳', created_time: 2, parts: [text('old reply')] },
      { id: 'b', parentId: 'u', type: 'bot', created_time: 3, parts: [
        { type: 'metadata', source: 'test', payload: { type: 'thinking', thinking: 'reason', signature: 'sig' } },
        { type: 'tool_call', payload: { ...tool, arguments: { zone: 'UTC' } } },
      ] },
      { id: 't', parentId: 'b', type: 'tool', created_time: 4, parts: [
        { type: 'tool_output', payload: { ...tool, is_error: false, content: [{ type: 'text', text: 'today' }] } },
      ] },
      { id: 'c', parentId: 't', type: 'bot', parts: [text('new reply')], created_time: 5 },
      { id: 'e', parentId: null, type: 'user', parts: [pdf], created_time: 6, edited: true },
    ],
    leafId: 'c', preferred: { u: 'b', b: 't', t: 'c' },
  }
}
const source = id => ({ id, name: '对话 ' + id, load: async () => tree() })
const asFile = ({ blob, filename }) => new File([blob], filename)
const wrapped = zip => zip.generateAsync({ type: 'blob' }).then(blob => new File([blob], 'test.zip'))
const sha = value => createHash('sha256').update(value).digest('hex')

test('ZIP restores branches, preferred children, reasoning, tools and raw attachments without original files', async () => {
  const output = await exportChats([source('one'), source('two')], 'backup', true)
  const zip = await JSZip.loadAsync(await output.blob.arrayBuffer(), { checkCRC32: true })
  const manifest = JSON.parse(await zip.file('manifest.json').async('text'))
  assert.equal(manifest.format, 'meowssenger')
  assert.equal(manifest.conversations.length, 2)
  assert.equal(zip.file(/^attachments\//).length, 4)
  assert.equal(await zip.file('attachments/' + sha(note.payload.data) + '.txt').async('text'), note.payload.data)
  assert.equal(await zip.file('attachments/' + sha('%PDF-fixture') + '.pdf').async('text'), '%PDF-fixture')
  const body = await zip.file('conversations/one.json').async('text')
  assert.ok(!body.includes(note.payload.data) && !body.includes(pdf.payload.data))
  assert.equal(sha(body), manifest.conversations[0].sha256)
  const entries = await previewBackups([asFile(output)])
  const restored = await entries[1].read()
  assert.equal(restored.id, 'two')
  assert.equal(restored.name, '对话 two')
  const next = restored.tree
  assert.equal(openBranch(next, indexNodes(next.nodes), 'u').leafId, 'c')
  assert.notEqual(next.nodes[0].parts[1].payload.id, pdf.payload.id)
  assert.equal(next.nodes[0].parts[1].payload.id, next.nodes[5].parts[0].payload.id)
  const expected = structuredClone(tree())
  for (const [i, node] of next.nodes.entries()) {
    for (const [j, part] of node.parts.entries()) {
      if (part.type === 'attachment') expected.nodes[i].parts[j].payload.id = part.payload.id
    }
  }
  assert.deepEqual(next, expected)
})

test('omitting files keeps names, prevents uploads and survives a second export', async () => {
  for (const format of ['backup', 'zip']) {
    const output = await exportChats([source('one')], format, false)
    const input = asFile(output)
    let body = await input.text()
    if (format === 'zip') {
      const zip = await JSZip.loadAsync(await input.arrayBuffer())
      assert.equal(zip.file(/^attachments\//).length, 0)
      body = await zip.file('conversations/one.json').async('text')
    }
    for (const part of [pdf, image, note, svg]) assert.ok(!body.includes(part.payload.data))
    const [entry] = await previewBackups([input])
    assert.equal(entry.omittedCount, 5)
    const { tree: restored } = await entry.read()
    const message = restored.nodes[0]
    assert.equal(message.parts[1].payload.omitted, true)
    assert.equal(message.parts[1].payload.data, undefined)
    assert.match(userContent(message, 'openai-completions'), /Attachment not included: 文档.pdf/)
    assert.equal(await deepSeekPdfReferences([message], { id: 'deepseek-flash', baseUrl: 'https://api.deepseek.com' }), undefined)
    const again = await exportChats([{ ...source('two'), load: async () => restored }], 'zip', true)
    assert.equal((await previewBackups([asFile(again)]))[0].omittedCount, 5)
  }
})

test('a bad attachment or conversation fails on selection, other chats remain recoverable', async () => {
  const simple = tree()
  simple.nodes = simple.nodes.slice(0, 2)
  simple.nodes[0].parts = [text('only text')]
  simple.preferred = {}
  simple.leafId = 'a'
  const output = await exportChats([source('one'), { ...source('two'), load: async () => simple }], 'zip', true)
  const zip = await JSZip.loadAsync(await output.blob.arrayBuffer())
  const path = zip.file(/\.pdf$/)[0].name
  zip.remove(path)
  const [bad, good] = await previewBackups([await wrapped(zip)])
  assert.deepEqual((await good.read()).tree, simple)
  await assert.rejects(readSelection([good, bad]), error =>
    error instanceof ChatReadError && error.chatName === bad.name && /missing or damaged/.test(error.cause.message))
  assert.deepEqual((await readSelection([good])).map(chat => chat.id), ['two'])
  zip.file(path, 'bad content')
  const [corrupt] = await previewBackups([await wrapped(zip)])
  await assert.rejects(corrupt.read(), /missing or damaged/)
  zip.file('conversations/one.json', '{}')
  const [broken] = await previewBackups([await wrapped(zip)])
  await assert.rejects(broken.read(), /Invalid Meowssenger/)
})

test('accepts earlier temporary JSON, supports multi-file selection and rejects duplicate IDs', async () => {
  const legacy = new File([JSON.stringify({ version: 1, id: 'old', tree: tree() })], 'older.json')
  const json = asFile(await exportChats([source('single')], 'backup', true))
  assert.match(json.name, /\.json$/)
  const [old, single] = await previewBackups([legacy, json])
  assert.equal(old.name, '问候')
  assert.equal((await single.read()).tree.nodes[0].parts[1].payload.data, pdf.payload.data)
  await assert.rejects(previewBackups([json, json]), /only one backup/)
})

test('invalid links, cycles, duplicate nodes, malformed parts and broken preferences are rejected', async () => {
  for (const breakTree of [
    data => { data.tree.nodes[0].parentId = 'b' },
    data => { data.tree.nodes[1].id = 'u' },
    data => { data.tree.nodes[1].parts = [{ type: 'tool_call', payload: {} }] },
    data => { data.tree.preferred.b = 'u' },
    data => { data.tree.leafId = 'unknown' },
    data => { data.tree.nodes[0].parts[1].payload = { ...pdf.payload, file: 'file:///somewhere' } },
    data => { data.tree.nodes[0].id = '__proto__' },
    data => { data.version = 2 },
  ]) {
    const data = structuredClone({ version: 1, id: 'chat', tree: tree() })
    breakTree(data)
    await assert.rejects(decodeChat(data), /Invalid/)
  }
})

test('Markdown shows the selected group speaker and pending mentions without exposing local IDs or hidden branches', async () => {
  const conversation = tree()
  Object.assign(conversation.nodes[0], { group: true, recipient: { id: 'private-id', name: '原先的猫' } })
  for (const index of [2, 4]) Object.assign(conversation.nodes[index], {
    group: true, assistantId: 'custom-id', assistantName: '墨墨[猫]',
  })
  conversation.nodes.push({ id: 'p', parentId: 'c', type: 'user', created_time: 7, group: true,
    recipient: { id: 'another-id', name: '花卷' }, parts: [text('next')] })
  conversation.leafId = 'p'
  const item = { ...source('group'), load: async () => conversation }
  const doc = await exportChats([item], 'markdown', false)
  const content = await doc.blob.text()
  assert.ok(content.includes('## User → @墨墨\\[猫\\]'))
  assert.ok(content.includes('## Assistant · 墨墨\\[猫\\]'))
  assert.match(content, /## User → @花卷/)
  assert.doesNotMatch(content, /原先的猫|跳跳|private-id|custom-id|another-id/)
  for (const format of ['backup', 'zip']) {
    const [entry] = await previewBackups([asFile(await exportChats([item], format, false))])
    const { tree: saved } = await entry.read()
    assert.deepEqual(saved.nodes.at(-1).recipient, conversation.nodes.at(-1).recipient)
    assert.equal(saved.nodes[2].group, true)
    assert.equal(saved.nodes[2].assistantId, 'custom-id')
  }
})

test('readable Markdown contains only the active branch and uses relative links inside a ZIP', async () => {
  const plain = await exportChats([source('one')], 'markdown', false)
  assert.match(plain.filename, /\.md$/)
  const body = await plain.blob.text()
  assert.match(body, /new reply/)
  assert.doesNotMatch(body, /old reply|private text|%PDF-fixture/)
  const output = await exportChats([source('one')], 'markdown', true)
  const zip = await JSZip.loadAsync(await output.blob.arrayBuffer())
  const markdown = await zip.file('conversations/one.md').async('text')
  for (const entry of zip.file(/^attachments\//)) assert.ok(markdown.includes('../' + entry.name))
  await assert.rejects(previewBackups([asFile(output)]), /Invalid/)
})

test('rejects unrecognized packages and enforces decompression limits across repeated reads', async () => {
  await assert.rejects(previewBackups([new File(['not a zip'], 'bad.zip')]), /Invalid Meowssenger/)
  const [entry] = await previewBackups([asFile(await exportChats([source('one')], 'zip', true))])
  await assert.rejects(entry.read({ remaining: 1 }), /too large/)
  assert.equal((await readSelection([entry]))[0].id, 'one')
  await assert.rejects(entry.read({ remaining: 10000 }), /too large/)
})
