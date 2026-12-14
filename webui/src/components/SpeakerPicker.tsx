import { useEffect, useRef, useState } from 'react'
import type { useChat } from '../chat/useChat'
import { promptOptions } from '../chat/systemPrompts'
import { useI18n } from '../i18n/useI18n'
import CatFace from './CatFace'
import Icon from './Icon'
import Modal from './Modal'

export default function SpeakerPicker({ chat, typed, onManage, onChoose, onClose }: {
  chat: ReturnType<typeof useChat>
  typed: boolean
  onManage: () => void
  onChoose: (id: string, group: boolean, fresh: boolean) => void
  onClose: () => void
}) {
  const { t, locale } = useI18n()
  const [group, setGroup] = useState(typed || chat.group)
  const [fresh, setFresh] = useState(chat.pending?.fresh ?? false)
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  useEffect(() => { if (typed) search.current?.focus() }, [typed])
  const options = promptOptions(chat.prompts.record!.value, locale)
  const matches = options.filter(option => option.name.toLowerCase().includes(query.trim().toLowerCase()))
  return <Modal title={t('Who replies next?')} className="speaker-picker" onClose={onClose}>
    <div className="sheet-body">
      <div className="segmented">
        <button aria-pressed={!group} onClick={() => setGroup(false)}>{t('Single cat')}</button>
        <button aria-pressed={group} onClick={() => setGroup(true)}>{t('Group chat')}</button>
      </div>
      <p className="action-note">{group
        ? t('Pick one cat to reply. Earlier speakers are named in the shared history.')
        : t('Pick a cat for this conversation. Type @ to start a group chat.')}</p>
      {(typed || options.length > 6) && <label className="speaker-search">
        <strong>@</strong>
        <input type="search" ref={search} placeholder={t('Type a name or choose a cat')} aria-label={t('Type a name or choose a cat')}
          value={query} onChange={e => setQuery(e.target.value)} onKeyDown={event => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && matches.length === 1) {
              event.preventDefault()
              onChoose(matches[0].id, group, fresh)
            }
          }} />
      </label>}
      {(chat.hasContent || chat.project) && <div className="isolate">
        <label><input type="checkbox" checked={fresh} onChange={e => setFresh(e.target.checked)} />{t('Only this question')}</label>
        {fresh && <p>{t('Start with your next message and its files. This branch will skip earlier chats and project context.')}</p>}
      </div>}
      <div className="cat-options">
        {!matches.length && <p className="action-note">{t('No cat matches this name.')}</p>}
        {matches.map(option => <button type="button" key={option.id} aria-pressed={chat.persona.id === option.id}
          onClick={() => onChoose(option.id, group, fresh)}>
          <CatFace id={option.id} size={36} />
          <span><strong>{group && '@'}{option.name}</strong><small>{option.trait}</small></span>
          <Icon name={chat.persona.id === option.id ? 'check' : 'right'} size={15} />
        </button>)}
      </div>
      <button className="manage-cats" onClick={onManage}><Icon name="settings" size={16} />{t('Manage cats')}</button>
    </div>
  </Modal>
}
