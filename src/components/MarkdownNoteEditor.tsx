import React, { useMemo, useRef, useState } from 'react';
import {
  Bold,
  Code,
  Eye,
  Heading3,
  Italic,
  List,
  ListOrdered,
  Pencil,
  Quote,
  Sigma,
} from 'lucide-react';
import { renderMathHtml } from '../utils/mathRenderer';
import {
  type NoteFormatAction,
  applyMarkdownFormat,
  markdownToSafeHtml,
} from '../utils/studyNotes';

interface MarkdownNoteViewProps {
  note: string;
  className?: string;
}

/**
 * Safely renders a private Markdown + inline LaTeX study note using
 * HTML-escaped markdown conversion followed by KaTeX + DOMPurify sanitization.
 */
export const MarkdownNoteView: React.FC<MarkdownNoteViewProps> = React.memo(
  ({ note, className = '' }) => {
    const html = useMemo(() => {
      const mdHtml = markdownToSafeHtml(note);
      if (!mdHtml) return '';
      return renderMathHtml(mdHtml);
    }, [note]);

    if (!html) return null;

    return (
      <div
        className={`study-note-markdown space-y-1.5 text-xs leading-relaxed text-[#78350F] break-words ${className}`}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }
);

MarkdownNoteView.displayName = 'MarkdownNoteView';

interface MarkdownNoteEditorProps {
  value: string;
  onChange: (next: string) => void;
  onSave: () => void | Promise<void>;
  onCancel?: () => void;
  placeholder?: string;
  ariaLabel: string;
  saving?: boolean;
  saveLabel?: string;
  rows?: number;
}

const TOOLBAR_ACTIONS: Array<{
  action: NoteFormatAction;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { action: 'bold', label: 'Bold', icon: Bold },
  { action: 'italic', label: 'Italic', icon: Italic },
  { action: 'heading', label: 'Heading', icon: Heading3 },
  { action: 'bullet', label: 'Bullet list', icon: List },
  { action: 'numbered', label: 'Numbered list', icon: ListOrdered },
  { action: 'quote', label: 'Callout quote', icon: Quote },
  { action: 'code', label: 'Inline code', icon: Code },
  { action: 'math', label: 'Math formula ($...$)', icon: Sigma },
];

export const MarkdownNoteEditor: React.FC<MarkdownNoteEditorProps> = ({
  value,
  onChange,
  onSave,
  onCancel,
  placeholder = 'Add private study notes (supports **bold**, *italic*, lists, `code`, and $LaTeX$)...',
  ariaLabel,
  saving = false,
  saveLabel = 'Save Note',
  rows = 3,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<'write' | 'preview'>('write');

  const handleFormat = (action: NoteFormatAction) => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const { nextValue, nextStart, nextEnd } = applyMarkdownFormat(value, start, end, action);
    onChange(nextValue);
    setMode('write');
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(nextStart, nextEnd);
      }
    });
  };

  return (
    <div className="rounded-2xl border border-[#DCE5F2] bg-white overflow-hidden">
      {/* Compact Formatting Toolbar + Write/Preview Switch */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EEF2F8] bg-[#F8FAFC] px-2.5 py-1.5">
        <div className="flex flex-wrap items-center gap-0.5" role="toolbar" aria-label="Note formatting">
          {TOOLBAR_ACTIONS.map(({ action, label, icon: Icon }) => (
            <button
              key={action}
              type="button"
              title={label}
              aria-label={label}
              onClick={() => handleFormat(action)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#475569] transition-colors hover:bg-[#E2E8F0] hover:text-[#0F172A]"
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ))}
        </div>

        <div className="inline-flex items-center rounded-lg bg-[#E2E8F0]/70 p-0.5">
          <button
            type="button"
            aria-pressed={mode === 'write'}
            onClick={() => setMode('write')}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
              mode === 'write'
                ? 'bg-white text-[#1E3A8A] shadow-2xs'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <Pencil className="h-3 w-3" aria-hidden="true" />
            Write
          </button>
          <button
            type="button"
            aria-pressed={mode === 'preview'}
            onClick={() => setMode('preview')}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
              mode === 'preview'
                ? 'bg-white text-[#1E3A8A] shadow-2xs'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <Eye className="h-3 w-3" aria-hidden="true" />
            Preview
          </button>
        </div>
      </div>

      {/* Write or Preview Body */}
      <div className="p-2.5">
        {mode === 'write' ? (
          <textarea
            ref={textareaRef}
            rows={rows}
            maxLength={3000}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onFocus={(e) => {
              const target = e.currentTarget;
              window.setTimeout(() => {
                target.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }, 120);
            }}
            placeholder={placeholder}
            aria-label={ariaLabel}
            className="w-full resize-y rounded-xl border border-transparent bg-transparent px-1.5 py-1 text-base sm:text-xs leading-relaxed text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none"
          />
        ) : (
          <div className="min-h-[72px] rounded-xl bg-[#FFFBEB] px-3 py-2.5">
            {value.trim() ? (
              <MarkdownNoteView note={value} />
            ) : (
              <p className="text-xs italic text-[#92400E]/70">Nothing to preview yet.</p>
            )}
          </div>
        )}
      </div>

      {/* Actions Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EEF2F8] bg-[#F8FAFC]/70 px-3 py-2">
        <span className="text-[10px] font-medium text-[#64748B]">
          Markdown &amp; LaTeX supported · Private to you
        </span>
        <div className="flex items-center gap-1.5">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-xl border border-[#DCE5F2] bg-white px-3 py-1.5 text-xs font-semibold text-[#475569] hover:bg-[#F8FAFC]"
            >
              Cancel
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => void onSave()}
            className="rounded-xl bg-[#2563EB] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-60"
          >
            {saving ? 'Saving...' : saveLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
