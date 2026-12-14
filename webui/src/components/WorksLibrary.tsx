import './WorksLibrary.css'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useI18n } from '../i18n/useI18n'
import { errorMessage, type AttachmentPart } from '../chat/types'
import type { useChat } from '../chat/useChat'
import { visitChats, loadHistory } from '../chat/storage'
import { chatWorks, workGroups, openWork, workAttachment, type Work } from '../chat/works'
import { letterCats, savedLetters, type LetterCat } from '../chat/letter'
import { presetPrompts } from '../chat/systemPrompts'
import Modal from './Modal'
import Icon from './Icon'
import CatFace from './CatFace'
import BookmarkButton from './BookmarkButton'
import LetterDemo from './LetterDemo'

const ArtifactPanel = lazy(() => import('./ArtifactPanel'))
const MessageContent = lazy(() => import('./MessageBubble').then(module => ({ default: module.MessageContent })))
const kinds = {
  answer: ['chat', 'Answer'], image: ['image', 'Picture'], html: ['panel', 'Web page'],
  javascript: ['code', 'Code'], python: ['code', 'Code'], map: ['pin', 'Map'], amap_route: ['pin', 'Map'],
} as const

type Insert = (attachment: AttachmentPart) => void
type Props = {
  chat: ReturnType<typeof useChat>
  onClose: () => void
} & ({ onSource: (id: string, node: string) => void; onInsert?: never } | { onInsert: Insert; onSource?: never })

function Preview({ work, onInsert }: { work: Work; onInsert?: Insert }) {
  const { t, feedback } = useI18n()
  const [data, setData] = useState<ReturnType<typeof openWork>>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    loadHistory(work.chatId).then(tree => {
      if (!active) return
      const result = openWork(tree, work)
      if (result) setData(result)
      else setError('This work is no longer available.')
    }).catch(cause => { if (active) setError(errorMessage(cause)) })
    return () => { active = false }
  }, [work])
  if (error) return <p role="alert" className="chat-alert">{feedback(error)}</p>
  const loading = <p role="status">{t('Loading artifact…')}</p>
  if (!data) return loading
  return <Suspense fallback={loading}>
    {data.artifact ? <ArtifactPanel artifact={data.artifact} /> : <div className="message-body work-content">
      <MessageContent message={data.message} artifacts={new WeakMap()} onArtifact={() => {}} />
    </div>}
    {onInsert && <footer className="insert-work">
      {(work.kind === 'map' || work.kind === 'amap_route') && <p>{t('Sending this draft shares the referenced places and their coordinates.')}</p>}
      <button className="primary" onClick={() => onInsert(workAttachment(work, data))}>
        <Icon name="new" size={17} />{t('Add to draft')}
      </button>
    </footer>}
  </Suspense>
}

