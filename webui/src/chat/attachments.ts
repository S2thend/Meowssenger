import { messageText, newChatId, type AttachmentPart, type Message } from './types.ts'
import type { ModelSettings } from './settings'

export function isDeepSeekFlash(modelId: string) {
  const name = modelId.toLowerCase().replace(/^deepseek\//, '')
  return ['deepseek-flash', 'deepseek-v4-flash', 'deepseek-v4-flash-vision-exp'].includes(name)
}

const mediaTypes: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', pdf: 'application/pdf',
}

export function decodeAttachmentData(data: string) {
  const binary = atob(data)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => {
      const url = String(reader.result)
      resolve(url.slice(url.indexOf(',') + 1))
    }
    reader.readAsDataURL(file)
  })
}

async function readText(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let encoding = 'utf-8'
  if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'utf-16le'
  if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'utf-16be'
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes)
    for (const character of text) {
      const code = character.charCodeAt(0)
      if (code < 9 || (code > 13 && code < 32)) throw new Error()
    }
    return text
  } catch { /* A binary file may not decode as Unicode text. */ }
  throw new Error('Unsupported file. Choose a text file, PDF, PNG, JPEG, GIF, WebP, or SVG image.')
}

export async function readAttachment(file: File): Promise<AttachmentPart> {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  const mime = file.type && file.type !== 'application/octet-stream' ? file.type : mediaTypes[extension]
  const svg = mime === 'image/svg+xml' || extension === 'svg'
  const binary = !svg && Object.values(mediaTypes).includes(mime)
  if ((binary || svg) && !file.size) throw new Error('This file is empty.')
  const data = binary ? await readBase64(file) : await readText(file)
  return { type: 'attachment', payload: {
    id: newChatId(), name: file.name, mime: svg ? 'image/svg+xml' : binary ? mime : 'text/plain', data,
  } }
}

type UserBlock =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }
  | { type: 'file'; file_id: string }
  | { type: 'document'; source: { type: 'file'; file_id: string } }
  | { type: 'file'; file: { filename: string; file_data: string } }
  | { type: 'image' | 'document'; source: { type: 'base64'; media_type: string; data: string } }

export function userContent(message: Message, api: ModelSettings['api'], pdfRefs?: Map<string, string>): string | UserBlock[] {
  if (!message.parts.some(part => part.type === 'attachment')) return messageText(message)
  const blocks: UserBlock[] = []
  for (const part of message.parts) {
    if (part.type === 'text') blocks.push({ type: 'text', text: part.payload.text })
    if (part.type !== 'attachment') continue
    if (part.payload.omitted) {
      blocks.push({ type: 'text', text: '[Attachment not included: ' + part.payload.name + ']' })
      continue
    }
    const { name, mime, data } = part.payload
    if (mime === 'text/plain' || mime === 'image/svg+xml') {
      blocks.push({ type: 'text', text: 'File: ' + name + '\n' + data })
      continue
    }
    const pdf = mime === 'application/pdf'
    blocks.push({ type: 'text', text: 'File: ' + name })
    const fileId = pdf && pdfRefs?.get(part.payload.id)
    if (fileId) {
      blocks.push(api === 'anthropic-messages' ? { type: 'document', source: { type: 'file', file_id: fileId } }
        : { type: 'file', file_id: fileId })
    } else if (api === 'anthropic-messages') {
      blocks.push({ type: pdf ? 'document' : 'image', source: { type: 'base64', media_type: mime, data } })
    } else {
      const url = 'data:' + mime + ';base64,' + data
      blocks.push(pdf ? { type: 'file', file: { filename: name, file_data: url } }
        : { type: 'image_url', image_url: { url } })
    }
  }
  if (blocks.every(block => block.type === 'text')) return blocks.map(block => block.text).join('\n\n')
  return blocks
}
