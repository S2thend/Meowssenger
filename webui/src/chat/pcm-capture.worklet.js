class PcmCapture extends AudioWorkletProcessor {
  constructor(options) {
    super()
    const call = options?.processorOptions?.call
    this.block = new Int16Array(call ? 320 : 1024)
    this.reference = call ? new Int16Array(320) : null
    this.playback = 0
    this.used = 0
    // Integrate input samples across each 16 kHz interval. Carry fractional
    // intervals across render quanta, including at 44.1 kHz.
    this.interval = sampleRate / 16000
    this.remaining = this.interval
    this.sum = 0
    this.stopped = false
    this.port.onmessage = () => {
      this.stopped = true
      this.flush()
      this.port.postMessage(null)
    }
  }

  flush() {
    if (!this.used) return
    const buffer = this.block.buffer.slice(0, this.used * 2)
    if (this.reference) {
      const reference = this.reference.buffer.slice(0, this.used * 2)
      this.port.postMessage({ buffer, reference }, [buffer, reference])
    } else this.port.postMessage(buffer, [buffer])
    this.used = 0
  }

  process(inputs, outputs) {
    if (this.stopped) return false
    const channel = inputs[0]?.[0]
    const output = inputs[1]?.[0]
    // Some engines omit the input channels during digital silence. Count
    // those quanta too, or a call can wait forever for the pause after speech.
    const samples = (channel ?? output)?.length ?? (this.reference && outputs?.[0]?.[0]?.length)
    if (samples) {
      for (let i = 0; i < samples; i++) {
        let weight = 1
        while (weight > 0) {
          const take = Math.min(weight, this.remaining)
          this.sum += (channel?.[i] ?? 0) * take
          this.playback += (output?.[i] ?? 0) * take
          this.remaining -= take
          weight -= take
          if (this.remaining < 1e-8) {
            const value = Math.max(-1, Math.min(1, this.sum / this.interval))
            if (this.reference) {
              this.reference[this.used] = Math.round(Math.max(-1, Math.min(1, this.playback / this.interval)) * 32767)
              this.playback = 0
            }
            this.block[this.used++] = Math.round(value * (value < 0 ? 32768 : 32767))
            if (this.used === this.block.length) this.flush()
            this.remaining = this.interval
            this.sum = 0
          }
        }
      }
    }
    return true
  }
}

registerProcessor('meow-pcm-capture', PcmCapture)
