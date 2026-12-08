// The MCP SDK also calls these methods. Install missing APIs before starting the app.
export function installAbortCompatibility() {
  if (typeof AbortSignal.prototype.throwIfAborted !== 'function') {
    Object.defineProperty(AbortSignal.prototype, 'throwIfAborted', {
      configurable: true, writable: true,
      value(this: AbortSignal) {
        if (this.aborted) throw this.reason ?? new DOMException('The operation was aborted.', 'AbortError')
      },
    })
  }
  if (typeof AbortSignal.timeout !== 'function') {
    Object.defineProperty(AbortSignal, 'timeout', {
      configurable: true, writable: true,
      value(ms: number) {
        const controller = new AbortController()
        setTimeout(() => controller.abort(new DOMException('The operation timed out.', 'TimeoutError')), ms)
        return controller.signal
      },
    })
  }
  if (typeof AbortSignal.any !== 'function') {
    Object.defineProperty(AbortSignal, 'any', {
      configurable: true, writable: true,
      value(signals: Iterable<AbortSignal>) {
        const sources = Array.from(new Set(signals))
        const controller = new AbortController()
        const aborted = sources.find(source => source.aborted)
        if (aborted) controller.abort(aborted.reason)
        else {
          const forward = (event: Event) => {
            for (const source of sources) source.removeEventListener('abort', forward)
            controller.abort((event.currentTarget as AbortSignal).reason)
          }
          for (const source of sources) source.addEventListener('abort', forward)
        }
        return controller.signal
      },
    })
  }
}
