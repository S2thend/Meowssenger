import { useEffect, useRef, useState } from 'react'
import { readAttachment } from '../chat/attachments'
import { searchHistory, type SearchHit } from '../chat/history-search'
import { errorMessage, newChatId, type HistoryItem, type Project } from '../chat/types'
import type { useChat } from '../chat/useChat'
import { useI18n } from '../i18n/useI18n'
import Icon from './Icon'

type Chat = ReturnType<typeof useChat>
type Props = { chat: Chat; onClose: () => void }

function useDialog() {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return dialog
}

export function ProjectEditor({ chat, project, onClose, onCreate }: Props & { project?: Project; onCreate: (id: string) => void }) {
  const { t, feedback } = useI18n()
  const dialog = useDialog()
  const picker = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState<Project>(() => project ?? { id: newChatId(), name: '', instructions: '', files: [], revision: 0 })
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(task: () => Promise<void>) {
    setBusy(true)
    setError('')
    try { await task() } catch (cause) { setError(feedback(errorMessage(cause))) }
    finally { setBusy(false) }
  }

  return <dialog className="leave-dialog project-dialog" ref={dialog} onClose={onClose} aria-labelledby="project-dialog-title"
    onCancel={event => { if (busy) event.preventDefault() }}>
    <form onSubmit={event => {
      event.preventDefault()
      if (busy) return
      void run(async () => {
        if (confirm && project) await chat.removeProject(project)
        else {
          const saved = await chat.updateProject(value)
          if (!project) onCreate(saved.id)
        }
        onClose()
      })
    }}>
      <h2 id="project-dialog-title">{confirm ? t('Delete project?') : project ? t('Project settings') : t('New project')}</h2>
      <fieldset disabled={busy} className="config-fields">
        {confirm ? <p>{t('Delete “{name}” and its instructions and shared files? Its chats and branches will move to Recent chats.', { name: project!.name })}</p> : <>
          <label>{t('Project name')}
            <input autoFocus required maxLength={100} value={value.name} onChange={e => setValue({ ...value, name: e.target.value })} />
          </label>
          <label>{t('Project instructions')}
            <textarea rows={4} placeholder={t('How should the assistant respond in this project?')}
              value={value.instructions} onChange={e => setValue({ ...value, instructions: e.target.value })} />
          </label>
          <div>
            <input ref={picker} hidden type="file" multiple onChange={event => {
              const files = Array.from(event.target.files ?? [])
              event.target.value = ''
              void run(async () => {
                const added = await Promise.all(files.map(readAttachment))
                setValue(previous => ({ ...previous, files: [...previous.files, ...added] }))
              })
            }} />
            <button type="button" className="config-button" onClick={() => picker.current?.click()}><Icon name="attach" size={15} />{t('Add project files')}</button>
            <ul className="project-files">{value.files.map(({ payload }) => <li key={payload.id}>
              <span>{payload.name}</span>
              <button type="button" className="icon-button" aria-label={t('Remove {name}', { name: payload.name })}
                onClick={() => setValue({ ...value, files: value.files.filter(file => file.payload.id !== payload.id) })}><Icon name="close" size={15} /></button>
            </li>)}</ul>
            <p>{t('These instructions and files are sent to your model with every chat request in this project. Large files can increase costs.')}</p>
          </div>
        </>}
        {error && <span role="alert" className="chat-alert">{error}</span>}
        <div className="leave-actions">
          {project && !confirm && <button type="button" className="project-remove" onClick={() => setConfirm(true)}>{t('Delete project')}</button>}
          <button type="button" onClick={() => confirm ? setConfirm(false) : onClose()}>{t('Cancel')}</button>
          <button type="submit" disabled={!confirm && !value.name.trim()} className={confirm ? 'delete-confirm' : 'primary'}>
            {confirm ? t('Delete project') : project ? t('Save') : t('Create project')}
          </button>
        </div>
      </fieldset>
    </form>
  </dialog>
}

export function MoveChat({ chat, item, onClose }: Props & { item: HistoryItem }) {
  const { t, feedback } = useI18n()
  const dialog = useDialog()
  const [target, setTarget] = useState(item.projectId ?? '')
  const [error, setError] = useState('')
  return <dialog className="leave-dialog project-dialog" ref={dialog} onClose={onClose} aria-labelledby="move-chat-title">
    <h2 id="move-chat-title">{t('Move chat')}</h2>
    <p className="delete-chat-name">{item.name}</p>
    <div className="config-fields">
      <label>{t('Destination')}
        <select value={target} onChange={e => setTarget(e.target.value)}>
          <option value="">{t('No project')}</option>
          {chat.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      {error && <span role="alert" className="chat-alert">{error}</span>}
      <div className="leave-actions">
        <button onClick={onClose}>{t('Cancel')}</button>
        <button className="primary" disabled={target === (item.projectId ?? '')} onClick={() => {
          void chat.move([item.id], target || undefined).then(onClose, cause => setError(feedback(errorMessage(cause))))
        }}>{t('Move chat')}</button>
      </div>
    </div>
  </dialog>
}

export function HistorySearch({ chat, within, onClose, onSelect }: Props & { within?: string; onSelect: (hit: SearchHit) => void }) {
  const { t, locale, feedback } = useI18n()
  const dialog = useDialog()
  const [scope, setScope] = useState(within ?? '*')
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<SearchHit[]>()
  const [limit, setLimit] = useState(30)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    setHits(undefined)
    setError('')
    setLimit(30)
    const timer = setTimeout(() => {
      void searchHistory(query, scope === '*' ? undefined : { projectId: scope || undefined }, controller.signal)
        .then(results => { if (!controller.signal.aborted) setHits(results) })
        .catch(cause => { if (!controller.signal.aborted) setError(errorMessage(cause)) })
    }, query ? 180 : 0)
    return () => { clearTimeout(timer); controller.abort() }
  }, [query, scope])
  return <dialog ref={dialog} className="leave-dialog project-dialog search-dialog" onClose={onClose} aria-labelledby="search-title">
    <header>
      <h2 id="search-title">{t('Search chats')}</h2>
      <button className="icon-button" aria-label={t('Close')} onClick={onClose}><Icon name="close" /></button>
    </header>
    <div className="config-fields">
      <input autoFocus type="search" aria-label={t('Search titles and messages')} placeholder={t('Search titles and messages')}
        value={query} onChange={e => setQuery(e.target.value)} />
      <select value={scope} aria-label={t('Search scope')} onChange={e => setScope(e.target.value)}>
        <option value="*">{t('All chats')}</option>
        <option value="">{t('No project')}</option>
        {chat.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </div>
    <div className="search-list">
      {error ? <p role="alert">{feedback(error)}</p> : !hits ? <p role="status">{t('Searching…')}</p>
        : !hits.length ? <p role="status">{t('No matching chats')}</p>
        : hits.slice(0, limit).map(hit => <button key={hit.id + '/' + hit.nodeId} className="project-chat" onClick={() => onSelect(hit)}>
          <strong>{hit.name}</strong>
          <small>{chat.projects.find(p => p.id === hit.projectId)?.name ?? t('No project')} · {new Date(hit.date).toLocaleDateString(locale)}</small>
          {hit.excerpt && <span>{hit.excerpt}</span>}
        </button>)}
      {hits && hits.length > limit && <button className="config-button" onClick={() => setLimit(limit + 30)}>{t('Show more')}</button>}
    </div>
  </dialog>
}
