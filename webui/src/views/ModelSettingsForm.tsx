import { useEffect, useRef, useState, type FormEvent } from 'react'
import { testModel } from '../chat/completions'
import type { ModelSettings, Setting } from '../chat/settings'
import { errorMessage } from '../chat/types'

export default function ModelSettingsForm({ setting }: { setting: Setting<'model'> }) {
  const [value, setValue] = useState<ModelSettings>(setting.record!.value)
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState<'save' | 'test' | null>(null)
  const baseline = useRef(setting.record!.revision)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])

  function update(patch: Partial<ModelSettings>) {
    setMessage('')
    setValue(previous => ({ ...previous, ...patch }))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (request.current) return
    const test = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'test'
    const controller = new AbortController()
    request.current = controller
    setPending(test ? 'test' : 'save')
    setMessage(test ? 'Contacting model…' : 'Saving…')
    try {
      if (test) {
        await testModel(value, controller.signal)
        setMessage('Model accepted the test request.')
      } else {
        const saved = setting.save(value, baseline.current)
        baseline.current = saved.revision
        setValue(saved.value)
        // Local storage writes synchronously. Give the pressed button time to show feedback.
        await new Promise(resolve => window.setTimeout(resolve, 320))
        if (controller.signal.aborted) return
        setMessage(saved.temporary ? 'Saved for this tab only. Browser storage is unavailable.' : 'Model settings saved.')
      }
    } catch (cause) { if (!controller.signal.aborted) setMessage(errorMessage(cause)) }
    finally {
      request.current = null
      if (!controller.signal.aborted) setPending(null)
    }
  }

  return <form onSubmit={submit}>
    <fieldset className="config-fields" disabled={pending !== null}>
      <label>API format
        <select value={value.api} onChange={e => {
          const api = e.target.value as ModelSettings['api']
          update({ api, baseUrl: api === 'anthropic-messages' ? 'https://api.anthropic.com' : 'https://api.openai.com/v1', apiKey: '', id: '' })
        }}>
          <option value="openai-completions">OpenAI-compatible · Chat Completions</option>
          <option value="anthropic-messages">Anthropic · Messages</option>
        </select>
      </label>
      <label>API base URL
        <input type="url" required value={value.baseUrl} onChange={e => update({ baseUrl: e.target.value, ...(value.apiKey && value.apiKey === setting.record?.value.apiKey && value.baseUrl === setting.record.value.baseUrl ? { apiKey: '' } : {}) })}
          placeholder={value.api === 'anthropic-messages' ? 'https://api.anthropic.com' : 'https://api.openai.com/v1'} />
      </label>
      <label>Model ID
        <input required value={value.id} onChange={e => update({ id: e.target.value })} placeholder="Model ID from your provider" />
      </label>
      <label>API key
        <input type="password" autoComplete="new-password" spellCheck={false} value={value.apiKey}
          onFocus={e => e.target.select()} onChange={e => update({ apiKey: e.target.value })} placeholder="Optional for local servers" />
      </label>
      <p>Saved in this browser. Requests go directly to the API base URL.</p>
      <div className="config-actions">
        <button className="primary" type="submit" value="save" aria-busy={pending === 'save'}>
          {pending === 'save' && <span className="save-spinner" aria-hidden="true" />}
          {pending === 'save' ? 'Saving…' : 'Save model'}
        </button>
        <button className="config-button" type="submit" value="test" title="Send a short test prompt to this model">Test model</button>
      </div>
    </fieldset>
    {message && <p className="config-message" role="status">{message}</p>}
  </form>
}
