import Icon, { type IconName } from './Icon'
import deskCat from '../assets/desk-cat.webp'

const suggestions: { label: string; icon: IconName; prompt: string }[] = [
  { label: 'Draft a message', icon: 'pen', prompt: 'Help me draft a message about ' },
  { label: 'Explore an idea', icon: 'idea', prompt: 'Help me brainstorm ideas for ' },
  { label: 'Explain code', icon: 'code', prompt: 'Explain how this code works:\n' },
]

export default function ChatWelcome() {
  return (
    <div className="welcome-heading">
      <h1>What shall we<br /><em>work on?</em></h1>
      <img src={deskCat} width="640" height="476" alt="" className="desk-cat" />
    </div>
  )
}

export function PromptSuggestions({ onChoose }: { onChoose: (prompt: string) => void }) {
  return (
    <div className="suggestions" role="group" aria-label="Prompt suggestions">
      {suggestions.map(item => (
        <button key={item.label} onClick={() => onChoose(item.prompt)}><Icon name={item.icon} size={16} />{item.label}</button>
      ))}
    </div>
  )
}
