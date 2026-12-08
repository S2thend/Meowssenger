// Loaded as the body of a dedicated worker inside the opaque preview frame.
/* global Sk */
self.onmessage = async ({ data }) => {
  let output = ''
  const limit = 32000
  let truncated = false
  function write(value) {
    const text = String(value)
    const available = limit - output.length
    output += text.slice(0, available)
    if (text.length > available) truncated = true
  }
  function log(...values) {
    write(values.map(value => {
      if (typeof value !== 'object') return String(value)
      try { return JSON.stringify(value) } catch { return String(value) }
    }).join(' ') + '\n')
  }
  let error = ''
  try {
    if (data.type === 'python') {
      Sk.configure({
        __future__: Sk.python3,
        output: write,
        read: name => {
          const file = Sk.builtinFiles.files[name]
          if (typeof file !== 'string') throw new Error('Module unavailable: ' + name)
          return file
        },
        inputfun: () => { throw new Error('Interactive stdin is unavailable.') },
      })
      await Sk.misceval.asyncToPromise(() => Sk.importMainWithBody('<stdin>', false, data.content, true))
    } else {
      for (const level of ['log', 'info', 'warn', 'error', 'debug']) console[level] = log
      const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
      await new AsyncFunction(data.content)()
    }
  } catch (cause) {
    error = String(cause)
  }
  self.postMessage({ output: output + (truncated ? '\n[Output truncated]' : ''), error })
}
