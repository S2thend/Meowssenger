import workerBody from './artifact-worker.js?raw'

const previewPolicy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; base-uri 'none'; form-action 'none'"

export function previewHtml(content: string) {
  return '<!doctype html><meta http-equiv="Content-Security-Policy" content="' + previewPolicy + '">' + content
}

// The worker inherits the opaque frame's origin and CSP. Only this fixed boot
// script runs in the frame; program source is passed to the worker as data.
const runnerDocument = `<!doctype html>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; worker-src blob:; base-uri 'none'">
<script>
addEventListener('message', event => {
  if (event.source !== parent || !event.ports[0]) return;
  const port = event.ports[0];
  try {
    const url = URL.createObjectURL(new Blob([event.data.worker], {type: 'text/javascript'}));
    const worker = new Worker(url);
    worker.onmessage = message => port.postMessage(message.data);
    worker.onerror = error => port.postMessage({output: '', error: error.message || 'Worker failed to start.'});
    worker.postMessage(event.data.program);
  } catch (error) { port.postMessage({output: '', error: String(error)}); }
}, {once: true});
</script>`

export interface RunResult { output: string; error: string }

export async function runProgram(type: 'javascript' | 'python', content: string, signal: AbortSignal): Promise<RunResult> {
  let worker = workerBody
  if (type === 'python') {
    const [runtime, library] = await Promise.all([
      import('skulpt/dist/skulpt.min.js?raw'), import('skulpt/dist/skulpt-stdlib.js?raw'),
    ])
    worker = [runtime.default, library.default, workerBody].join('\n')
  }
  signal.throwIfAborted()
  const frame = document.createElement('iframe')
  frame.hidden = true
  frame.title = 'Code runner'
  frame.sandbox.add('allow-scripts')
  frame.srcdoc = runnerDocument
  const channel = new MessageChannel()
  try {
    return await new Promise<RunResult>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      channel.port1.onmessage = ({ data }) => {
        if (typeof data?.output !== 'string' || typeof data.error !== 'string') return
        resolve({ output: data.output.slice(0, 32100), error: data.error.slice(0, 8000) })
      }
      frame.onload = () => frame.contentWindow?.postMessage({ worker, program: { type, content } }, '*', [channel.port2])
      document.body.append(frame)
    })
  } finally {
    channel.port1.close()
    channel.port2.close()
    frame.remove()
  }
}
