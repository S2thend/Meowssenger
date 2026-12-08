import { useState, type FormEvent } from 'react'
import { errorMessage } from '../chat/types'

export default function SettingsView() {
  const [port, setPort] = useState('')
  const [status, setStatus] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setStatus('')
    try {
      const response = await fetch('/api/port', { method: 'PUT', body: port })
      if (!response.ok) throw new Error(`Could not update port (HTTP ${response.status})`)
      setStatus('Port updated')
    } catch (cause) {
      setStatus(errorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="settings-page">
      <h1>Settings</h1>
      <form onSubmit={submit} className="settings-card">
        <h2>Connection</h2>
        <label htmlFor="service-port">Service port</label>
        <div className="port-row">
          <input id="service-port" type="number" required min={1} max={65535} value={port}
            onChange={event => setPort(event.target.value)} placeholder="Enter a port" />
          <button disabled={saving} className="primary">{saving ? 'Saving…' : 'Save'}</button>
        </div>
        {status && <p role="status">{status}</p>}
      </form>
    </main>
  )
}
