import { useI18n } from '../i18n/useI18n'
import type { MessageKey } from '../i18n/messages'
import Icon, { type IconName } from './Icon'
import deskCat from '../assets/desk-cat.webp'

type Starter = { label: MessageKey; icon: IconName; prompt: MessageKey }
const warm: Starter[] = [
  { label: 'Daily cat story', icon: 'cat', prompt: 'Tell me today’s short cat story with a surprising ending.' },
  { label: 'Draft a message', icon: 'pen', prompt: 'Help me draft a message about ' },
  { label: 'Plan a trip', icon: 'compass', prompt: 'Plan a day trip to ' },
]
const analytical: Starter[] = [
  { label: 'Explain code', icon: 'code', prompt: 'Explain how this code works:\n' },
  { label: 'Find the issue', icon: 'search', prompt: 'Help me find the cause of this issue and suggest a way to verify it: ' },
  { label: 'Compare options', icon: 'compare', prompt: 'Compare these options and explain their trade-offs: ' },
]
const creative: Starter[] = [
  { label: 'Explore an idea', icon: 'idea', prompt: 'Help me brainstorm ideas for ' },
  { label: 'Design a small app', icon: 'code', prompt: 'Create an interactive HTML app for ' },
  { label: 'Give me a riddle', icon: 'cat', prompt: 'Give me a playful riddle and let me guess the answer.' },
]

export default function ChatWelcome({ name, firstConnection }: { name: string; firstConnection?: 'connected' | 'saved' }) {
  const { t } = useI18n()
  return (
    <div className={'welcome-heading' + (firstConnection ? ' connected' : '')}>
      {firstConnection ? <div role="status">
        <h1>{t('Hello, I’m {name}!', { name })}</h1>
        <p>{firstConnection === 'connected' ? t('We’re connected. Write a message or pick another cat to join in.')
          : t('Settings saved without a test. Send a message to try the connection.')}</p>
      </div> : <h1><span>{t('What shall we')}</span><br /><em>{t('work on?')}</em></h1>}
      <img src={deskCat} width="640" height="476" alt="" className="desk-cat" />
    </div>
  )
}

export function PromptSuggestions({ onChoose, catId }: { onChoose: (prompt: string) => void; catId: string }) {
  const { t } = useI18n()
  const suggestions = catId === 'momo' ? analytical : catId === 'tiaotiao' ? creative : warm
  return (
    <div className="suggestions" role="group" aria-label={t('Prompt suggestions')}>
      {suggestions.map(item => (
        <button key={item.label} onClick={() => onChoose(t(item.prompt))}><Icon name={item.icon} size={16} />{t(item.label)}</button>
      ))}
    </div>
  )
}
