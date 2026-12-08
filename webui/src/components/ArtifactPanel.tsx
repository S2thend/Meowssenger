import { useEffect, useRef, useState } from 'react'
import type { Artifact } from '../chat/artifacts'
import { previewHtml, runProgram, type RunResult } from '../chat/artifact-runtime'

export default function ArtifactPanel({ artifact, onClose }: { artifact: Artifact; onClose: () => void }) {
  const [source, setSource] = useState(false)
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<RunResult | null>(null)
  const [running, setRunning] = useState(false)
  const active = useRef<AbortController | null>(null)
  const html = artifact.type === 'html'
  useEffect(() => () => { active.current?.abort(); active.current = null }, [])

  async function run() {
    if (artifact.type === 'html' || active.current) return
    const controller = new AbortController()
    active.current = controller
    setRunning(true)
    setResult(null)
    const timer = setTimeout(() => controller.abort(new Error('Execution timed out.')), 15000)
    try {
      const output = await runProgram(artifact.type, artifact.content, controller.signal)
      if (active.current === controller) setResult(output)
    } catch (error) {
      if (active.current === controller) setResult({ output: '', error: error instanceof Error ? error.message : String(error) })
    } finally {
      clearTimeout(timer)
      if (active.current === controller) {
        active.current = null
        setRunning(false)
      }
    }
  }

  return <aside className="artifact-panel" aria-label="Artifact">
    <header><h2>{artifact.title}</h2><button className="config-button" onClick={onClose}>Close</button></header>
    <div className="artifact-controls">
      {html ? <>
        <button className="config-button" aria-pressed={!source} onClick={() => setSource(false)}>Preview</button>
        <button className="config-button" aria-pressed={source} onClick={() => setSource(true)}>Source</button>
        {!source && <button className="config-button" onClick={() => setRevision(n => n + 1)}>Restart preview</button>}
      </> : <>
        <span>{artifact.type === 'python' ? 'Python' : 'JavaScript'}</span>
        <button className="config-button" onClick={running ? () => active.current?.abort(new Error('Execution stopped.')) : run}>
          {running ? 'Stop' : 'Run code'}
        </button>
      </>}
    </div>
    {html && <iframe key={revision} hidden={source} title={artifact.title} sandbox="allow-scripts"
      referrerPolicy="no-referrer" srcDoc={previewHtml(artifact.content)} />}
    {(!html || source) && <pre className="artifact-source"><code>{artifact.content}</code></pre>}
    {!html && <section aria-live="polite" className="artifact-output"><h3>Output</h3>
      {running ? 'Running…' : result && <>
        <pre>{result.output || (!result.error && 'Finished without output.')}</pre>
        {result.error && <pre className="chat-alert">{result.error}</pre>}
      </>}
    </section>}
  </aside>
}
