export type PdfProgress = {
  filename: string
  phase: 'uploading' | 'parsing'
  percent?: number
}

export type ReportPdfProgress = (progress: PdfProgress | null) => void

// XHR exposes actual upload progress. Scope its network access to the configured
// origin so a redirect cannot forward the attachment or gateway headers elsewhere.
export function uploadWithProgress(url: string, headers: Record<string, string>, form: FormData,
  filename: string, signal: AbortSignal, report: ReportPdfProgress): Promise<Response> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const origin = new URL(url).origin
    const frame = document.createElement('iframe')
    frame.hidden = true
    frame.setAttribute('aria-hidden', 'true')
    frame.srcdoc = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src ${origin}">`
    let xhr: XMLHttpRequest | undefined
    function cleanup() {
      signal.removeEventListener('abort', abort)
      frame.remove()
    }
    function abort() {
      xhr?.abort()
      cleanup()
      reject(signal.reason)
    }
    function fail(cause: unknown) {
      cleanup()
      reject(cause)
    }
    frame.onload = () => {
      try {
        const realm = frame.contentWindow as (Window & typeof globalThis) | null
        if (!realm) throw new Error('Could not start the file upload.')
        xhr = new realm.XMLHttpRequest()
        xhr.upload.onprogress = event => {
          const percent = event.lengthComputable && event.total > 0 ? Math.floor(100 * event.loaded / event.total) : undefined
          report(percent === 100 ? { filename, phase: 'parsing' } : { filename, phase: 'uploading', percent })
        }
        xhr.upload.onload = () => report({ filename, phase: 'parsing' })
        xhr.open('POST', url)
        for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value)
        xhr.onerror = () => fail(new Error('The browser could not upload to ' + origin + '. Check the endpoint and its CORS settings.'))
        xhr.onload = () => {
          if (!xhr) return
          const response = new Response(xhr.responseText || null, { status: xhr.status })
          cleanup()
          resolve(response)
        }
        xhr.send(form)
      } catch (cause) { fail(cause) }
    }
    signal.addEventListener('abort', abort, { once: true })
    report({ filename, phase: 'uploading', percent: 0 })
    document.body.appendChild(frame)
  })
}
