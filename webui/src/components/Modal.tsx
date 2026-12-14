import { useEffect, useRef, type ReactNode } from 'react'
import { useI18n } from '../i18n/useI18n'
import Icon from './Icon'

export default function Modal({ title, onClose, children, className = '' }: {
  title: string; onClose: () => void; children: ReactNode; className?: string
}) {
  const { t } = useI18n()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog className={'sheet ' + className} ref={dialog} aria-label={title}
    onClose={event => { if (event.target === event.currentTarget) onClose() }}>
    <header className="sheet-heading"><h2 tabIndex={-1}>{title}</h2>
      <button type="button" className="icon-button" aria-label={t('Close')} onClick={() => dialog.current?.close()}><Icon name="close" /></button>
    </header>
    {children}
  </dialog>
}
