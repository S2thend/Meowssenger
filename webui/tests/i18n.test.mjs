import assert from 'node:assert/strict'
import { test } from 'node:test'
import { feedback, resolveLocale, translate } from '../src/i18n/messages.ts'
import { zhCN } from '../src/i18n/zh-CN.ts'

test('language selection honors saved preferences and negotiates supported browser languages', () => {
  assert.equal(resolveLocale('en', ['zh-CN']), 'en')
  assert.equal(resolveLocale('zh-CN', ['en']), 'zh-CN')
  assert.equal(resolveLocale('system', ['fr', 'zh-Hans', 'en']), 'zh-CN')
  assert.equal(resolveLocale('system', ['en-GB', 'zh']), 'en')
  assert.equal(resolveLocale('system', []), 'en')
})

test('catalog preserves interpolation parameters, product names and literal user values', () => {
  const tokens = text => (text.match(/\{\w+\}/g) || []).sort()
  for (const [key, value] of Object.entries(zhCN)) {
    assert.deepEqual(tokens(key), tokens(value), key)
    assert.ok(value.trim())
  }
  assert.equal(translate('zh-CN', 'Meowssenger'), '喵呜传书')
  assert.equal(translate('en', 'Meowssenger'), 'Meowssenger')
  assert.equal(translate('zh-CN', 'Delete {name}', { name: 'My {name} $&' }), '删除「My {name} $&」')
  assert.equal(feedback('zh-CN', 'Enter a valid transcription endpoint'), '请输入有效的语音转写接口地址。')
  assert.equal(feedback('zh-CN', 'HTTP 403 · Provider detail'), 'HTTP 403 · Provider detail')
})
