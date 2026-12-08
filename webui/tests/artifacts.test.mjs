import assert from 'node:assert/strict'
import test from 'node:test'
import { artifactTools, readArtifacts } from '../src/chat/artifacts.ts'

test('an artifact revision only becomes visible and editable after its successful result on this branch', async () => {
  const controller = new AbortController()
  const [create, update] = artifactTools([])
  const args = { title: 'Counter', type: 'html', content: '<button>0</button>' }
  const { content } = await create.execute('call-1', args, controller.signal)
  const id = content[0].text
  function messages(tool, callId, args, isError = false) {
    const reference = { tool_call_id: callId, tool_name: tool.name }
    return [
      { type: 'bot', parts: [{ type: 'tool_call', payload: { ...reference, arguments: args } }] },
      { type: 'tool', parts: [{ type: 'tool_output', payload: { ...reference, is_error: isError, content } }] },
    ]
  }
  const original = messages(create, 'call-1', args)
  const edit = { ...args, id, content: '<button>1</button>' }
  const revision = messages(update, 'call-2', edit)
  assert.equal(readArtifacts(original.slice(0, 1)).size, 0)
  assert.equal(readArtifacts([...original, revision[0]]).get(id).content, args.content)
  assert.equal(readArtifacts([...original, ...messages(update, 'call-2', edit, true)]).get(id).content, args.content)
  assert.equal(readArtifacts([...original, ...revision]).get(id).content, edit.content)
  assert.equal(readArtifacts(revision).size, 0)
  const freshBranch = artifactTools(original.slice(0, 1))
  await assert.rejects(freshBranch[1].execute('call-3', edit, controller.signal), /Unknown artifact/)
  assert.equal((await artifactTools(original)[1].execute('call-4', edit, controller.signal)).content[0].text, id)
})
