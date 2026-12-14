import { useEffect, useRef, useState } from 'react'
import type { useChat } from '../chat/useChat'
import { promptOptions } from '../chat/systemPrompts'
import { useI18n } from '../i18n/useI18n'
import CatFace from './CatFace'
import Icon from './Icon'
import Modal from './Modal'

export default function SpeakerPicker({ chat, onChoose, onClose }: {
  chat: ReturnType<typeof useChat>
  onChoose: (id: string, group: boolean) => void
  onClose: () => void
}) {
  const { t, locale } = useI18n()
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  useEffect(() => { search.current?.focus() }, [])
  const options = promptOptions(chat.prompts.record!.value, locale)
  const matches = options.filter(option => option.name.toLowerCase().includes(query.trim().toLowerCase()))
  return <Modal title={t('Choose who replies')} className="speaker-picker" onClose={onClose}>
    <div className="sheet-body">
      <p className="action-note">{t('In a group, only the cat you choose replies. The model sees earlier speakers’ names and the selected cat’s profile. Choosing a cat does not send a message.')}</p>
      <label className="speaker-search">
        <strong>@</strong>
        <input type="search" ref={search} placeholder={t('Type a name or choose a cat')} aria-label={t('Type a name or choose a cat')}
          value={query} onChange={e => setQuery(e.target.value)} onKeyDown={event => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && matches.length === 1) {
              event.preventDefault()
              onChoose(matches[0].id, true)
            }
          }} />
      </label>
      <div className="cat-options">
        {!matches.length && <p className="action-note">{t('No cat matches this name.')}</p>}
        {matches.map(option => <button type="button" key={option.id} aria-pressed={chat.group && chat.persona.id === option.id}
          onClick={() => onChoose(option.id, true)}>
          <CatFace id={option.id} size={36} />
          <span><strong>{option.name}</strong><small>{option.trait}</small></span>
          <Icon name={chat.group && chat.persona.id === option.id ? 'check' : 'right'} size={15} />
        </button>)}
      </div>
      {chat.group && <button className="config-button" onClick={() => onChoose(chat.persona.id, false)}>
        {t('Switch to single cat')}
      </button>}
    </div>
  </Modal>
}
