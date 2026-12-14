import { useState } from 'react'
import { useI18n } from '../i18n/useI18n'
import type { useChat } from '../chat/useChat'
import type { AnswerTurn, AnswerVersion } from '../chat/answers'
import { promptOptions } from '../chat/systemPrompts'
import { messageText } from '../chat/types'
import { spokenText } from '../chat/tts'
import CatFace from './CatFace'
import Icon from './Icon'
import Modal from './Modal'
import { MessageMarkdown } from './MessageBubble'

interface Props {
  chat: ReturnType<typeof useChat>
  turn: AnswerTurn
  onCompose: (prompt?: string) => void
  onConnect?: () => void
}

function AskCat({ chat, turn, onCompose, onClose }: Props & { onClose: () => void }) {
  const { t, locale } = useI18n()
  const cats = promptOptions(chat.prompts.record!.value, locale)
  const current = turn.active.assistantId ?? chat.persona.id
  const [selected, setSelected] = useState(cats.find(cat => cat.id !== current)!.id)
  const [only, setOnly] = useState(!!(turn.question.questionOnly || turn.active.questionOnly || chat.pending?.fresh))
  const [review, setReview] = useState(false)
  const cat = cats.find(option => option.id === selected) ?? cats[0]
  const hasDraft = chat.drafts.has(chat.id)
  return <Modal title={t('Ask another cat')} onClose={onClose} className="ask-cat">
    <div className="sheet-body">
      <div className="segmented">
        <button aria-pressed={!review} onClick={() => setReview(false)}>{t('New answer')}</button>
        <button aria-pressed={review} onClick={() => setReview(true)}>{t('Review this answer')}</button>
      </div>
      <p className="question-quote">{messageText(turn.question) || turn.question.parts.find(part => part.type === 'attachment')?.payload.name}</p>
      <div className="cat-options">
        {cats.map(option => <button key={option.id} aria-pressed={option.id === cat.id} onClick={() => setSelected(option.id)}>
          <CatFace id={option.id} size={38} /><span><strong>{option.name}</strong><small>{option.trait}</small></span>
          {option.id === cat.id && <Icon name="check" size={18} />}
        </button>)}
      </div>
      {!review && <div className="isolate">
        <label><input type="checkbox" disabled={turn.question.questionOnly} checked={only} onChange={e => setOnly(e.target.checked)} />{t('Only this question')}</label>
        <p>{t('Include this question and its attachments. Exclude earlier messages, project files, instructions and chat search for this branch.')}</p>
      </div>}
      <p className="action-note">{review ? hasDraft ? t('Your draft is still here. Finish it before adding a review request.')
        : t('Continue with the selected cat. You can edit the question before sending.')
        : t('Uses the original question without this answer. A new request may incur a charge.')}</p>
      <button className="primary" disabled={review && hasDraft} onClick={() => {
        onClose()
        if (!review) {
          chat.answerAgain(turn.question, cat.id, only)
          return
        }
        const version = turn.versions.find(item => item.root.id === turn.active.id)!
        chat.fork(version.tail)
        chat.pickCat(cat.id)
        onCompose(t('Review the previous answer. What would you keep or change? Explain why and propose a revision.'))
      }}>{review ? t('Add review to draft') : t('Ask {name}', { name: cat.name })}</button>
    </div>
  </Modal>
}

export default function AnswerActions({ chat, turn, onCompose, onConnect }: Props) {
  const { t } = useI18n()
  const [panel, setPanel] = useState<'ask' | 'compare'>()
  const disabled = chat.busy || chat.loading
  function continueFrom(version: AnswerVersion) {
    setPanel(undefined)
    void chat.switchBranch(version.root.id, version.tail.id).then(() => onCompose())
  }
  const name = (version: AnswerVersion) => version.root.assistantName ?? t('Huajuan')
  return <>
    <button className="edit-message ask-again" disabled={disabled || !chat.prompts.record}
      onClick={onConnect ?? (() => setPanel('ask'))}><Icon name="cat" size={15} />{t('Ask another cat')}</button>
    {turn.versions.length > 1 && <div className="answer-versions" role="group" aria-label={t('Message versions')}>
      {turn.versions.map((version, index) =>
        <button key={version.root.id} disabled={disabled} aria-pressed={turn.active.id === version.root.id}
          onClick={() => void chat.switchBranch(version.root.id)} title={t('Version {n}', { n: index + 1 }) + ' · ' + name(version)}>
          <CatFace id={version.root.assistantId} name={version.root.assistantName} size={22} /><span>{name(version)}</span><small>{index + 1}</small>
        </button>)}
      <button className="compare-button" disabled={disabled} onClick={() => setPanel('compare')}>
        <Icon name="compare" size={15} />{t('Compare')}
      </button>
    </div>}
    {panel === 'ask' && chat.prompts.record && <AskCat chat={chat} turn={turn} onCompose={onCompose} onClose={() => setPanel(undefined)} />}
    {panel === 'compare' && <Modal title={t('Compare answers')} className="compare-sheet" onClose={() => setPanel(undefined)}>
      <div className="sheet-body">
        <p className="question-quote">{messageText(turn.question)}</p>
        <div className="compare-grid">
          {turn.versions.map((version, index) => <section className="compare-answer" key={version.root.id}>
            <h3><CatFace id={version.root.assistantId} name={version.root.assistantName} size={32} /><strong>{name(version)}</strong><small>{t('Version {n}', { n: index + 1 })}</small></h3>
            {(turn.question.questionOnly || version.root.questionOnly) && <span className="isolation-badge"><Icon name="lock" size={13} />{t('Only this question')}</span>}
            <div className="message-body"><MessageMarkdown text={version.nodes.map(spokenText).filter(Boolean).join('\n\n') || t('View in chat for tools or attachments.')} /></div>
            <button className="config-button" onClick={() => continueFrom(version)}>{t('Continue with this version')}<Icon name="right" size={14} /></button>
          </section>)}
        </div>
      </div>
    </Modal>}
  </>
}
