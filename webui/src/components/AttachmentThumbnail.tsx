import { useI18n } from '../i18n/useI18n'
import { memo, useEffect, useRef, useState } from 'react'
import type { PDFDocumentLoadingTask } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { decodeAttachmentData } from '../chat/attachments'
import type { AttachmentPart } from '../chat/types'
import Icon from './Icon'

function PdfThumbnail({ data }: { data: string }) {
  const { t } = useI18n()
  const container = useRef<HTMLSpanElement>(null)
  const [preview, setPreview] = useState('')
  useEffect(() => {
    let cancelled = false
    let task: PDFDocumentLoadingTask | undefined
    async function render() {
      try {
        const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs')
        if (cancelled) return
        pdf.GlobalWorkerOptions.workerSrc = workerUrl
        const assets = new URL(import.meta.env.BASE_URL + 'pdf-assets/', document.baseURI).href
        task = pdf.getDocument({
          data: decodeAttachmentData(data),
          cMapUrl: assets + 'cmaps/', standardFontDataUrl: assets + 'standard_fonts/', wasmUrl: assets + 'wasm/',
        })
        const doc = await task.promise
        if (cancelled) return
        const page = await doc.getPage(1)
        if (cancelled) return
        const size = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({ scale: 144 / Math.max(size.width, size.height) })
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        await page.render({ canvas, viewport }).promise
        if (!cancelled) setPreview(canvas.toDataURL())
      } catch { /* An unreadable or encrypted PDF keeps its file badge. */ }
      finally {
        const finishedTask = task
        task = undefined
        await finishedTask?.destroy()
      }
    }
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer?.disconnect()
        void render()
      }
    })
    if (observer && container.current) observer.observe(container.current)
    else void render()
    return () => {
      cancelled = true
      observer?.disconnect()
      const pendingTask = task
      task = undefined
      void pendingTask?.destroy()
    }
  }, [data])
  return <span className="attachment-thumbnail pdf-thumbnail" ref={container}>
    {preview ? <img alt={t('PDF first page')} src={preview} /> : 'PDF'}
  </span>
}

export default memo(function AttachmentThumbnail({ file }: { file: AttachmentPart['payload'] }) {
  if (file.omitted) return <Icon name="attach" size={14} />
  if (file.mime === 'application/pdf') return <PdfThumbnail data={file.data} />
  // Older conversations stored SVG source as a plain-text attachment.
  if (file.mime === 'image/svg+xml' || (file.mime === 'text/plain' && /\.svg$/i.test(file.name))) {
    return <img className="attachment-thumbnail" alt="" loading="lazy"
      src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(file.data)} />
  }
  if (['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(file.mime)) {
    return <img className="attachment-thumbnail" alt="" loading="lazy" src={'data:' + file.mime + ';base64,' + file.data} />
  }
  return <Icon name="attach" size={14} />
})
