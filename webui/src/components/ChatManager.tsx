import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n/useI18n'
import { ChatReadError, download, exportChats, previewBackups, readSelection, type ExportFormat, type ImportEntry } from '../chat/chatBackup'
import { loadHistory, type ConflictMode } from '../chat/storage'
import type { useChat } from '../chat/useChat'
import { errorMessage } from '../chat/types'
import Icon from './Icon'

interface Props {
  chat: ReturnType<typeof useChat>
  onClose: () => void
}

export default function ChatManager({ chat, onClose }: Props) {
  const { t, locale, feedback } = useI18n()
  const dialog = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const [incoming, setIncoming] = useState<ImportEntry[] | null>(null)
  const [selected, setSelected] = useState(() => new Set(chat.history.filter(item => item.id === chat.id).map(item => item.id)))
  const [destination, setDestination] = useState('')
  const [format, setFormat] = useState<ExportFormat>('backup')
  const [includeFiles, setIncludeFiles] = useState(true)
  const [mode, setMode] = useState<ConflictMode>('skip')
  const [confirm, setConfirm] = useState<'delete' | 'replace' | null>(null)
  const [working, setWorking] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const items = incoming ?? chat.history
  const existing = new Set(chat.history.map(item => item.id))
  const chosen = items.filter(item => selected.has(item.id))
  const conflicts = incoming ? chosen.filter(item => existing.has(item.id)).length : 0
  const locked = !chat.temporary && (chat.busy || chat.loading)
  const disabled = working || locked

  useEffect(() => { dialog.current?.showModal() }, [])

  function reset(message = '') {
    setIncoming(null)
    setSelected(new Set())
    setConfirm(null)
    setStatus(message)
    setError('')
    setMode('skip')
  }

  async function run(work: () => Promise<void>) {
    setWorking(true)
    setStatus('')
    setError('')
    try { await work() }
    catch (cause) {
      setConfirm(null)
      const error = cause instanceof ChatReadError ? cause.cause : cause
      const detail = error instanceof SyntaxError ? t('Invalid Meowssenger backup.') : feedback(errorMessage(error))
      setError(cause instanceof ChatReadError
        ? t('Could not import “{name}”. {detail}', { name: cause.chatName, detail }) : detail)
    } finally { setWorking(false) }
  }

  async function preview(files: File[]) {
    const entries = await previewBackups(files)
    setIncoming(entries)
    setSelected(new Set(entries.map(entry => entry.id)))
    setMode('skip')
  }

  async function save() {
    if (chat.temporary) {
      await chat.exportTemporary(format, includeFiles)
      dialog.current?.close()
      return
    }
    const sources = chosen.map(({ id, name }) => ({ id, name, load: () => loadHistory(id) }))
    download(await exportChats(sources, format, includeFiles))
    setStatus(t('Download started for {count} chats.', { count: chosen.length }))
  }

  async function restore() {
    const entries = (incoming ?? []).filter(entry => selected.has(entry.id) && (mode !== 'skip' || !existing.has(entry.id)))
    const records = await readSelection(entries)
    const count = await chat.restore(records, mode, existing)
    reset(t('Imported {count} · Skipped {skipped}', { count, skipped: chosen.length - count }))
  }

  async function remove() {
    await chat.removeMany(chosen.map(item => item.id))
    reset(t('Deleted {count} chats.', { count: chosen.length }))
  }

  const single = chat.temporary || chosen.length === 1
  return <dialog ref={dialog} className="leave-dialog chat-manager" aria-labelledby="manager-title"
    onClose={onClose} onCancel={event => {
      if (working || confirm) event.preventDefault()
      if (!working) setConfirm(null)
    }}>
    <header>
      <h2 id="manager-title">{chat.temporary ? t('Export chat') : incoming ? t('Import chats') : t('Manage chats')}</h2>
      <button className="icon-button" aria-label={t('Close')} disabled={working} onClick={() => dialog.current?.close()}>
        <Icon name="close" />
      </button>
    </header>
    <fieldset disabled={working}>
      {confirm ? <>
        <p>{confirm === 'delete'
          ? t('Permanently delete {count} chats and all their branches?', { count: chosen.length })
          : t('Replace {count} existing chats and all their branches? This cannot be undone.', { count: conflicts })}</p>
        <p>{t('Deleting a chat also removes its works and bookmarks.')}</p>
        <ul className="removal-list">{chosen.filter(item => confirm === 'delete' || existing.has(item.id))
          .map(item => <li key={item.id}>{item.name}</li>)}</ul>
        <footer>
          <button className="config-button" onClick={() => setConfirm(null)}>{t('Cancel')}</button>
          <button className="primary delete-confirm" disabled={disabled} onClick={() => void run(confirm === 'delete' ? remove : restore)}>
            {confirm === 'delete' ? t('Delete selected') : t('Replace chats')}
          </button>
        </footer>
      </> : <>
        {!chat.temporary && <>
          <div className="manager-toolbar">
            <label><input type="checkbox" disabled={!items.length} checked={items.length > 0 && chosen.length === items.length}
              ref={node => { if (node) node.indeterminate = chosen.length > 0 && chosen.length < items.length }}
              onChange={event => setSelected(new Set(event.target.checked ? items.map(item => item.id) : []))} />
              {t('Select all')}</label>
            <span>{t('{count} selected', { count: chosen.length })}</span>
            {!incoming && <>
              <input hidden multiple type="file" accept=".zip,.json,application/zip,application/json" ref={picker}
                onChange={event => {
                  const files = Array.from(event.target.files ?? [])
                  event.target.value = ''
                  if (files.length) void run(() => preview(files))
                }} />
              <button className="config-button" onClick={() => picker.current?.click()}>{t('Import files')}</button>
            </>}
          </div>
          <div className="manager-list">
            {!items.length && <p>{t('No conversations yet')}</p>}
            {items.map(item => <label key={item.id}>
              <input type="checkbox" checked={selected.has(item.id)} onChange={() => {
                const next = new Set(selected)
                if (next.has(item.id)) next.delete(item.id)
                else next.add(item.id)
                setSelected(next)
                setStatus('')
              }} />
              <span title={item.name}>{item.name}</span>
              {'date' in item ? <small>{chat.projects.find(p => p.id === item.projectId)?.name} {new Date(item.date).toLocaleDateString(locale)}</small> : <small>
                {t('{count} messages', { count: item.messageCount })}
                {item.omittedCount > 0 && <em>{t('Attachment not included')}</em>}
                {existing.has(item.id) && <em>{t('Already saved')}</em>}
              </small>}
            </label>)}
          </div>
        </>}
        {incoming ? <>
          {conflicts > 0 && <label className="manager-option">
            {t('{count} already saved', { count: conflicts })}
            <select value={mode} onChange={event => setMode(event.target.value as ConflictMode)}>
              <option value="skip">{t('Skip existing')}</option>
              <option value="copy">{t('Import as copies')}</option>
              <option value="replace">{t('Replace existing')}</option>
            </select>
          </label>}
          <footer>
            <button className="config-button" onClick={() => reset()}>{t('Cancel')}</button>
            <button className="primary" disabled={disabled || !chosen.length} onClick={() => {
              if (mode === 'replace' && conflicts) setConfirm('replace')
              else void run(restore)
            }}>{t('Import selected')}</button>
          </footer>
        </> : <>
          {!chat.temporary && !!chat.projects.length && <div className="manager-options move-selected">
            <label className="manager-option">{t('Destination')}
              <select value={destination} onChange={event => setDestination(event.target.value)}>
                <option value="">{t('No project')}</option>
                {chat.projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
            </label>
            <button className="config-button" disabled={disabled || !chosen.length} onClick={() => void run(async () => {
              await chat.move(chosen.map(item => item.id), destination || undefined)
              reset(t('Moved {count} chats.', { count: chosen.length }))
            })}>{t('Move selected')}</button>
          </div>}
          <div className="manager-options">
            <label className="manager-option">{t('Format')}
              <select value={single ? format : format === 'markdown' ? format : 'zip'}
                onChange={event => setFormat(event.target.value as ExportFormat)}>
                {single && <option value="backup">{t('JSON · Single chat')}</option>}
                <option value="zip">{t('ZIP · Backup')}</option>
                <option value="markdown">{t('Markdown · Reading')}</option>
              </select>
            </label>
            <label><input type="checkbox" checked={includeFiles} onChange={event => setIncludeFiles(event.target.checked)} />
              {t('Include attachments')}</label>
          </div>
          {!chat.temporary && chosen.some(item => 'projectId' in item && item.projectId) &&
            <p>{t('Chat exports exclude project folders, shared files and project instructions.')}</p>}
          {!includeFiles && <p>{t('File names remain. Attachment contents cannot be restored.')}</p>}
          {format === 'markdown' && <p>{t('Only the selected branch of each chat is included. Markdown cannot be imported.')}</p>}
          <footer>
            {!chat.temporary && <button className="manager-delete" disabled={disabled || !chosen.length}
              onClick={() => setConfirm('delete')}><Icon name="trash" size={15} />{t('Delete selected')}</button>}
            <button className="primary" disabled={disabled || (!chat.temporary && !chosen.length)} onClick={() => void run(save)}>
              {chat.temporary ? t('Export chat') : t('Export selected')}
            </button>
          </footer>
        </>}
      </>}
    </fieldset>
    {locked && <p>{t('Wait for the current chat to finish loading or replying.')}</p>}
    {error && <p role="alert">{error}</p>}
    <div role="status">{working ? t('Working…') : status}</div>
  </dialog>
}
