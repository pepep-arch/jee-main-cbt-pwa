import type { ExamFontScale } from '../types/exam';

const FONT_SCALE_KEY = 'jee_cbt_font_scale_v1';
const SHORTCUTS_ENABLED_KEY = 'jee_cbt_shortcuts_enabled_v1';

export function loadKeyboardShortcutsEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SHORTCUTS_ENABLED_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function saveKeyboardShortcutsEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SHORTCUTS_ENABLED_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export const FONT_SCALE_ORDER: ExamFontScale[] = ['sm', 'md', 'lg', 'xl'];

export const FONT_SCALE_META: Record<
  ExamFontScale,
  { label: string; stemClass: string; optionClass: string; passageClass: string }
> = {
  sm: {
    label: '90%',
    stemClass: 'text-[14px] xl:text-[14.5px] leading-[1.55]',
    optionClass: 'text-[13px] xl:text-[13.5px] leading-[1.5]',
    passageClass: 'text-[13px] leading-[1.55]',
  },
  md: {
    label: '100%',
    stemClass: 'text-[15.5px] md:text-[15px] xl:text-[16px] leading-[1.55] xl:leading-relaxed',
    optionClass: 'text-[14.5px] md:text-[14px] xl:text-[15px] leading-[1.5] xl:leading-[1.55]',
    passageClass: 'text-[13.5px] xl:text-[14px] leading-[1.55]',
  },
  lg: {
    label: '115%',
    stemClass: 'text-[17px] md:text-[17.5px] xl:text-[18.5px] leading-[1.55]',
    optionClass: 'text-[15.5px] md:text-[16px] xl:text-[16.5px] leading-[1.55]',
    passageClass: 'text-[15px] xl:text-[15.5px] leading-[1.55]',
  },
  xl: {
    label: '130%',
    stemClass: 'text-[19px] md:text-[20px] xl:text-[21px] leading-[1.55]',
    optionClass: 'text-[17px] md:text-[17.5px] xl:text-[18.5px] leading-[1.55]',
    passageClass: 'text-[16.5px] xl:text-[17px] leading-[1.55]',
  },
};

export function loadExamFontScale(): ExamFontScale {
  if (typeof window === 'undefined') return 'md';
  try {
    const raw = window.localStorage.getItem(FONT_SCALE_KEY);
    if (raw === 'sm' || raw === 'md' || raw === 'lg' || raw === 'xl') {
      return raw;
    }
    return 'md';
  } catch {
    return 'md';
  }
}

export function saveExamFontScale(scale: ExamFontScale): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FONT_SCALE_KEY, scale);
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function stepExamFontScale(
  current: ExamFontScale,
  delta: -1 | 1
): ExamFontScale {
  const idx = FONT_SCALE_ORDER.indexOf(current);
  const safeIdx = idx === -1 ? 1 : idx;
  const nextIdx = Math.max(0, Math.min(FONT_SCALE_ORDER.length - 1, safeIdx + delta));
  return FONT_SCALE_ORDER[nextIdx];
}

export interface ShortcutResolutionInput {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  targetTag?: string;
  isContentEditable?: boolean;
  modalOpen?: boolean;
  questionType?: 'MCQ' | 'MSQ' | 'NUMERICAL' | 'TEXT';
  optionCount?: number;
  calculatorEnabled?: boolean;
}

export type ResolvedExamShortcut =
  | { action: 'SELECT_OPTION_INDEX'; index: number }
  | { action: 'SAVE_AND_NEXT' }
  | { action: 'PREVIOUS' }
  | { action: 'MARK_AND_NEXT' }
  | { action: 'CLEAR' }
  | { action: 'TOGGLE_CALCULATOR' }
  | { action: 'TOGGLE_HELP' }
  | null;

/**
 * Pure keyboard shortcut resolver for ExamInterface.
 * Never hijacks keystrokes inside form fields or when browser modifiers are pressed.
 */
export function resolveExamShortcut(input: ShortcutResolutionInput): ResolvedExamShortcut {
  if (input.ctrlKey || input.metaKey || input.altKey) return null;
  const tag = (input.targetTag ?? '').toUpperCase();
  const isTypingTarget =
    input.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

  if (input.key === '?' && !isTypingTarget) {
    return { action: 'TOGGLE_HELP' };
  }
  if (input.modalOpen || isTypingTarget) return null;

  const lower = input.key.toLowerCase();

  if (lower === 'arrowright' || lower === 'n') {
    return { action: 'SAVE_AND_NEXT' };
  }
  if (lower === 'arrowleft' || lower === 'p') {
    return { action: 'PREVIOUS' };
  }
  if (lower === 'm') {
    return { action: 'MARK_AND_NEXT' };
  }
  if (lower === 'c') {
    return { action: 'CLEAR' };
  }
  if (lower === 'k' && input.calculatorEnabled) {
    return { action: 'TOGGLE_CALCULATOR' };
  }

  const maxOpts = input.optionCount ?? 0;
  if ((input.questionType === 'MCQ' || input.questionType === 'MSQ') && maxOpts > 0) {
    if (/^[1-9]$/.test(lower)) {
      const idx = Number(lower) - 1;
      if (idx >= 0 && idx < maxOpts) {
        return { action: 'SELECT_OPTION_INDEX', index: idx };
      }
    }
    const letterIdx = 'abcdef'.indexOf(lower);
    if (letterIdx >= 0 && letterIdx < maxOpts) {
      return { action: 'SELECT_OPTION_INDEX', index: letterIdx };
    }
  }

  return null;
}
