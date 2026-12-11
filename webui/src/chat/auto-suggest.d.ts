import type { ModelSettings } from './settings'
import type { Message } from './types'

export interface Suggestion { recap: string; prompt: string }
export function suggestNext(messages: Message[], model: ModelSettings, signal: AbortSignal): Promise<Suggestion | null>
