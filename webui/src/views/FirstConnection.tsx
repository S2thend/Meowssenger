import { useI18n } from '../i18n/useI18n'
import type { Setting } from '../chat/settings'
import Icon from '../components/Icon'
import deskCat from '../assets/desk-cat.webp'
import ModelSettingsForm from './ModelSettingsForm'
import './FirstConnection.css'

export default function FirstConnection({ model, onSaved, onDemo, onSkip }: {
  model: Setting<'model'>; onSaved: (tested: boolean) => void; onDemo: () => void; onSkip: () => void
}) {
  const { t } = useI18n()
  return <main className="first-connection">
    <header>
      <span className="brand-mark"><Icon name="cat" size={23} /></span>
      <span className="wordmark">{t('Meowssenger')}</span>
      <button onClick={onSkip}>{t('Open workspace')}<Icon name="right" size={15} /></button>
    </header>
    <div className="first-step">
      <div className="first-title">
        <h1>{t('One key.')}<br /><em>{t('Meet the cats.')}</em></h1>
        <img src={deskCat} width="640" height="476" alt="" />
      </div>
      <p>{t('Chat with one text model API key.')}</p>
      <ModelSettingsForm setting={model} panel="first" onSaved={(_, tested) => onSaved(tested)} />
      <button className="first-demo" onClick={onDemo}>
        <Icon name="mail" size={17} />{t('Try it first')}<span>{t('No key needed')}</span>
      </button>
    </div>
  </main>
}
