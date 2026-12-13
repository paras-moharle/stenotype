'use client';

import { usePracticeDepartureGuard } from './practice-departure';
import { useWorkspaceNavigation, WorkspaceLink } from '@/components/ui/workspace-link';
import { useOptionalAuth } from '@/lib/use-auth';
import {
  useState,
  useReducer,
  useEffect,
  useRef,
  useMemo,
  useCallback,
  useLayoutEffect,
} from 'react';
import { CustomQueue, MAX_CUSTOM_PASSAGES, type CustomPassage } from './custom-queue';
import { DictationPicker } from './dictation-picker';
import { CompletionPanel } from './completion-panel';
import { useDictationSubmission } from './use-dictation-submission';
import { useTypingAlignment } from './use-typing-alignment';
import { useTypingClock } from './use-typing-clock';
import { attemptDeadline, attemptReducer, initialAttempt, type AttemptConfig, type PracticeTicket } from '@/lib/typing/attempt';
import { Youtube } from 'lucide-react';
import { dictationMetadata, type DictationMetadata } from '@/lib/dictation-catalog';
import { youtubeWatchUrl } from '@/lib/youtube';
import {
  RotateCcw,
  ArrowRight,
  X,
  Headphones,
  Eye,
  EyeOff,
  Sparkles,
  ClipboardPaste,
  ChevronDown,
  Lock,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Modal } from '@/components/ui/modal';
import { ChoiceMenu } from '@/components/ui/choice-menu';
import { Button } from '@/components/ui/button';
import {
  align,
  DICTATION_SCORE_VERSION,
  dictationSubmissionProblem,
  buildLiveChars,
  countScoredWords,
  formatClock,
  MAX_ALIGN_CHARS,
  fitsScoringEnvelope,
  scoringEnvelope,
  type ScoringEnvelope,
  MAX_CUSTOM_CHARS,
  normalizeText,
  scoreFromAlignment,
  type ScoreResult,
} from '@/lib/typing/scoring';
import type { Passage } from '@/lib/passages/model';
import { generatePassage, practiceReference, readPassageHistory, rememberPassage, timedCharacters } from '@/lib/passage-generator';
import {
  inspectCustomText,
  MIN_CUSTOM_WORDS,
} from '@/lib/typing/custom-text';
import {
  acceptsInput,
  typedCharCap,
  usesAnchoredAutoFinish,
} from '@/lib/typing/mode-rules';
import {
  activeLineIndex,
  lineScrollTop,
  TYPING_VIEWPORT_HEIGHT_EM,
} from '@/lib/typing/line-window';
type TestState = 'idle' | 'running' | 'complete';
type Duration = 0 | 15 | 30 | 60;
type Category = 'mixed' | 'Legal' | 'Professional' | 'General';
type Mode = 'free' | 'dictation' | 'custom';

const DURATIONS: Duration[] = [15, 30, 60, 0];

const CATEGORIES: { value: Category; label: string }[] = [
  { value: 'mixed', label: 'Mixed' },
  { value: 'Legal', label: 'Legal' },
  { value: 'Professional', label: 'Professional' },
  { value: 'General', label: 'General' },
];

function DurationControls({ value, disabled, onChange }: {
  value: Duration;
  disabled: boolean;
  onChange: (duration: Duration) => void;
}) {
  return <>
    <p className="control-caption">Time limit</p>
    <div className="practice-track" role="group" aria-label="Test duration"
      style={{ '--slots': DURATIONS.length, '--selected': DURATIONS.indexOf(value) } as React.CSSProperties}>
      {DURATIONS.map(item => <button key={item} type="button" aria-pressed={value === item} disabled={disabled}
        onClick={() => onChange(item)}>
        {item ? item + 's' : 'Off'}
      </button>)}
    </div>
  </>;
}

// The settings HTML is visible before React attaches its event handlers.
function markTypingReady(settings: HTMLElement | null) {
  if (settings) settings.dataset.typingReady = 'true';
}

export type TypingClientProps = {
  variant?: 'public' | 'student';
  initialMode?: Mode;
  libraryHref?: string;
  initialDictationId?: string;
  initialDictation?: { dictation: DictationMetadata; practice: PracticeTicket; envelope: ScoringEnvelope } | null;
  /**
   * Server-rendered first passage. Without it the free typing area is
   * empty at first paint, which shifts the page once the mount effect
   * fills it in. Student pages may omit it and keep the client-only
   * behaviour.
   */
  initialPassage?: Passage;
};

