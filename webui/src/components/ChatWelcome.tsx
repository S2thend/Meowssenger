import { useI18n } from '../i18n/useI18n'
import type { MessageKey } from '../i18n/messages'
import Icon, { type IconName } from './Icon'
import deskCat from '../assets/desk-cat.webp'

const suggestions: { label: MessageKey; icon: IconName; prompt: MessageKey }[] = [
  { label: 'Draft a message', icon: 'pen', prompt: 'Help me draft a message about ' },
  { label: 'Explore an idea', icon: 'idea', prompt: 'Help me brainstorm ideas for ' },
  { label: 'Explain code', icon: 'code', prompt: 'Explain how this code works:\n' },
]

export default function ChatWelcome() {
  const { t } = useI18n()
  return (
    <div className="welcome-heading">
      <h1>{t('What shall we')}<br /><em>{t('work on?')}</em></h1>
      <img src={deskCat} width="640" height="476" alt="" className="desk-cat" />
    </div>
  )
}

export function PromptSuggestions({ onChoose }: { onChoose: (prompt: string) => void }) {
  const { t } = useI18n()
  return (
    <div className="suggestions" role="group" aria-label={t('Prompt suggestions')}>
      {suggestions.map(item => (
        <button key={t(item.label)} onClick={() => onChoose(t(item.prompt))}><Icon name={item.icon} size={16} />{t(item.label)}</button>
      ))}
    </div>
  )
}
