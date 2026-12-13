import type { InterruptOptions } from '../chat/voice-call'
import { useI18n } from '../i18n/useI18n'

interface Props {
  value: Partial<InterruptOptions>
  change: (layer: keyof InterruptOptions, enabled: boolean) => void
}

export default function InterruptOptionsFields({ value, change }: Props) {
  const { t } = useI18n()
  return <div className="config-fields">
    <label className="voice-option">
      <input type="checkbox" checked={value.acousticInterrupt === true}
        onChange={e => change('acousticInterrupt', e.target.checked)} />
      {t('Detect changes in speech locally')}
    </label>
    <p>{t('Use syllable gaps and sound changes to decide when to stop generating text. Queued audio keeps playing.')}</p>
    <label className="voice-option">
      <input type="checkbox" checked={value.reviewInterrupt === true}
        onChange={e => change('reviewInterrupt', e.target.checked)} />
      {t('Automatically review ambiguous interruptions')}
    </label>
    <p>{t('Only unclear interjections send a transcript and short conversation excerpt to the chat model for an extra check. Model fees may apply.')}</p>
  </div>
}
