import assert from 'node:assert/strict'
import { test } from 'node:test'
import { transcriptRows } from '../src/chat/transcriptRows.ts'

const call = (name, id) => ({type:'tool_call', payload:{tool_name:name, tool_call_id:id, arguments:{}}})
const result = (name, id, value, error = false) => ({type:'tool_output', payload:{tool_name:name, tool_call_id:id, content:[{text:value}], is_error:error}})
const text = value => ({type:'text', payload:{text:value}})
const node = (id, type, ...parts) => ({id, type, parts})

test('ordinary calls share one disclosure per user turn while prose and artifacts stay visible', () => {
  const body = text('Here is the route.')
  const art = result('create_artifact','c','art')
  const rows = transcriptRows([
    node('1','user',text('plan')),
    node('2','bot',body,call('route','a'),call('create_artifact','c')),
    node('3','tool',result('route','a','details',true)), node('4','tool',art),
    node('5','bot',call('update_artifact','u')), node('6','tool',result('update_artifact','u','art')),
    node('7','user',text('again')), node('8','bot',call('route','b')),
  ])
  const groups = rows.filter(r => r.kind === 'tools')
  assert.equal(groups.length, 2)
  assert.deepEqual([groups[0].calls,groups[0].results,groups[0].errors], [1,1,1])
  assert.equal(groups[0].entries[0].showActions,false)
  const main = rows.filter(r => r.kind === 'message').flatMap(r => r.message.parts)
  assert.deepEqual(main, [text('plan'),body,art,result('update_artifact','u','art'),text('again')])
  assert.ok(!JSON.stringify(groups).includes('artifact'))
})
