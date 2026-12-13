import { pcmWav, deepSeekRecordingSeconds } from './deepseek-asr.ts'

export async function preparePcmInput(ctx: AudioContext, stream: MediaStream, resumed: Promise<boolean>, playback?: AudioNode) {
  if (!ctx.audioWorklet) throw new Error('PCM capture unavailable')
  await ctx.audioWorklet.addModule(new URL('./pcm-capture.worklet.js?no-inline', import.meta.url).href)
  if (ctx.state !== 'running' && !await Promise.race([
    resumed, new Promise<boolean>(resolve => setTimeout(() => resolve(false), 750)),
  ])) throw new Error('PCM capture unavailable')
  const mic = ctx.createMediaStreamSource(stream)
  const node = new AudioWorkletNode(ctx, 'meow-pcm-capture', {
    channelCount: 1, channelCountMode: 'explicit', numberOfInputs: playback ? 2 : 1,
    processorOptions: { call: !!playback },
  })
  return {
    node,
    connect() {
      mic.connect(node)
      playback?.connect(node, 0, 1)
      // The processor writes only to its port. Its audio output is silent.
      node.connect(ctx.destination)
    },
    disconnect() {
      playback?.disconnect()
      node.port.close()
      node.disconnect()
      mic.disconnect()
    },
  }
}

export async function preparePcmCapture(ctx: AudioContext, stream: MediaStream, resumed: Promise<boolean>) {
  const input = await preparePcmInput(ctx, stream, resumed)
  const { node } = input
  return () => {
    const chunks: ArrayBuffer[] = []
    let length = 0
    let finish: () => void
    let timer: ReturnType<typeof setTimeout>
    const result = new Promise<Blob>((resolve, reject) => {
      finish = () => length ? resolve(pcmWav(chunks, length)) : reject(new Error('No audio was captured. Hold the button while speaking.'))
      node.port.onmessage = ({ data }: MessageEvent<ArrayBuffer | null>) => {
        if (data === null) return finish()
        const count = Math.min(data.byteLength / 2, 16000 * deepSeekRecordingSeconds - length)
        if (count > 0) {
          chunks.push(count * 2 === data.byteLength ? data : data.slice(0, count * 2))
          length += count
        }
      }
      node.onprocessorerror = () => reject(new Error('The microphone recording failed.'))
      input.connect()
    }).finally(() => {
      clearTimeout(timer)
      input.disconnect()
    })
    return { result, stop() {
      node.port.postMessage('stop')
      // A suspended audio thread can no longer acknowledge the final partial block.
      timer = setTimeout(finish, 250)
    } }
  }
}
