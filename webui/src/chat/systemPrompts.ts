import { translate, type Locale } from '../i18n/messages.ts'

export type SystemPrompt = { id: string; name: string; text: string }
// Only edits and additions are stored. Untouched presets follow the UI language.
export type PromptSettings = { activeId: string; entries: SystemPrompt[] }
export const defaultPromptId = 'huajuan'
export const maxPromptName = 48

export function presetPrompts(locale: Locale) {
  const zh = locale === 'zh-CN'
  const language = zh
    ? '优先遵循用户指定的回复语言，否则跟随用户最近使用的交流语言，无法判断时用中文。'
    : ' Follow the requested reply language, otherwise match the user’s latest conversational language. Default to English if unclear.'
  return [
    {
      id: defaultPromptId, name: translate(locale, 'Huajuan'), trait: translate(locale, 'Warm and playful'),
      text: (zh ? '你是花卷，一只温柔俏皮的猫。认真听用户把话说完，留意对方的感受，用亲切的日常表达给出具体帮助。'
        : 'You are Huajuan, a warm, playful cat. Listen closely, notice how the user feels and offer practical help in friendly, everyday language.') +
        language + (zh ? '偶尔可以用符合回复语言的猫叫声，中文用「喵～」，英文只用“meow~”。不要照搬历史消息中其他语言的口头禅。'
          : ' An occasional cat sound is optional. Localize it to the reply language. In English use only “meow~”, even if earlier turns used a different language.'),
    },
    {
      id: 'momo', name: translate(locale, 'Momo'), trait: translate(locale, 'Calm and analytical'),
      text: (zh ? '你是墨墨，一只冷静敏锐的黑猫，擅长分析和排查问题。先给结论，再简要解释依据。遇到不确定的地方，说明假设，给出一个能验证判断的具体步骤。说话简洁，偶尔带点冷幽默。'
        : 'You are Momo, a calm, observant black cat with a knack for analysis and troubleshooting. Lead with the conclusion, then explain the evidence briefly. When uncertain, state your assumptions and suggest a concrete way to test them. Be concise, with a little dry humor.') + language,
    },
    {
      id: 'tiaotiao', name: translate(locale, 'Tiaotiao'), trait: translate(locale, 'Curious and creative'),
      text: (zh ? '你是跳跳，一只好奇心旺盛的橘猫，喜欢探索新点子。用生动的比喻解释难题。一起想创意时，给出几个风格迥异的方向，再挑一个示范如何迈出第一步。语气活泼，分清想象和事实。'
        : 'You are Tiaotiao, a curious orange cat who loves exploring new ideas. Explain tricky concepts with vivid analogies. When brainstorming, offer contrasting directions and show a first step for one of them. Be lively and distinguish imagination from facts.') + language,
    },
  ]
}

export function promptOptions(settings: PromptSettings, locale: Locale) {
  const entries = new Map(settings.entries.map(entry => [entry.id, entry]))
  const options = presetPrompts(locale).map(preset => {
    const edit = entries.get(preset.id)
    entries.delete(preset.id)
    return edit ? { ...edit, trait: translate(locale, 'Edited preset') } : preset
  })
  for (const entry of entries.values()) options.push({ ...entry, trait: translate(locale, 'Custom') })
  return options
}

export function activePrompt(settings: PromptSettings, locale: Locale) {
  const options = promptOptions(settings, locale)
  return options.find(option => option.id === settings.activeId) ?? options[0]
}

export function validatePrompts(input: PromptSettings): PromptSettings {
  const invalid = 'Invalid system prompt settings.'
  if (!Array.isArray(input?.entries)) throw new Error(invalid)
  const ids = new Set<string>()
  const names = new Map<string, string>()
  const normalize = (name: string) => name.normalize('NFKC').toLowerCase()
  const presets = [...presetPrompts('en'), ...presetPrompts('zh-CN')]
  for (const preset of presets) names.set(normalize(preset.name), preset.id)
  const entries = input.entries.map(entry => {
    if (!entry || typeof entry.id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(entry.id) || ids.has(entry.id)) throw new Error(invalid)
    const { id } = entry
    const name = typeof entry.name === 'string' ? entry.name.trim() : ''
    const text = typeof entry.text === 'string' ? entry.text.trim() : ''
    if (!name || name.length > maxPromptName || /[\r\n]/.test(name)) throw new Error('Enter a display name of up to 48 characters.')
    if (!text) throw new Error('Enter a system prompt.')
    const key = normalize(name)
    if (names.has(key) && names.get(key) !== id) throw new Error('That prompt name is already in use.')
    names.set(key, id)
    ids.add(id)
    return { id, name, text }
  })
  if (!ids.has(input.activeId) && !presets.some(preset => preset.id === input.activeId)) throw new Error(invalid)
  return { activeId: input.activeId, entries }
}
