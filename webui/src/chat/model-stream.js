import { AssistantMessageEventStream } from './pi/event-stream.js'
import { uploadWithProgress } from './upload-progress.ts'
import { browserFetch, checkResponse, events } from './events.js'

function openaiMessages(messages) {
  return messages.map(message => {
    if (message.role === 'user') return { role: 'user', content: message.content }
    if (message.role === 'toolResult') return { role: 'tool', tool_call_id: message.toolCallId, content: message.content.map(block => block.text).join('\n') }
    const calls = message.content.filter(block => block.type === 'toolCall').map(call => ({
      type: 'function', id: call.id, function: { name: call.name, arguments: JSON.stringify(call.arguments) },
    }))
    const reasoning = message.content.filter(block => block.type === 'reasoning_content').map(block => block.text).join('')
    return { role: 'assistant', ...(reasoning ? { reasoning_content: reasoning } : {}), content: message.content.filter(block => block.type === 'text').map(block => block.text).join('') || null,
      ...(calls.length ? { tool_calls: calls } : {}) }
  })
}

function anthropicMessages(messages) {
  const output = []
  for (const message of messages) {
    if (message.role === 'toolResult') {
      const block = { type: 'tool_result', tool_use_id: message.toolCallId, content: message.content, is_error: message.isError }
      if (output.at(-1)?.role === 'user' && Array.isArray(output.at(-1).content)) output.at(-1).content.push(block)
      else output.push({ role: 'user', content: [block] })
    } else if (message.role === 'user') output.push({ role: 'user', content: message.content })
    else output.push({ role: 'assistant', content: message.content.map(block => block.type === 'toolCall'
      ? { type: 'tool_use', id: block.id, name: block.name, input: block.arguments } : block) })
  }
  return output
}

function providerRequest(model, context, maxTokens) {
  const anthropic = model.api === 'anthropic-messages'
  const headers = { 'Content-Type': 'application/json', Accept: 'text/event-stream' }
  const tools = context.tools.map(tool => anthropic
    ? { name: tool.name, description: tool.description, input_schema: tool.parameters }
    : { type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.parameters } })
  const body = { model: model.id, stream: true, messages: anthropic ? anthropicMessages(context.messages) : openaiMessages(context.messages) }
  if (context.systemPrompt) {
    if (anthropic) body.system = context.systemPrompt
    else body.messages.unshift({ role: 'system', content: context.systemPrompt })
  }
  if (tools.length) body.tools = tools
  if (anthropic) {
    headers['anthropic-version'] = '2023-06-01'
    headers['anthropic-dangerous-direct-browser-access'] = 'true'
    if (body.messages.some(message => Array.isArray(message.content) && message.content.some(block => block.source?.type === 'file'))) {
      headers['anthropic-beta'] = 'files-api-2025-04-14'
    }
    if (model.apiKey) headers['x-api-key'] = model.apiKey
    body.max_tokens = maxTokens || 4096
  } else {
    if (model.apiKey) headers.Authorization = 'Bearer ' + model.apiKey
    if (maxTokens && new URL(model.baseUrl).hostname === 'api.openai.com') body.max_completion_tokens = maxTokens
    else if (maxTokens) body.max_tokens = maxTokens
  }
  return { url: model.baseUrl + (anthropic ? '/v1/messages' : '/chat/completions'), headers, body }
}

