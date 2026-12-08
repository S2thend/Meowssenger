export type UploadProgress = {
  filename: string
  phase: 'uploading' | 'parsing'
  percent?: number
}

export type ReportUploadProgress = (progress: UploadProgress | null) => void

// XHR exposes actual upload progress. Scope its network access to the configured
// origin so a redirect cannot forward the attachment or gateway headers elsewhere.
export function uploadWithProgress(url: string, headers: Record<string, string>, body: FormData | string,
  filename: string, signal: AbortSignal, report: ReportUploadProgress): Promise<Response> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const origin = new URL(url).origin
    const frame = document.createElement('iframe')
    frame.hidden = true
    frame.setAttribute('aria-hidden', 'true')
    frame.srcdoc = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src ${origin}">`
    let xhr: XMLHttpRequest | undefined
    let stream: ReadableStreamDefaultController<Uint8Array> | undefined
    function cleanup() {
      signal.removeEventListener('abort', abort)
      frame.remove()
    }
    function fail(cause: unknown) {
      stream?.error(cause)
      cleanup()
      reject(cause)
    }
    function abort() {
      xhr?.abort()
      fail(signal.reason)
    }
    function uploaded() {
      report(body instanceof FormData ? { filename, phase: 'parsing' } : null)
    }

    frame.onload = () => {
      try {
        const realm = frame.contentWindow as (Window & typeof globalThis) | null
        if (!realm) throw new Error('Could not start the upload.')
        const request = new realm.XMLHttpRequest()
        xhr = request
        request.upload.onprogress = event => {
          const percent = event.lengthComputable && event.total > 0 ? Math.floor(100 * event.loaded / event.total) : undefined
          if (percent === 100) uploaded()
          else report({ filename, phase: 'uploading', percent })
        }
        request.upload.onload = uploaded
        request.open('POST', url)
        request.overrideMimeType('text/plain; charset=utf-8')
        for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value)
        request.onerror = () => fail(new Error('The browser could not reach ' + origin + '. Check the endpoint and its CORS settings.'))

        let offset = 0
        const encoder = new TextEncoder()
        function flush(final: boolean) {
          if (!stream) return
          const unread = request.responseText.slice(offset)
          // SSE consumes complete lines. A partial line may end inside a UTF-8 character.
          const length = final ? unread.length : Math.max(unread.lastIndexOf('\n'), unread.lastIndexOf('\r')) + 1
          if (length) {
            stream.enqueue(encoder.encode(unread.slice(0, length)))
            offset += length
          }
        }

        request.onreadystatechange = () => {
          if (request.readyState !== XMLHttpRequest.HEADERS_RECEIVED || !request.status) return
          const contentType = request.getResponseHeader('Content-Type') ?? ''
          const responseBody = [204, 205, 304].includes(request.status) ? null : new ReadableStream<Uint8Array>({
            start(controller) { stream = controller },
            cancel() { request.abort(); cleanup() },
          })
          resolve(new Response(responseBody, { status: request.status, headers: { 'Content-Type': contentType } }))
        }
        request.onprogress = () => flush(false)
        request.onload = () => {
          flush(true)
          stream?.close()
          cleanup()
        }
        request.send(body)
      } catch (cause) { fail(cause) }
    }
    signal.addEventListener('abort', abort, { once: true })
    report({ filename, phase: 'uploading', percent: 0 })
    document.body.appendChild(frame)
  })
}