export default function WorksLibrary({ chat, onClose, onSource, onInsert }: Props) {
  const { locale, t, feedback } = useI18n()
  const [items, setItems] = useState<Work[]>()
  const [error, setError] = useState('')
  const [favorites, setFavorites] = useState(false)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<{ versions: Work[]; index: number }>()
  const [demo, setDemo] = useState<{ start?: LetterCat }>()
  const [letters, setLetters] = useState(savedLetters)
  const [revision, setRevision] = useState(0)
  const cats = presetPrompts(locale)
  const groups = useMemo(() => workGroups(items ?? [], query, favorites), [items, query, favorites])
  const examples = letterCats.filter((id, i) => letters.items[id] && [t('An afternoon at the bookstore'), cats[i].name, t('Offline example')]
    .join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  useEffect(() => {
    const controller = new AbortController()
    const results: Work[] = []
    visitChats(undefined, controller.signal, chat => {
      for (const item of chatWorks(chat)) results.push(item)
    }).then(() => {
      if (!controller.signal.aborted) setItems(results)
    }).catch(cause => {
      if (!controller.signal.aborted) setError(errorMessage(cause))
    })
    return () => controller.abort()
  }, [revision, chat.busy])
  function bookmark(work: Work) {
    const same = (item: Work) => item.nodeId === work.nodeId && item.chatId === work.chatId
    return <BookmarkButton saved={work.saved} disabled={chat.busy && chat.id === work.chatId}
      onChange={async saved => {
        await chat.bookmark(work.chatId, work.nodeId, saved)
        const update = (item: Work) => same(item) ? { ...item, saved } : item
        setItems(previous => previous?.map(update))
        setSelected(previous => previous && { ...previous, versions: previous.versions.map(update) })
      }} />
  }
  const current = selected?.versions[selected.index]
  return <Modal className="works-sheet" title={onInsert ? t('Reference a work') : t('My works')} onClose={onClose}>
    <div className="sheet-body">
      <div className="works-tools">
        <label><Icon name="search" size={17} />
          <input type="search" placeholder={t('Find a title, text or chat')} aria-label={t('Search works')} value={query} onChange={e => setQuery(e.target.value)} />
        </label>
        <div className="segmented">
          <button aria-pressed={!favorites} onClick={() => setFavorites(false)}>{t('All works')}</button>
          <button aria-pressed={favorites} onClick={() => setFavorites(true)}>{t('Bookmarked')}</button>
        </div>
      </div>
      {error ? <p role="alert" className="chat-alert">{feedback(error)} <button onClick={() => {
        setError(''); setRevision(r => r + 1)
      }}>{t('Retry')}</button></p> : !items ? <p role="status">{t('Reading works…')}</p>
        : !groups.length && (onInsert || !examples.length) && <div className="works-empty">
          <Icon name="collection" size={36} />
          <p>{query.trim() ? t('No matching works.') : favorites ? t('No bookmarks yet.') :
            t('Your pages, code, maps and generated images will appear here. Bookmark any answer to keep it here too.')}</p>
        </div>}
      <div className="works-grid">
        {groups.map(({ latest: work, versions }) => {
          const [icon, label] = kinds[work.kind]
          return <article className="work-card" key={work.group}>
            <button className="work-link" onClick={() => setSelected({ versions, index: versions.indexOf(work) })}>
              <span className="work-kind"><Icon name={icon} size={16} />{t(label)}
                {versions.length > 1 && <small>{t('{count} versions', { count: versions.length })}</small>}
              </span>
              <strong>{work.title}</strong>
              <small>{work.chatName}</small>
              <small>{work.author} · {new Date(work.date).toLocaleDateString(locale)}</small>
            </button>
            {bookmark(work)}
          </article>
        })}
      </div>
      {!onInsert && <div className="works-examples">
        <div className="letter-tools"><strong>{t('Offline example')}</strong>
          <button onClick={() => setDemo({})}><Icon name="mail" size={15} />{t('Open the example')}</button>
        </div>
        {examples.map(id => <button className="example-link" key={id} onClick={() => setDemo({ start: id })}>
          <CatFace id={id} />{t('An afternoon at the bookstore')} · {cats[letterCats.indexOf(id)].name}<Icon name="right" size={14} />
        </button>)}
      </div>}
    </div>
    {demo && <LetterDemo start={demo.start} temporary={false} onClose={() => { setDemo(undefined); setLetters(savedLetters()) }} />}
    {selected && current && <Modal className="preview-sheet" title={current.title} onClose={() => setSelected(undefined)}>
      <div className="preview-tools">
        {selected.versions.length > 1 && <select aria-label={t('Show all versions')} value={selected.index}
          onChange={e => setSelected({ ...selected, index: Number(e.target.value) })}>
          {selected.versions.map((version, i) => <option key={i} value={i}>
            {t('Version {n}', { n: i + 1 })} · {version.author} · {new Date(version.date).toLocaleDateString(locale)}
          </option>)}
        </select>}
        {bookmark(current)}
        {onSource && <button className="config-button" onClick={() => onSource(current.chatId, current.nodeId)}>
          <Icon name="back" size={15} />{t('Back to the source')}
        </button>}
      </div>
      <Preview key={selected.index} work={current} onInsert={onInsert} />
    </Modal>}
  </Modal>
}
