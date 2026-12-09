class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.block = new Int16Array(1024)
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
    this.port.postMessage(buffer, [buffer])
    this.used = 0
  }

  process(inputs) {
    if (this.stopped) return false
    const channel = inputs[0]?.[0]
    if (channel) {
      for (const sample of channel) {
        let weight = 1
        while (weight > 0) {
          const take = Math.min(weight, this.remaining)
          this.sum += sample * take
          this.remaining -= take
          weight -= take
          if (this.remaining < 1e-8) {
            const value = Math.max(-1, Math.min(1, this.sum / this.interval))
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
