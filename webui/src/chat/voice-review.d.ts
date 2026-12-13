import type { ModelSettings } from './settings'
export interface ReviewInput { previous: string; reply: string; text: string }
export type ReviewDecision = 'INTERRUPT' | 'WAIT' | 'IGNORE'
export function needsVoiceReview(text: string): boolean
export function reviewVoice(model: ModelSettings, input: ReviewInput, signal: AbortSignal): Promise<ReviewDecision>
