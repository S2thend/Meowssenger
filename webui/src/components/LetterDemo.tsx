import './LetterDemo.css'
import { useState } from 'react'
import { useI18n } from '../i18n/useI18n'
import { errorMessage } from '../chat/types'
import { presetPrompts } from '../chat/systemPrompts'
import { letterCats, savedLetters, saveLetters, type LetterCat, type LetterEdit } from '../chat/letter'
import deskCat from '../assets/desk-cat.webp'
import Modal from './Modal'
import CatFace from './CatFace'
import Icon from './Icon'

const initial: LetterEdit = { sunday: false, short: false }

function Invitation({ cat, edit }: { cat: LetterCat; edit: LetterEdit }) {
  const { t } = useI18n()
  const day = t(edit.sunday ? 'Sunday' : 'Saturday')
  const [title, middle, last] = cat === 'momo'
    ? [t('Yu, see you at the bookstore?'), t('Meet outside at 3 on {day}.', { day }), t('Coffee afterwards, my treat.')]
    : cat === 'tiaotiao'
    ? [t('Yu, up for a treasure hunt?'), t('Let’s see who can find the strangest title.'), t('Loser reads a page. Coffee is on me!')]
    : [t('Yu, free on {day}?', { day }), t('Let’s browse the secondhand bookstore.'), t('You pick a book. I’ll buy the coffee.')]
  return <article className="letter-paper">
    <header><Icon name="mail" size={15} />{t('A little invitation')}</header>
    <h3>{title}</h3>
    {!edit.short && <p>{middle}</p>}
    <p>{last}</p>
    <footer><span>{day} · {t('3 pm')}<br />{t('Secondhand bookstore')}</span><img src={deskCat} alt="" width="640" height="476" /></footer>
  </article>
}

export default function LetterDemo({ start, temporary, onClose }: { start?: LetterCat; temporary: boolean; onClose: () => void }) {
  const { t, locale, feedback } = useI18n()
  const [selected, setSelected] = useState<LetterCat>(start ?? 'huajuan')
  const [comparing, setComparing] = useState(false)
  const [saved, setSaved] = useState(() => temporary ? { raw: null, items: {} } as ReturnType<typeof savedLetters> : savedLetters())
  const [edits, setEdits] = useState(saved.items)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const cats = presetPrompts(locale)
  const edit = edits[selected] ?? initial
  const favorite = !!saved.items[selected]

  async function change(next: LetterEdit, save: boolean) {
    const items = { ...saved.items }
    if (save) items[selected] = next
    else delete items[selected]
    setError('')
    setPending(true)
    try {
      if (!temporary && (save || favorite)) setSaved(await saveLetters(items, saved.raw))
      setEdits({ ...edits, [selected]: next })
    } catch (cause) { setError(errorMessage(cause)) }
    finally { setPending(false) }
  }

  return <Modal className={'letter-sheet' + (comparing ? ' compare-sheet' : '')} title={t('An afternoon at the bookstore')} onClose={onClose}>
    <div className="sheet-body">
      <div className="example-note"><strong>{t('Offline example')}</strong>{t('Sample replies only. No model requests.')}</div>
      <p className="question-quote">{t('Invite Yu to the secondhand bookstore at 3 pm on Saturday. Coffee is on me.')}</p>
      <div className="letter-tools">
        <strong>{comparing ? t('Compare all three') : t('Ask another cat')}</strong>
        <button onClick={() => setComparing(!comparing)}>
          <Icon name={comparing ? 'back' : 'compare'} size={15} />{comparing ? t('Back to invitation') : t('Compare')}
        </button>
      </div>
      {comparing ? <div className="compare-grid">
        {letterCats.map((id, index) =>
          <section className="letter-version" key={id}>
            <h3><CatFace id={id} size={30} /><strong>{cats[index].name}</strong><small>{cats[index].trait}</small></h3>
            <Invitation cat={id} edit={edits[id] ?? initial} />
            <button className="config-button" onClick={() => { setSelected(id); setComparing(false) }}>
              {t('Choose this version')}<Icon name="right" size={15} />
            </button>
          </section>)}
      </div> : <>
        <div role="group" aria-label={t('Ask another cat')} className="letter-cats">
          {letterCats.map((id, index) =>
            <button key={id} aria-pressed={selected === id} onClick={() => setSelected(id)}>
              <CatFace id={id} size={32} /><span>{cats[index].name}<small>{cats[index].trait}</small></span>
            </button>)}
        </div>
        <div aria-live="polite"><Invitation cat={selected} edit={edit} /></div>
        <div className="letter-actions" role="group" aria-label={t('Edit this version')}>
          <button disabled={pending} onClick={() => change({ ...edit, sunday: !edit.sunday }, favorite)}>
            {edit.sunday ? t('Move to Saturday') : t('Move to Sunday')}
          </button>
          <button disabled={pending} onClick={() => change({ ...edit, short: !edit.short }, favorite)}>
            {edit.short ? t('Restore full text') : t('Make it shorter')}
          </button>
          {!temporary && <button className="primary" disabled={pending} aria-pressed={favorite}
            onClick={() => change(edit, !favorite)}><Icon name={favorite ? 'check' : 'bookmark'} size={15} />
            {favorite ? t('Remove bookmark') : t('Save to My works')}
          </button>}
        </div>
        {error ? <p role="alert" className="chat-alert">{feedback(error)}</p>
          : <p role="status" className="action-note">{favorite ? t('Saved in My works. Edits to this version are saved too.') : t('Your other versions are unchanged.')}</p>}
      </>}
    </div>
  </Modal>
}