export default function TypingClient({
  variant = 'public',
  initialMode = 'free',
  libraryHref = '/student/dictations',
  initialDictationId,
  initialDictation,
  initialPassage,
}: TypingClientProps) {
  const showFreeBlindControl = variant === 'student';
  const isPublic = variant === 'public';
  const guestSignIn = useWorkspaceNavigation('/login');
  const sessionExpired = useOptionalAuth()?.sessionExpired ?? false;

  const canUseDictation = !isPublic;

  const [draftMode, setDraftMode] = useState<Mode>(initialMode);
  const [attempt, dispatch] = useReducer(attemptReducer, initialAttempt);
  const mode = attempt.phase === 'ready' ? draftMode : attempt.config.mode;
  const [duration, setDuration] = useState<Duration>(30);
  const [customDuration, setCustomDuration] = useState<Duration>(0);
  const [passageLength, setPassageLength] = useState<'full' | 'short'>('full');
  const [category, setCategory] = useState<Category>('mixed');

  // Loading practice returns metadata and a signed ticket, never the reference.
  const [dictationId, setDictationId] = useState(initialDictationId ?? '');
  const [showDictationPicker, setShowDictationPicker] = useState(false);
  const [dictation, setDictation] = useState<(DictationMetadata & { practice: PracticeTicket; envelope?: ScoringEnvelope }) | null>(() => initialDictation
    ? { ...initialDictation.dictation, practice: initialDictation.practice, envelope: initialDictation.envelope }
    : null);
  const [dictationsState, setDictationsState] = useState<'loading' | 'ready' | 'unavailable' | 'error'>(
    initialDictation ? 'ready' : initialDictation === null && dictationId ? 'unavailable' : 'loading'
  );
  const [catalogRequest, setCatalogRequest] = useState(0);
  useEffect(() => {
    if (mode !== 'dictation' || !canUseDictation || !dictationId || dictation || (initialDictation === null && catalogRequest === 0)) return;
    const controller = new AbortController();
    fetch(`/api/dictations?id=${encodeURIComponent(dictationId)}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]) })
      .then(async response => {
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setDictationsState(response.status === 404 || response.status === 400 ? 'unavailable' : 'error');
          return;
        }
        const data: { dictation: DictationMetadata; practice: PracticeTicket; envelope?: ScoringEnvelope } = await response.json();
        if (controller.signal.aborted) return;
        if (!data.practice?.practiceTicket || !data.practice.submissionKey) {
          setDictationsState('error');
          return;
        }
        setDictation({ ...data.dictation, practice: data.practice, envelope: data.envelope });
        setDictationsState('ready');
      })
      .catch(() => { if (!controller.signal.aborted) setDictationsState('error'); });
    return () => controller.abort();
  }, [mode, canUseDictation, dictationId, dictation, catalogRequest, initialDictation]);

  const selectedDictationId = dictation?.id ?? '';
  const video = youtubeWatchUrl(dictation?.youtubeId);

  const [customPassages, setCustomPassages] = useState<CustomPassage[]>([]);
  const [customPassageId, setCustomPassageId] = useState<number | null>(null);
  const nextCustomId = useRef(0);
  const activeCustomIndex = customPassages.findIndex(item => item.id === customPassageId);
  const customText = customPassages[activeCustomIndex]?.text ?? '';
  const nextCustom = customPassages[activeCustomIndex + 1];
  const [editingCustomId, setEditingCustomId] = useState<number | null>(null);
  const [showCustomDialog, setShowCustomDialog] = useState(false);
  const [customInput, setCustomInput] = useState('');
  const [customBlind, setCustomBlind] = useState(false);
  const [draftBlind, setDraftBlind] = useState(false);
  const [passage, setPassage] = useState(initialPassage);

  const typed = attempt.phase === 'ready' ? '' : attempt.typed;
  const [inputLimitReached, setInputLimitReached] = useState(false);
  const [submitProblem, setSubmitProblem] = useState<string | null>(null);
  const [compositionDraft, setCompositionDraft] = useState<string | null>(null);
  const composing = useRef(false);
  const compositionCommit = useRef<string | null>(null);
  const state = attempt.phase === 'ready' ? 'idle' : attempt.phase === 'finished' ? 'complete' : 'running';
  const [settingsExpanded, setSettingsExpanded] = useState(false);
  const draftDuration = mode === 'custom' ? customDuration : mode === 'free' && passageLength === 'full' ? duration : 0;
  const activeDuration = attempt.phase === 'ready' ? draftDuration : attempt.config.mode === 'dictation' ? 0 : attempt.config.duration;
  const timed = activeDuration > 0;
  const elapsedMs = useTypingClock(attempt, dispatch);
  const [showFreeReference, setShowFreeReference] = useState(true);
  const draftShowReference = mode === 'free' ? showFreeReference : mode === 'custom' && !customBlind;
  const showReference = attempt.phase === 'ready' ? draftShowReference : attempt.config.mode !== 'dictation' && attempt.config.showReference;
  const [blindConfirm, setBlindConfirm] = useState<null | 'enable' | 'disable'>(null);
  const submission = useMemo(() => {
    if (attempt.phase !== 'finished' || attempt.config.mode !== 'dictation') return null;
    return { ...attempt.config.ticket, passageId: attempt.config.passageId, typed: attempt.typed, elapsedMs: attempt.elapsedMs };
  }, [attempt]);
  const dictationScore = useDictationSubmission(submission);
  const dictationTranscript = dictationScore.result?.reference ?? '';

  const inputRef = useRef<HTMLInputElement>(null);
  const currentCharRef = useRef<HTMLSpanElement | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const passageHistory = useRef<string[] | null>(null);
  const pendingPassage = useRef<AbortController | null>(null);
  const [passageLoading, setPassageLoading] = useState(false);
  const [failedSelection, setFailedSelection] = useState<[Category, Duration, string?] | null>(null);

  const changePassage = useCallback(async (nextCategory: Category, nextDuration: Duration, previousId?: string) => {
    if (pendingPassage.current) return false;
    const request = new AbortController();
    pendingPassage.current = request;
    setPassageLoading(true);
    setFailedSelection(null);
    try {
      const history = passageHistory.current ?? readPassageHistory();
      const next = await generatePassage({ category: nextCategory, seconds: nextDuration, previousId, history });
      if (request.signal.aborted) return false;
      passageHistory.current = rememberPassage(next.id, history);
      setPassage(next);
      setCategory(nextCategory);
      setDuration(nextDuration);
      return true;
    } catch {
      if (!request.signal.aborted) setFailedSelection([nextCategory, nextDuration, previousId]);
      return false;
    } finally {
      if (pendingPassage.current === request) {
        pendingPassage.current = null;
        setPassageLoading(false);
      }
    }
  }, []);

  useEffect(() => () => {
    pendingPassage.current?.abort();
    pendingPassage.current = null;
  }, []);

  const config = attempt.phase === 'ready' ? null : attempt.config;
  const reference = useMemo(() => {
    if (config && config.mode !== 'dictation') return config.reference;
    if (mode === 'dictation') {
      return dictationTranscript; // Populated after scoring for review.
    }

    if (mode === 'custom') {
      return customText;
    }

    return practiceReference(passage?.text ?? '', passageLength, duration);
  }, [config, mode, dictationTranscript, customText, passage, passageLength, duration]);

  const envelope = useMemo(() => config ? config.envelope :
    mode === 'dictation' ? dictation?.envelope : reference ? scoringEnvelope(reference) : undefined,
    [config, dictation?.envelope, mode, reference]);
  const scoredReferenceWords = useMemo(() => countScoredWords(reference), [reference]);
  const referenceWords = useMemo(() => reference.trim() ? reference.trim().split(/\s+/).length : 0, [reference]);

  useEffect(() => {
    // Preserve the server reference through hydration. Remember it for
    // subsequent draws without replacing what the typist already sees.
    const history = readPassageHistory();
    passageHistory.current = initialPassage ? rememberPassage(initialPassage.id, history) : history;
  }, [initialPassage]);

  useEffect(() => {
    if (mode === 'free' && !passage) {
      void changePassage(category, duration);
    }
  }, [mode, passage, category, duration, changePassage]);

  const finish = useCallback(() => {
    dispatch({ type: 'finish', id: attempt.id, now: performance.now() });
  }, [attempt.id]);

  useEffect(() => {
    if (state !== 'running' || !usesAnchoredAutoFinish(mode, reference.length)) {
      return;
    }

    const normalizedTyped = normalizeText(typed);
    if (
      normalizedTyped.length > 0 &&
      normalizedTyped === normalizeText(reference)
    ) {
      // Reaching the end of the reference finishes the run.
      finish();
    }
  }, [typed, state, mode, reference, finish]);

  const manualSubmit = useCallback(() => {
    if (attempt.phase !== 'running') return;
    const now = performance.now();
    const problem = attempt.config.mode === 'dictation'
      ? dictationSubmissionProblem(attempt.typed, Math.max(0, Math.round(now - attempt.startedAt)))
      : null;
    setSubmitProblem(problem);
    if (!problem) dispatch({ type: 'finish', id: attempt.id, now });
  }, [attempt]);

  // Monkeytype-style line movement: keep the active line inside a
  // fixed-height window instead of scrolling the whole page to the caret.
  // The window is exactly five lines tall, so every scroll offset lands
  // on a line boundary and no glyph is ever cut in half. Jumps are
  // instant: a smooth animation makes the caret outrun the text when a
  // fast typist crosses two lines in one keystroke.
  const centerCurrentLine = useCallback(() => {
    const viewport = viewportRef.current;
    const current = currentCharRef.current;
    if (!viewport || !current) return;

    const content = viewport.firstElementChild as HTMLElement | null;
    const lineHeight =
      (content && parseFloat(getComputedStyle(content).lineHeight)) || 36;

    const line = activeLineIndex(current.offsetTop, lineHeight);
    const targetScrollTop = lineScrollTop(
      line,
      lineHeight,
      viewport.clientHeight,
      viewport.scrollHeight
    );
    if (Math.abs(viewport.scrollTop - targetScrollTop) >= 1) viewport.scrollTop = targetScrollTop;
  }, []);

  useLayoutEffect(() => {
    if (state === 'complete') return;
    centerCurrentLine();
  }, [typed, state, reference, centerCurrentLine]);

  // Re-centre after a resize or orientation change, when the line height
  // and viewport height both change without a keystroke.
  useEffect(() => {
    if (state === 'complete') return;
    const viewport = viewportRef.current;
    if (!viewport) return;

    const observer = new ResizeObserver(() => centerCurrentLine());
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [state, reference, centerCurrentLine]);

  const deadline = attempt.phase === 'running' ? attemptDeadline(attempt) : null;
  const commitTyped = useCallback((next: string) => {
    if (state === 'complete' || (mode === 'free' && pendingPassage.current)) return;
    if (!acceptsInput({ mode, referenceLength: reference.length, dictationId: selectedDictationId })) return;
    const now = performance.now();
    if (deadline !== null && now >= deadline) {
      dispatch({ type: 'finish', id: attempt.id, now });
      return;
    }

    if (envelope && !fitsScoringEnvelope(next, envelope)) {
      setInputLimitReached(true);
      return;
    }
    setInputLimitReached(false);
    setSubmitProblem(null);
    const value = next.slice(0, typedCharCap(reference.length, MAX_ALIGN_CHARS));
    if (mode === 'dictation' && !dictation) return;
    const settings: AttemptConfig = config ?? (mode === 'dictation' && dictation
      ? { mode, passageId: dictation.id, ticket: dictation.practice, envelope }
      : { mode: mode === 'custom' ? 'custom' : 'free', reference, duration: draftDuration, showReference: draftShowReference, envelope });
    dispatch({ type: 'input', id: attempt.id, typed: value, config: settings, now });
  }, [attempt.id, deadline, config, dictation, draftDuration, draftShowReference, envelope, mode, reference, selectedDictationId, state]);

  useEffect(() => {
    const visual = window.visualViewport;
    if (!visual || state === 'complete' || !window.matchMedia('(pointer: coarse)').matches) return;
    let frame = 0;
    const keepCaretVisible = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const input = inputRef.current;
        if (!input || document.activeElement !== input || visual.scale !== 1 || window.innerHeight - visual.height < 100) return;
        const caret = currentCharRef.current?.getBoundingClientRect();
        const top = caret?.top ?? input.getBoundingClientRect().top;
        const bottom = caret?.bottom ?? top + 48;
        const min = visual.offsetTop + 12;
        const max = visual.offsetTop + visual.height - 16;
        if (bottom > max) window.scrollBy(0, bottom - max);
        else if (top < min) window.scrollBy(0, top - min);
      });
    };
    visual.addEventListener('resize', keepCaretVisible);
    return () => {
      visual.removeEventListener('resize', keepCaretVisible);
      cancelAnimationFrame(frame);
    };
  }, [state]);

  const handleInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (state === 'complete') return;

    const value = event.target.value;
    if (composing.current) {
      setCompositionDraft(value);
      return;
    }
    const duplicate = compositionCommit.current === value;
    compositionCommit.current = null;
    if (!duplicate && value !== typed) commitTyped(value);
  };

  const focusFrame = useRef(0);
  const restoreTypingFocus = useCallback(() => {
    // Only explicit practice actions restore focus. On touch screens,
    // leave opening the virtual keyboard to a tap on the typing surface.
    if (!window.matchMedia('(pointer: fine)').matches) return;
    const trigger = document.activeElement;
    cancelAnimationFrame(focusFrame.current);
    focusFrame.current = requestAnimationFrame(() => {
      if (document.activeElement !== trigger && document.activeElement !== document.body) return;
      inputRef.current?.focus();
    });
  }, []);

  useEffect(() => () => cancelAnimationFrame(focusFrame.current), []);

  const resetAttempt = useCallback(() => {
    composing.current = false;
    compositionCommit.current = null;
    setCompositionDraft(null);
    setInputLimitReached(false);
    setSubmitProblem(null);
    dispatch({ type: 'reset', id: attempt.id });
  }, [attempt.id]);

  const clearTicket = useCallback(() => {
    setDictation(null);
    setDictationsState('loading');
    setCatalogRequest(value => value + 1);
  }, []);

  const restart = useCallback(() => {
    resetAttempt();
    if (mode === 'dictation') clearTicket();
    else restoreTypingFocus();
  }, [mode, resetAttempt, clearTicket, restoreTypingFocus]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
      event.preventDefault();
      // Dictation has no auto-finish (no local reference) and is not
      // timed, so Enter is the natural way to submit.
      if (state === 'running') manualSubmit();
      return;
    }
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
  };

  // Only hand off a printable key from an unfocused page. The real
  // input handles every subsequent key, selection, deletion and IME.
  useEffect(() => {
    const input = inputRef.current;
    if (!input || passageLoading || state === 'complete' || showCustomDialog || blindConfirm) return;
    if (!acceptsInput({ mode, referenceLength: reference.length, dictationId: selectedDictationId })) return;
    const document = input.ownerDocument;

    const activateInput = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      const onBarePage = (element: Element | EventTarget | null) =>
        element === document.body || element === document.documentElement;
      if (!onBarePage(document.activeElement) || !onBarePage(event.target)) return;
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
      if (!input.isConnected || input.disabled || input.readOnly) return;
      const altGraph = event.getModifierState('AltGraph');
      if (event.metaKey || (!altGraph && (event.ctrlKey || event.altKey))) return;
      if (Array.from(event.key).length !== 1 || /[\p{C}\p{Zl}\p{Zp}]/u.test(event.key)) return;

      input.focus();
      if (document.activeElement !== input) return;
      event.preventDefault();
      commitTyped(input.value + event.key);
    };

    document.addEventListener('keydown', activateInput);
    return () => document.removeEventListener('keydown', activateInput);
  }, [state, mode, reference.length, selectedDictationId, showCustomDialog, blindConfirm, commitTyped, passageLoading]);

  const elapsedSec = Math.floor(elapsedMs / 1000);
  const needsAlignment = showReference || state === 'complete';
  const { alignment, pending: alignmentPending, error: alignmentError, retry: retryAlignment } =
    useTypingAlignment(reference, typed, needsAlignment, state === 'complete', attempt.id,
      dictationScore.result
        ? dictationScore.result.scoreVersion === 2 ? 2
          : dictationScore.result.scoreVersion === DICTATION_SCORE_VERSION ? DICTATION_SCORE_VERSION : 1
        : DICTATION_SCORE_VERSION);

  useEffect(() => {
    if (state !== 'complete') return;

    const frame = requestAnimationFrame(() => {
      const target = resultRef.current;

      target?.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
        block: 'start',
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [state, alignment]);

  const emptyAlignment = useMemo(() => align('', ''), []);
  const serverScore = dictationScore.result?.score;
  const score: ScoreResult = useMemo(() => {
    const computed = scoreFromAlignment(alignment ?? emptyAlignment, elapsedMs);
    return serverScore
      ? { ...computed, ...serverScore, wpm: serverScore.netWpm }
      : computed;
  }, [alignment, emptyAlignment, elapsedMs, serverScore]);

  const liveChars = useMemo(
    () => buildLiveChars(reference, typed),
    [reference, typed]
  );

  // Once finished, colour the passage from the SAME token alignment as
  // the result table. The live indicator is positional, so a single
  // missed character shifts every colour after it and the screen
  // disagrees with the table.
  const newFreePassage = useCallback(async () => {
    if (state === 'running' || !await changePassage(category, duration, passage?.id)) return;
    restart();
  }, [category, duration, passage, changePassage, restart, state]);

  const chooseDuration = (next: Duration) => {
    if (pendingPassage.current || state !== 'idle') return;
    if (passage && passage.characterCount >= timedCharacters(next)) setDuration(next);
    else void changePassage(category, next, passage?.id);
  };

  const applyBlindMode = useCallback(
    (blind: boolean) => {
      if (mode === 'custom') setCustomBlind(blind);
      else if (mode === 'free') setShowFreeReference(!blind);
      setBlindConfirm(null);
      resetAttempt();
      restoreTypingFocus();
    },
    [mode, resetAttempt, restoreTypingFocus]
  );

  const applyCustom = () => {
    const check = inspectCustomText(customInput);
    if (!check.ok) return;

    const startsPractice = customPassages.length === 0 || editingCustomId === customPassageId && editingCustomId !== null;
    if (startsPractice && !confirmDiscard()) return;
    if (editingCustomId === null) {
      if (customPassages.length >= MAX_CUSTOM_PASSAGES) return;
      const item = { id: nextCustomId.current++, text: check.text, words: check.words };
      setCustomPassages(items => [...items, item]);
      if (startsPractice) setCustomPassageId(item.id);
    } else {
      setCustomPassages(items => items.map(item => item.id === editingCustomId
        ? { ...item, text: check.text, words: check.words } : item));
    }
    if (startsPractice) {
      setCustomBlind(draftBlind);
      if (mode === 'custom') resetAttempt();
      else switchMode('custom');
      restoreTypingFocus();
    }
    setCustomInput('');
    setShowCustomDialog(false);
  };

  const hasUnfinishedWork = Boolean(compositionDraft !== null && compositionDraft !== typed) ||
    Boolean(typed && (state === 'running' || (mode === 'dictation' && !dictationScore.result)));
  const confirmDiscard = useCallback(() => !hasUnfinishedWork ||
    window.confirm('Discard this unfinished practice? Your typed work will be lost.'), [hasUnfinishedWork]);
  usePracticeDepartureGuard(hasUnfinishedWork, confirmDiscard);

  function selectDictation(id: string) {
    if (id !== dictationId) {
      if (!confirmDiscard()) return;
      resetAttempt();
      clearTicket();
      setDictationId(id);
      const url = new URL(window.location.href);
      url.searchParams.set('mode', 'dictation');
      url.searchParams.set('dictationId', id);
      window.history.replaceState(null, '', url);
    }
    setShowDictationPicker(false);
  }

  function openCustomEditor(id: number | null = customPassageId) {
    setEditingCustomId(id);
    setCustomInput(customPassages.find(item => item.id === id)?.text ?? '');
    setDraftBlind(customBlind);
    setShowCustomDialog(true);
  }

  function selectCustom(id: number) {
    if (id === customPassageId || !confirmDiscard()) return;
    resetAttempt();
    setCustomPassageId(id);
    restoreTypingFocus();
  }

  function moveCustom(id: number, step: -1 | 1) {
    setCustomPassages(items => {
      const from = items.findIndex(item => item.id === id);
      const to = from + step;
      if (from < 0 || to < 0 || to >= items.length) return items;
      const reordered = [...items];
      [reordered[from], reordered[to]] = [reordered[to], reordered[from]];
      return reordered;
    });
  }

  function removeCustom(id: number) {
    if (id === customPassageId) {
      if (!confirmDiscard()) return;
      setCustomPassageId((nextCustom ?? customPassages[activeCustomIndex - 1])?.id ?? null);
      resetAttempt();
    }
    setCustomPassages(items => items.filter(item => item.id !== id));
  }

  const isFinished = state === 'complete';
  const isBlind = !showReference;
  const isCounted = Boolean(dictationScore.result);
  const hasReference = reference.length > 0;
  const canType = acceptsInput({
    mode,
    referenceLength: reference.length,
    dictationId: selectedDictationId,
  });
  const passageBase = 'w-full whitespace-pre-wrap break-words font-mono';
  const passageType = isPublic
    ? 'text-[clamp(1.4rem,1.05rem+1.15vw,2.5rem)] leading-[1.9]'
    : 'text-[clamp(1.3rem,1rem+1.05vw,2.35rem)] leading-[1.9]';
  const timeDisplay = formatClock(
    timed ? Math.max(0, activeDuration - elapsedSec) : elapsedSec
  );

  const settingsSummary = [
    category === 'mixed' ? 'Mixed' : category,
    passageLength === 'short' ? 'First 30 words' : 'Full passage',
    timed ? `${duration}s` : 'Untimed',
  ].join(' · ');

  const typedWordCount = useMemo(() => countScoredWords(typed), [typed]);

  function switchMode(nextMode: Mode) {
    if (nextMode === mode) return;
    if (mode === 'dictation' && attempt.phase !== 'ready') clearTicket();
    if (mode === 'free' && pendingPassage.current) {
      pendingPassage.current.abort();
      pendingPassage.current = null;
      setPassageLoading(false);
    }
    resetAttempt();
    if (nextMode === 'free') setShowFreeReference(true);
    setDraftMode(nextMode);
  }

  return (
    <div className="space-y-2 sm:space-y-4">
      <section ref={markTypingReady} className="practice-console" aria-label="Typing test settings">
        <div className={mode === 'free' ? cn("practice-settings", settingsExpanded && "practice-settings-expanded") : "flex flex-wrap items-end justify-between gap-2"}>
          <div className={cn("practice-mode", mode !== 'free' && "min-w-0 flex-1 basis-52")}>
            <p className="control-caption max-sm:sr-only">Practice mode</p>
            <div className="practice-track" role="group" aria-label="Typing mode" style={{ '--slots': 3, '--selected': ['free', 'dictation', 'custom'].indexOf(mode) } as React.CSSProperties}>
              <ModeTab compact active={mode === 'free'} icon={Sparkles} label="Free" onClick={() => {
                if (pendingPassage.current || (mode !== 'free' && !confirmDiscard())) return;
                if (isPublic && isBlind) setShowFreeReference(true);
                switchMode('free');
              }} />
              <ModeTab compact active={mode === 'dictation'} icon={Headphones} label="Dictation" locked={!canUseDictation}
                onClick={() => {
                  if (isPublic) guestSignIn.navigate();
                  else if (mode === 'dictation' || confirmDiscard()) switchMode('dictation');
                }} />
              <ModeTab compact active={mode === 'custom'} icon={ClipboardPaste} label="Custom" locked={isPublic}
                onClick={() => {
                  if (isPublic) {
                    guestSignIn.navigate();
                    return;
                  }
                  if (!customText) openCustomEditor();
                  else if (mode === 'custom' || confirmDiscard()) switchMode('custom');
                }} />
            </div>
          </div>
          {mode === 'free' && <>
            <button
              type="button"
              className="practice-summary"
              aria-label={`Practice settings, ${settingsSummary}`}
              aria-expanded={settingsExpanded}
              aria-controls="free-practice-options"
              onClick={() => setSettingsExpanded(value => !value)}
            >
              <span>{settingsSummary}</span>
              <ChevronDown className={cn('size-4 shrink-0', settingsExpanded && 'rotate-180')} aria-hidden />
            </button>
            <div id="free-practice-options" className="practice-options">
            <div className="practice-topic">
              <p className="control-caption">Topic</p>
              <ChoiceMenu label="Passage topic" value={category} options={CATEGORIES} onChange={(next) => void changePassage(next, duration, passage?.id)} disabled={state !== 'idle' || passageLoading} />
            </div>
            <div className="practice-length">
              <p className="control-caption">Passage length</p>
              <ChoiceMenu label="Passage length" value={passageLength} onChange={setPassageLength} disabled={state !== 'idle' || passageLoading}
                options={[{value: 'full', label: 'Full passage'}, {value: 'short', label: 'First 30 words'}]} />
            </div>
            <div className="practice-time">
              <DurationControls
                value={passageLength === 'short' ? 0 : duration}
                disabled={state !== 'idle' || passageLoading || passageLength === 'short'}
                onChange={chooseDuration}
              />
            </div>
            </div>
          </>}
          {mode === 'custom' && customText && <>
            <div className="min-w-0 flex-1 basis-44">
              <DurationControls value={customDuration} disabled={state !== 'idle'} onChange={setCustomDuration} />
            </div>
            <Button variant="outline" className="min-h-11" onClick={() => openCustomEditor()}>Edit passage</Button>
          </>}
        </div>
        {mode === 'free' && passageLoading && <p role="status" className="mt-2 text-sm text-muted-foreground">Loading passage…</p>}
        {mode === 'free' && state !== 'running' && failedSelection && (
          <p role="alert" className="mt-2 text-sm text-destructive">
            Could not load a passage. <button type="button" className="underline" onClick={async () => { if (await changePassage(...failedSelection)) restart(); }}>Try again</button>
          </p>
        )}
        {showFreeBlindControl && mode === 'free' && <div className="mt-3 border-t border-border pt-3">
              <button
                type="button"
                onClick={() => setBlindConfirm(isBlind ? 'disable' : 'enable')}
                aria-pressed={isBlind}
                title={
                  isBlind
                    ? 'Blind mode is on. The passage is hidden.'
                    : 'Blind mode is off. This is a practice run.'
                }
                className={cn(
                  'inline-flex min-h-11 w-full items-center gap-2.5 rounded-2xl border px-3 py-2 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 md:w-[220px]',
                  isBlind
                    ? 'border-brand/30 bg-brand/[0.07] text-foreground hover:bg-brand/10'
                    : 'border-border/80 bg-background/65 text-muted-foreground hover:bg-surface-hover hover:text-foreground'
                )}
              >
                <span
                  className={cn(
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
                    isBlind
                      ? 'bg-brand/15 text-brand'
                      : 'bg-surface text-muted-foreground'
                  )}
                >
                  {isBlind ? (
                    <EyeOff className="h-4 w-4" strokeWidth={1.6} />
                  ) : (
                    <Eye className="h-4 w-4" strokeWidth={1.6} />
                  )}
                </span>

                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold leading-tight text-foreground">
                    Blind mode
                  </span>
                  <span className="mt-0.5 block text-xs leading-tight text-muted-foreground">
                    {isBlind ? 'On · reference hidden' : 'Off · reference visible'}
                  </span>
                </span>

                <span
                  className={cn(
                    'relative h-5 w-9 shrink-0 rounded-full p-0.5 transition-colors',
                    isBlind ? 'bg-brand' : 'bg-border'
                  )}
                  aria-hidden="true"
                >
                  <span
                    className={cn(
                      'block h-4 w-4 rounded-full bg-surface shadow-sm transition-transform',
                      isBlind && 'translate-x-4'
                    )}
                  />
                </span>
              </button>

        </div>}
      </section>

      {mode === 'custom' && customPassages.length > 0 && (
        <CustomQueue passages={customPassages} selected={customPassageId} blind={customBlind}
          onSelect={selectCustom} onEdit={openCustomEditor} onAdd={() => openCustomEditor(null)}
          onMove={moveCustom} onRemove={removeCustom} />
      )}

      {mode === 'dictation' && (
        <section className="panel space-y-2 p-4" aria-label="Selected dictation">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="break-words font-semibold">{dictation?.title ?? 'Choose a dictation'}</h2>
              {dictation && <p className="text-sm text-muted-foreground">{dictationMetadata(dictation)}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              {video && <Button asChild variant="outline"><a href={video} target="_blank" rel="noopener noreferrer" className="gap-2"><Youtube size={16} aria-hidden /> Open on YouTube <span className="sr-only">(new tab)</span></a></Button>}
              <Button type="button" variant="outline" aria-haspopup="dialog" className="gap-1.5"
                onClick={() => setShowDictationPicker(true)}>
                {dictation ? 'Change dictation' : 'Select dictation'} <ChevronDown className="size-4" aria-hidden />
              </Button>
              <Button asChild variant="outline"><WorkspaceLink href={libraryHref}>Dictation library</WorkspaceLink></Button>
              {isCounted && <Button asChild variant="outline"><WorkspaceLink href={`/student/results/dictation/${encodeURIComponent(selectedDictationId)}`}>Results</WorkspaceLink></Button>}
            </div>
          </div>
          {dictation ? <p className="text-sm text-muted-foreground">Typing starts the elapsed clock.{video && ' YouTube plays independently.'}</p>
            : !dictationId ? <p className="text-sm text-muted-foreground">Search for a published dictation to start.</p>
              : dictationsState === 'unavailable' ? <p role="status">This dictation is unavailable.</p>
                : dictationsState === 'error' ? <p role="alert">Could not load the dictation. <button className="text-brand underline" onClick={() => { setDictationsState('loading'); setCatalogRequest(value => value + 1); }}>Try again</button></p>
                  : <p role="status">Loading dictation…</p>}
        </section>
      )}

      {!isFinished && canType && (
        <div className={cn(
          'grid gap-2 border-y border-border/70 py-2 sm:gap-6',
          isBlind ? 'grid-cols-2' : 'grid-cols-4',
        )} aria-label="Live typing statistics">
          {isBlind ? (
            <>
              <LiveMetric label={timed ? 'Time left' : 'Elapsed typing'} value={timeDisplay} timer />
              <LiveMetric label="Words typed" value={typedWordCount} />
            </>
          ) : (
            <>
              <LiveMetric label="Net WPM" value={state === 'idle' || !alignment || !score.scored ? '—' : score.netWpm} />
              <LiveMetric label="Accuracy" value={state === 'idle' || !alignment ? '—' : `${score.accuracy}%`} />
              <LiveMetric label={timed ? 'Time' : 'Elapsed'} value={timeDisplay} timer />
              <LiveMetric label="Words" value={`${typedWordCount}/${scoredReferenceWords}`} />
            </>
          )}
        </div>
      )}

      {!isFinished && <section aria-label="Typing practice" className="relative sm:pt-2">
      {!canType ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface/40 px-6 py-14 text-center sm:py-20">
          <p className="text-sm text-muted-foreground">
            {mode === 'custom'
              ? 'Paste a passage to start.'
              : mode === 'dictation'
                ? 'Pick a dictation to start.'
                : 'No passage available.'}
          </p>
          {mode === 'custom' && (
            <Button
              onClick={() => openCustomEditor()}
              className="mt-4 gap-1.5"
            >
              <ClipboardPaste className="h-4 w-4" />
              Paste text
            </Button>
          )}
        </div>
      ) : (
        <div
          className={cn(
            'typing-surface glow-brand relative scroll-mt-20 flex cursor-text flex-col border px-3 py-3 sm:py-5 shadow-sm transition-colors sm:px-8 sm:py-6',
            isPublic
              ? 'rounded-3xl sm:min-h-[315px]'
              : 'rounded-3xl sm:min-h-[305px]',
            'border-border-strong/65 focus-within:border-ring/65 focus-within:ring-2 focus-within:ring-ring/25'
          )}
        >
          {isBlind ? (
            <BlindTypingDisplay
              typed={typed}
              state={state}
              compact={!isPublic}
            />
          ) : (
            <div
              ref={viewportRef}
              className={cn(
                'typing-line-window relative mx-auto w-full overflow-hidden',
                passageType
              )}
              style={{ '--desktop-typing-height': `${TYPING_VIEWPORT_HEIGHT_EM}em` } as React.CSSProperties}
            >
              <div className={cn(passageBase, 'relative')}>
                {liveChars.chars.map((char, index) => (
                <span
                  key={index}
                  ref={char.state === 'current' ? currentCharRef : null}
                  className={cn(
                    char.state === 'untyped' && 'text-muted-foreground',
                    char.state === 'correct' && 'text-typing-correct',
                    char.state === 'wrong' && 'text-typing-incorrect',
                    char.state === 'wrong' && /\S/.test(char.ch) && 'typing-wrong',
                    char.state === 'current' &&
                      'bg-brand/10 text-foreground underline decoration-ring decoration-2 typing-current'
                  )}
                >
                  {char.ch}
                </span>
              ))}
              {liveChars.extras && (
                <span className="rounded-sm bg-typing-incorrect/10 text-typing-incorrect line-through">
                  {liveChars.extras}
                </span>
              )}
              {state === 'running' && typed.length >= reference.length && (
                <span
                  ref={currentCharRef}
                  className={cn(
                    'relative ml-0.5 -mb-1 inline-block w-[2.5px] animate-pulse bg-brand align-middle',
                    isPublic ? 'h-7 sm:h-8' : 'h-6 sm:h-7'
                  )}
                />
              )}
              </div>
            </div>
          )}

          {inputLimitReached && <p role="status" className="mt-2 text-sm text-muted-foreground">
            Scoring limit reached. The last edit was not added. You can shorten your text or finish with what you have typed.
          </p>}
          <input
            ref={inputRef}
            type="text"
            value={compositionDraft ?? typed}
            onChange={handleInput}
            onCompositionStart={(event) => {
              composing.current = true;
              setCompositionDraft(event.currentTarget.value);
            }}
            onCompositionEnd={(event) => {
              const value = event.currentTarget.value;
              composing.current = false;
              compositionCommit.current = value;
              setCompositionDraft(null);
              if (value !== typed) commitTyped(value);
            }}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            disabled={isFinished || (mode === 'free' && passageLoading)}
            data-typing-input="true"
            className={cn(
              // A real, full-size input keeps mobile keyboards reliable.
              // It is transparent because the passage itself is the visual
              // surface; the caret is drawn by the passage spans.
              'absolute inset-0 z-10 h-full w-full cursor-text bg-transparent text-base text-transparent caret-transparent opacity-0 focus:outline-none',
              isFinished && 'pointer-events-none'
            )}
            aria-label="Typing input"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            inputMode="text"
            enterKeyHint="done"
          />
        </div>
      )}
      {mode === 'free' && !isBlind && state === 'idle' && (
        <details className="reference-preview" key={reference}>
          <summary>Preview passage <span>{referenceWords} words</span></summary>
          <p>{reference}</p>
        </details>
      )}
      {sessionExpired && !isFinished && typed && (
        <details className="panel p-4">
          <summary className="cursor-pointer text-sm font-medium">Copy your transcription</summary>
          <textarea readOnly value={typed} aria-label="Your unsaved transcription" className="field mt-2 min-h-28 font-mono" />
        </details>
      )}
      </section>}

      {!canType ? null : !isFinished ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {(state === 'idle' || !timed) && <p className="text-xs leading-relaxed text-muted-foreground sm:text-sm">
            {state === 'idle'
              ? timed ? 'Start typing to begin the countdown.' : 'Start typing when ready, or tap the passage to open your keyboard.'
              : mode === 'dictation' ? 'Finish and evaluate when ready, or press Enter.'
                : 'Finish the passage or choose Submit to see your score.'}
          </p>}

          <div className="flex flex-wrap gap-2 sm:shrink-0">
            {state === 'running' && <Button
              variant="ghost"
              size="sm"
              onClick={() => { if (mode === 'free' || confirmDiscard()) restart(); }}
              className="gap-1.5 text-muted-foreground"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restart
            </Button>}

            {mode === 'free' && state === 'idle' && (
              <Button
                variant="ghost"
                size="sm"
                onClick={newFreePassage}
                disabled={passageLoading}
                className="gap-1.5 text-muted-foreground"
              >
                New passage
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            )}

            {state === 'running' && typed.length > 0 && (
              <Button
                size="sm"
                onClick={manualSubmit}
                className="gap-1.5"
              >
                {mode === 'dictation' ? 'Finish and evaluate' : 'Submit'}
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      ) : null}

      {!isFinished && submitProblem && (
        <p role="status" className="text-sm text-destructive">{submitProblem}</p>
      )}

      {hasReference && isFinished && alignment && (
        <div ref={resultRef}>
          <CompletionPanel
            score={score}
            elapsedSec={elapsedSec}
            mode={mode}
            counted={isCounted}
            timed={timed}
            dictationTexts={mode === 'dictation' ? { typed, reference } : undefined}
            onRetry={restart}
            onNewFree={mode === 'free' ? newFreePassage : undefined}
            onNextCustom={mode === 'custom' && nextCustom ? () => selectCustom(nextCustom.id) : undefined}
          />
        </div>
      )}

      {isFinished && (!hasReference || !alignment) && (
        <div
          ref={resultRef}
          role="status"
          aria-live="polite"
          className="rounded-2xl border border-border/80 bg-surface/90 p-4 shadow-sm sm:p-6"
        >
          {(dictationScore.pending || alignmentPending) ? (
            <>
              <h2 className="text-base font-semibold text-foreground">
                {isCounted ? 'Attempt saved · preparing review…' : mode === 'dictation' ? 'Evaluating dictation…' : 'Scoring your attempt…'}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {isCounted ? 'Your score is available in Results.' : mode === 'dictation'
                  ? 'Keep this tab open. Your transcription stays here while we evaluate it.'
                  : 'Preparing your comparison.'}
              </p>
            </>
          ) : (
            <>
              <h2 className="text-base font-semibold text-foreground">
                {isCounted ? 'Attempt saved. The comparison could not open.' : 'Could not score this attempt'}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {dictationScore.error ?? (alignmentError === 'budget' ? 'This text exceeds the scoring budget.' : 'Could not calculate the passage review.')}
              </p>
              {mode === 'dictation' && !isCounted && typed && (
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm font-medium">Copy your transcription</summary>
                  <textarea readOnly value={typed} aria-label="Your unsaved transcription" className="field mt-2 min-h-28 font-mono" />
                </details>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                {alignmentError === 'worker' && <Button size="sm" onClick={retryAlignment}>Retry comparison</Button>}
                {!isCounted && alignmentError !== 'worker' && dictationScore.retryable && <Button
                  size="sm"
                  className="gap-1.5"
                  onClick={mode === 'dictation' ? dictationScore.retry : restart}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {mode === 'dictation' ? 'Retry evaluation' : 'Try again'}
                </Button>}
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  onClick={() => { if (confirmDiscard()) restart(); }}
                >
                  {dictationScore.revisionUnavailable ? 'Load current dictation' : 'Start over'}
                </Button>
              </div>
            </>
          )}
        </div>
      )}

      {showDictationPicker && (
        <DictationPicker selectedId={dictationId} onSelect={selectDictation} onClose={() => setShowDictationPicker(false)} />
      )}

      {showCustomDialog && (
        <CustomTextDialog
          customInput={customInput}
          setCustomInput={setCustomInput}
          customBlind={draftBlind}
          setCustomBlind={setDraftBlind}
          onClose={() => setShowCustomDialog(false)}
          onApply={applyCustom}
          applyLabel={customPassages.length === 0 || editingCustomId === customPassageId ? 'Start' : editingCustomId === null ? 'Add passage' : 'Save changes'}
          showBlindOption={customPassages.length === 0 || editingCustomId === customPassageId}
        />
      )}

      {blindConfirm && (
        <BlindConfirmDialog
          action={blindConfirm}
          running={state === 'running'}
          onCancel={() => setBlindConfirm(null)}
          onConfirm={() => applyBlindMode(blindConfirm === 'enable')}
        />
      )}
    </div>
  );
}

function ModeTab({
  active,
  onClick,
  icon: Icon,
  label,
  hint,
  compact = false,
  locked = false,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ElementType;
  label: string;
  hint?: string;
  compact?: boolean;
  locked?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={locked ? `${label}. Sign in to unlock.` : label}
      title={locked ? `Sign in to use ${label.toLowerCase()}` : undefined}
      className={cn(
        'transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 focus-visible:ring-offset-2',
        compact
          ? 'flex min-h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-center sm:flex-none sm:px-3.5'
          : 'flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left',
        active
          ? 'bg-brand text-brand-foreground'
          : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground'
      )}
    >
      <Icon
        className={cn('shrink-0', compact ? 'h-4 w-4' : 'h-3.5 w-3.5')}
        strokeWidth={1.5}
      />

      {compact ? (
        <>
          <span className="truncate text-[11px] font-semibold sm:text-sm">
            {label}
          </span>
          {locked && (
            <Lock
              className="hidden h-3 w-3 shrink-0 opacity-75 sm:block"
              strokeWidth={1.8}
              aria-hidden="true"
            />
          )}
        </>
      ) : (
        <div className="min-w-0">
          <p className="text-sm font-medium leading-tight">{label}</p>
          {hint && (
            <p
              className={cn(
                'truncate text-[11px]',
                active
                  ? 'text-brand-foreground/70'
                  : 'text-muted-foreground'
              )}
            >
              {hint}
            </p>
          )}
        </div>
      )}
    </button>
  );
}

function BlindTypingDisplay({
  typed,
  state,
  compact = false,
}: {
  typed: string;
  state: TestState;
  compact?: boolean;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = viewport.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [typed]);

  if (state === 'idle' && typed.length === 0) {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center text-center">
        <EyeOff
          className="mb-3 h-7 w-7 text-brand/60"
          strokeWidth={1.5}
        />
        <p className="text-base font-medium text-foreground">
          Reference hidden
        </p>
        <p className="mt-1 max-w-sm text-sm leading-relaxed text-muted-foreground">
          Type from memory or from your shorthand. Your characters appear here
          as you type — no live feedback. The full comparison opens when you
          submit.
        </p>
      </div>
    );
  }

  return (
    <div
      ref={viewport}
      className={cn(
        'mx-auto max-h-[min(48dvh,22rem)] w-full max-w-5xl flex-1 overflow-y-auto whitespace-pre-wrap break-words font-mono',
        compact
          ? 'text-xl leading-[1.8] sm:text-2xl sm:leading-[1.9] lg:text-[1.625rem]'
          : 'text-2xl leading-[2] sm:text-3xl sm:leading-[2.1]'
      )}
    >
      <span className="text-foreground">{typed}</span>
      {state === 'running' && (
        <span
          className={cn(
            'ml-0.5 -mb-1 inline-block w-[2.5px] animate-pulse bg-brand align-middle',
            compact ? 'h-6 sm:h-7' : 'h-7 sm:h-8'
          )}
        />
      )}
    </div>
  );
}

function LiveMetric({
  label,
  value,
  timer = false,
}: {
  label: string;
  value: string | number;
  timer?: boolean;
}) {
  return (
    <div className="min-w-0">
      <p className="truncate text-sm font-medium tracking-wide text-muted-foreground sm:text-xs">
        {label}
      </p>
      <p data-typing-clock={timer ? true : undefined} className={cn("truncate font-mono text-xl font-semibold tabular-nums sm:text-2xl", timer ? "text-brand" : "text-foreground")}>
        {value}
      </p>
    </div>
  );
}

function CustomTextDialog({
  customInput,
  setCustomInput,
  customBlind,
  setCustomBlind,
  onClose,
  onApply,
  applyLabel,
  showBlindOption,
}: {
  customInput: string;
  setCustomInput: (value: string) => void;
  customBlind: boolean;
  setCustomBlind: (value: boolean) => void;
  onClose: () => void;
  onApply: () => void;
  applyLabel: string;
  showBlindOption: boolean;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [clipboardNotice, setClipboardNotice] = useState('');
  const check = inspectCustomText(customInput);
  const cleaned = check.text;
  const wordCount = check.words;
  const canStart = check.ok;

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setCustomInput(text);
      setClipboardNotice(text ? 'Text pasted.' : 'The clipboard is empty.');
    } catch {
      setClipboardNotice('Clipboard access was unavailable. Paste into the text field directly.');
      textareaRef.current?.focus();
    }
  };

  return (
    <Modal title="Paste your own text" onClose={onClose} className="max-w-xl">
      <div className="p-4 sm:p-8">
        <div className="mb-3 flex items-start justify-between gap-2 sm:mb-6">
          <div>
            <h3 className="text-xl font-bold text-foreground">
              Paste your own text
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              English only. Line breaks and smart quotes are cleaned up so the
              score stays accurate.
            </p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <X className="size-4" aria-hidden />
          </Button>
        </div>

        <div className="mb-2 flex items-center justify-between gap-2">
          <label htmlFor="custom-passage-editor" className="text-xs font-medium text-muted-foreground">Your text</label>
          <Button type="button" variant="outline" size="sm" onClick={pasteFromClipboard} className="gap-2">
            <ClipboardPaste className="size-4" aria-hidden />
            Paste from clipboard
          </Button>
        </div>
        <p role="status" className="mb-2 text-xs text-muted-foreground empty:hidden">{clipboardNotice}</p>

        <textarea
          ref={textareaRef}
          id="custom-passage-editor"
          aria-describedby="custom-passage-length"
          value={customInput}
          onChange={(event) => setCustomInput(event.target.value)}
          placeholder="Paste or type English text (at least 10 words)…"
          rows={10}
          className="max-h-[32dvh] w-full resize-y overflow-auto rounded-2xl border border-border bg-background p-3 font-mono text-base sm:max-h-[42dvh] sm:p-5 text-foreground placeholder:text-muted-foreground focus:border-brand/40 focus:outline-none focus:ring-2 focus:ring-brand/20 transition-all"
        />

        <div id="custom-passage-length" className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {wordCount} {wordCount === 1 ? 'word' : 'words'} · min {MIN_CUSTOM_WORDS} ·{' '}
            {cleaned.length}/{MAX_CUSTOM_CHARS} chars
          </span>
          {check.tooLong && (
            <span className="text-destructive">
              Too long — trim to {MAX_CUSTOM_CHARS} characters
            </span>
          )}
        </div>

        {showBlindOption && <label className="mt-4 flex items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            checked={customBlind}
            onChange={(event) => setCustomBlind(event.target.checked)}
            className="h-4 w-4 rounded border-border bg-background accent-brand"
          />
          Hide reference while typing
        </label>}

        <div className="sticky bottom-0 mt-4 flex flex-wrap justify-end gap-2 border-t border-border bg-surface py-2 sm:mt-6 sm:pt-5">
          <Button variant="ghost" onClick={() => setCustomInput('')} disabled={!customInput}>Clear</Button>
          <Button variant="outline" onClick={onClose} className="rounded-full px-4 sm:px-6">
            Cancel
          </Button>
          <Button onClick={onApply} disabled={!canStart} className="rounded-full px-4 sm:px-6">
            {applyLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function BlindConfirmDialog({
  action,
  running,
  onCancel,
  onConfirm,
}: {
  action: 'enable' | 'disable';
  running: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const enabling = action === 'enable';

  return (
    <Modal labelledBy="blind-confirm-title" onClose={onCancel}>
      <div className="p-5 sm:p-6">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {enabling ? (
              <EyeOff className="h-4 w-4 text-brand" strokeWidth={1.5} />
            ) : (
              <Eye className="h-4 w-4 text-brand" strokeWidth={1.5} />
            )}
            <h3
              id="blind-confirm-title"
              className="text-xl font-bold text-foreground"
            >
              {enabling ? 'Enable blind mode?' : 'Turn off blind mode?'}
            </h3>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onCancel} aria-label="Close">
            <X className="size-4" aria-hidden />
          </Button>
        </div>

        <p className="text-sm text-muted-foreground">
          {enabling
            ? 'The passage will be hidden while you type.'
            : 'The passage will be visible while you type.'}
        </p>
        {running && <p className="mt-3 rounded-2xl border border-warning/25 bg-warning/[0.05] px-3 py-2 text-xs text-foreground">
          This restarts your active attempt.
        </p>}

        <div className="sticky bottom-0 mt-4 flex flex-wrap justify-end gap-2 border-t border-border bg-surface py-2 sm:mt-6 sm:pt-5">
          <Button
            variant="outline"
            onClick={onCancel}

          >
            Cancel
          </Button>
          <Button onClick={onConfirm}>
            {enabling ? 'Enable blind mode' : 'Show the passage'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