export function modelStream(model, context, options) {
  const stream = new AssistantMessageEventStream()
  const message = { role: 'assistant', content: [], stopReason: 'stop', timestamp: Date.now() }
  async function read() {
    try {
      options.signal.throwIfAborted()
      if (options.roundLimitReached) throw new Error('The model exceeded ' + options.roundLimitReached + ' tool rounds for this reply.')
      const req = providerRequest(model, context, options.maxTokens)
      if (options.voiceCall && model.provider === 'deepseek-official') req.body.thinking = { type: 'disabled' }
      const body = JSON.stringify(req.body)
      const response = options.imageLabel && options.reportUploadProgress
        ? await uploadWithProgress(req.url, req.headers, body, options.imageLabel, options.signal, options.reportUploadProgress)
        : await browserFetch(req.url, { method: 'POST', headers: req.headers, body, signal: options.signal })
      await checkResponse(response)
      if (!response.headers.get('Content-Type')?.includes('text/event-stream')) throw new Error('The model endpoint did not return a streaming API response. Check the API base URL.')
      stream.push({ type: 'start', partial: message })
      const calls = new Map()
      let finished = false
      let reason
      const blocks = new Map()
      function appendText(delta, block) {
        if (!delta) return
        if (!block || block.type !== 'text') {
          block = { type: 'text', text: '' }
          message.content.push(block)
        }
        block.text += delta
        stream.push({ type: 'text_delta', delta, partial: message })
      }
      function startCall(index, id, name, input = {}) {
        const block = { type: 'toolCall', id, name, arguments: input }
        const call = { block, raw: '' }
        message.content.push(block)
        calls.set(index, call)
        return call
      }
      for await (const data of events(response)) {
        if (data === '[DONE]') { finished = true; break }
        const chunk = JSON.parse(data)
        if (chunk.error) throw new Error(chunk.error.message || 'Model request failed')
        if (model.api === 'anthropic-messages') {
          if (chunk.type === 'content_block_start') {
            const block = chunk.content_block
            if (block.type === 'tool_use') startCall(chunk.index, block.id, block.name, block.input)
            if (block.type === 'thinking' || block.type === 'redacted_thinking' || block.type === 'text') {
              const stored = { ...block }
              blocks.set(chunk.index, stored)
              message.content.push(stored)
              if (block.type === 'text' && block.text) {
                stream.push({ type: 'text_delta', delta: block.text, partial: message })
              }
            }
          }
          if (chunk.type === 'content_block_delta') {
            const delta = chunk.delta
            const block = blocks.get(chunk.index)
            if (delta.type === 'text_delta') appendText(delta.text, block ?? message.content.at(-1))
            if (delta.type === 'input_json_delta') calls.get(chunk.index).raw += delta.partial_json
            if (block?.type === 'thinking') {
              if (delta.type === 'thinking_delta') block.thinking += delta.thinking
              if (delta.type === 'signature_delta') block.signature = (block.signature || '') + delta.signature
            }
          }
          if (chunk.type === 'message_delta') reason = chunk.delta.stop_reason
          if (chunk.type === 'message_stop') { finished = true; break }
        } else {
          const choice = chunk.choices?.[0]
          if (!choice) continue
          const reasoning = choice.delta?.reasoning_content
          if (reasoning) {
            let block = message.content.at(-1)
            if (block?.type !== 'reasoning_content') {
              block = { type: 'reasoning_content', text: '' }
              message.content.push(block)
            }
            block.text += reasoning
          }
          appendText(choice.delta?.content, message.content.at(-1))
          for (const part of choice.delta?.tool_calls || []) {
            const call = calls.get(part.index) || startCall(part.index, '', '')
            call.block.id += part.id || ''
            call.block.name += part.function?.name || ''
            call.raw += part.function?.arguments || ''
          }
          if (choice.finish_reason) reason = choice.finish_reason
        }
      }
      if (!finished && !reason) throw new Error('The model stream ended unexpectedly.')
      if (calls.size && !['tool_calls', 'tool_use', 'stop', 'end_turn'].includes(reason)) throw new Error('The model returned an incomplete tool call.')
      for (const call of calls.values()) {
        if (!call.block.id || !call.block.name) throw new Error('The model returned an invalid tool call.')
        if (call.raw) call.block.arguments = JSON.parse(call.raw)
      }
      message.stopReason = calls.size ? 'toolUse' : ['length','max_tokens'].includes(reason) ? 'length' : 'stop'
      message.naturalEnd = !calls.size && (['stop', 'end_turn', 'stop_sequence'].includes(reason) || (!reason && finished))
      stream.push({ type: 'done', message })
    } catch (cause) {
      message.stopReason = options.signal.aborted ? 'aborted' : 'error'
      message.errorMessage = cause.message || String(cause)
      stream.push({ type: 'error', error: message })
    } finally { stream.end() }
  }
  void read()
  return stream
}
