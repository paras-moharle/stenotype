import { finishTime, typingDeadline } from './clock';
import type { ScoringEnvelope } from './scoring';

export type PracticeTicket = Readonly<{ submissionKey: string; practiceTicket: string }>;
export type AttemptConfig = Readonly<
  | { mode: 'free' | 'custom'; reference: string; duration: number; showReference: boolean; envelope?: ScoringEnvelope }
  | { mode: 'dictation'; passageId: string; ticket: PracticeTicket; envelope?: ScoringEnvelope }
>;

export type Attempt =
  | { phase: 'ready'; id: number }
  | { phase: 'running'; id: number; config: AttemptConfig; typed: string; startedAt: number }
  | { phase: 'finished'; id: number; config: AttemptConfig; typed: string; elapsedMs: number };

export type AttemptAction =
  | { type: 'reset'; id: number }
  | { type: 'input'; id: number; typed: string; now: number; config: AttemptConfig }
  | { type: 'finish'; id: number; now: number };

export const initialAttempt: Attempt = { phase: 'ready', id: 0 };

export function attemptDeadline(attempt: Extract<Attempt, { phase: 'running' }>) {
  const duration = attempt.config.mode === 'dictation' ? 0 : attempt.config.duration;
  return typingDeadline(attempt.startedAt, duration, duration > 0);
}

export function attemptReducer(attempt: Attempt, action: AttemptAction): Attempt {
  if (action.id !== attempt.id) return attempt;
  if (action.type === 'reset') return { phase: 'ready', id: attempt.id + 1 };
  if (attempt.phase === 'finished') return attempt;

  if (attempt.phase === 'ready') {
    if (action.type !== 'input') return attempt;
    return { phase: 'running', id: attempt.id, config: action.config, typed: action.typed, startedAt: action.now };
  }

  const deadline = attemptDeadline(attempt);
  if (action.type === 'finish' || (deadline !== null && action.now >= deadline)) {
    return {
      phase: 'finished',
      id: attempt.id,
      config: attempt.config,
      typed: attempt.typed,
      elapsedMs: Math.max(0, Math.round(finishTime(action.now, deadline) - attempt.startedAt)),
    };
  }
  return { ...attempt, typed: action.typed };
}
