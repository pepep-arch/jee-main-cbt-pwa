import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Folder,
  MoreVertical,
  Palette,
  Pencil,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { CustomFolder, CustomFolderItem, FolderColorKey, TestPaper } from '../types/exam';
import {
  FOLDER_COLOR_KEYS,
  FOLDER_COLOR_META,
  buildCustomFolderPracticePaper,
  countDistinctChaptersInFolder,
  countSavedQuestionsAcrossFolders,
} from '../utils/customFolders';
import { MathContent } from './MathContent';

interface CustomFoldersViewProps {
  folders: CustomFolder[];
  onBackToProfile: () => void;
  onCreateFolder: (params: { name: string; color: FolderColorKey }) => Promise<CustomFolder>;
  onUpdateFolder: (folder: CustomFolder) => Promise<void>;
  onDeleteFolder: (folderId: string) => Promise<void>;
  onRemoveItemFromFolder: (folderId: string, metaId: string) => Promise<void>;
  onLaunchPractice: (paper: TestPaper) => void;
}

export const CustomFoldersView: React.FC<CustomFoldersViewProps> = ({
  folders,
  onBackToProfile,
  onCreateFolder,
  onUpdateFolder,
  onDeleteFolder,
  onRemoveItemFromFolder,
  onLaunchPractice,
}) => {
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftColor, setDraftColor] = useState<FolderColorKey>('indigo');
  const [createBusy, setCreateBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [menuFolderId, setMenuFolderId] = useState<string | null>(null);
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [colorPickerFolderId, setColorPickerFolderId] = useState<string | null>(null);
  const [confirmDeleteFolderId, setConfirmDeleteFolderId] = useState<string | null>(null);

  const [expandedSolutions, setExpandedSolutions] = useState<Set<string>>(new Set());
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setMenuFolderId(null);
      }
    };
    if (menuFolderId) {
      document.addEventListener('mousedown', onDocClick);
      return () => document.removeEventListener('mousedown', onDocClick);
    }
  }, [menuFolderId]);

  const totalSavedQuestions = useMemo(
    () => countSavedQuestionsAcrossFolders(folders),
    [folders]
  );

  const activeFolder = useMemo(
    () => (selectedFolderId ? folders.find((f) => f.folderId === selectedFolderId) ?? null : null),
    [folders, selectedFolderId]
  );

  useEffect(() => {
    if (selectedFolderId && !activeFolder) {
      setSelectedFolderId(null);
    }
  }, [activeFolder, selectedFolderId]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draftName.trim();
    if (!clean) {
      setActionError('Enter a folder name.');
      return;
    }
    setActionError(null);
    setCreateBusy(true);
    try {
      await onCreateFolder({ name: clean, color: draftColor });
      setDraftName('');
      setDraftColor('indigo');
      setCreateOpen(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not create folder.');
    } finally {
      setCreateBusy(false);
    }
  };

  const handleRenameSubmit = async (folder: CustomFolder) => {
    const clean = renameDraft.trim();
    if (!clean) {
      setActionError('Folder name cannot be empty.');
      return;
    }
    setActionError(null);
    try {
      await onUpdateFolder({ ...folder, name: clean.slice(0, 80), updatedAt: Date.now() });
      setRenamingFolderId(null);
      setRenameDraft('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not rename folder.');
    }
  };

  const handleChangeColor = async (folder: CustomFolder, color: FolderColorKey) => {
    setActionError(null);
    try {
      await onUpdateFolder({ ...folder, color, updatedAt: Date.now() });
      setColorPickerFolderId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not update folder color.');
    }
  };

  const handlePracticeFolder = (folder: CustomFolder) => {
    setActionError(null);
    try {
      const paper = buildCustomFolderPracticePaper(folder);
      onLaunchPractice(paper);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'No practiceable questions found in this folder yet.'
      );
    }
  };

  const toggleSolution = (metaId: string) => {
    setExpandedSolutions((prev) => {
      const next = new Set(prev);
      if (next.has(metaId)) next.delete(metaId);
      else next.add(metaId);
      return next;
    });
  };

  // Folder Detail View
  if (activeFolder) {
    const style = FOLDER_COLOR_META[activeFolder.color] ?? FOLDER_COLOR_META.indigo;
    const chapterCount = countDistinctChaptersInFolder(activeFolder);

    return (
      <div className="space-y-4 ui-fade-in">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setSelectedFolderId(null);
                setActionError(null);
              }}
              className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full border border-[#E8E6E0] bg-white px-3.5 text-xs font-semibold text-[#111827] shadow-2xs transition-colors hover:bg-[#FAFAF8]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Files
            </button>
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${style.softBg} ${style.iconText}`}
              >
                <Folder className="h-4.5 w-4.5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h1 className="truncate font-display text-xl font-bold tracking-tight text-[#111827]">
                  {activeFolder.name}
                </h1>
                <p className="font-mono text-xs text-[#6B7280] tabular-nums">
                  {activeFolder.items.length} {activeFolder.items.length === 1 ? 'Q' : 'Qs'} ·{' '}
                  {chapterCount} {chapterCount === 1 ? 'chapter' : 'chapters'}
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={activeFolder.items.length === 0}
            onClick={() => handlePracticeFolder(activeFolder)}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full bg-[#4F46E5] px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338CA] disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            Practice All ({activeFolder.items.length})
          </button>
        </div>

        {actionError && (
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
            <span>{actionError}</span>
            <button type="button" onClick={() => setActionError(null)} aria-label="Dismiss error">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {activeFolder.items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#D6D3CB] bg-[#FAFAF8] px-5 py-10 text-center">
            <p className="text-sm font-semibold text-[#111827]">This folder is empty</p>
            <p className="mt-1.5 font-mono text-xs text-[#6B7280]">
              Tip: Long-press any question in Review or Mistakes to add it to this folder.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {activeFolder.items.map((item: CustomFolderItem) => {
              const snap = item.questionSnapshot;
              const isOpen = expandedSolutions.has(item.metaId);
              const options = snap?.options ?? [];
              const correctKey =
                snap?.correctAnswer !== undefined ? String(snap.correctAnswer).trim() : '';

              return (
                <article
                  key={item.metaId}
                  className="cv-auto-card rounded-2xl border border-[#E8E6E0] bg-white p-4 shadow-2xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#EFECE6] pb-2.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-sm font-bold text-[#111827] tabular-nums">
                          Q.{item.questionNumber}
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${style.badgeBg} ${style.badgeText}`}>
                          {item.subject}
                        </span>
                        <span className="rounded-full bg-[#F5F4F0] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#6B7280]">
                          {item.sourceKind === 'offline' ? 'Offline' : 'CBT'}
                        </span>
                      </div>
                      <p className="mt-1 truncate font-mono text-[11px] text-[#6B7280]">
                        {item.sourceTitle}
                        {item.chapter ? ` · ${item.chapter}` : ''}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => void onRemoveItemFromFolder(activeFolder.folderId, item.metaId)}
                      className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-full border border-[#E8E6E0] bg-white px-2.5 text-[11px] font-semibold text-[#6B7280] transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      Remove
                    </button>
                  </div>

                  {/* Question Stem */}
                  <div className="mt-3 min-w-0 text-sm text-[#111827]">
                    {snap?.text ? (
                      <MathContent html={snap.text} className="min-w-0 text-sm" />
                    ) : (
                      <p className="font-mono text-xs italic text-[#6B7280]">
                        Question snapshot not available — open its original test to view full content.
                      </p>
                    )}
                  </div>

                  {/* Options */}
                  {options.length > 0 && (
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {options.map((opt, idx) => {
                        const label = (opt.label || opt.id || String.fromCharCode(65 + idx)).trim();
                        const keyTokens = correctKey
                          .split(',')
                          .map((t) => t.trim().toUpperCase())
                          .filter(Boolean);
                        const isKey =
                          keyTokens.includes(label.toUpperCase()) ||
                          (Boolean(opt.id) && keyTokens.includes((opt.id ?? '').trim().toUpperCase()));
                        return (
                          <div
                            key={`${label}-${idx}`}
                            className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
                              isKey
                                ? 'border-emerald-300 bg-emerald-50/70'
                                : 'border-[#E8E6E0] bg-[#FAFAF8]'
                            }`}
                          >
                            <span
                              className={`font-mono font-bold ${
                                isKey ? 'text-[#059669]' : 'text-[#4B5563]'
                              }`}
                            >
                              {label}.
                            </span>
                            <div className="min-w-0 flex-1">
                              <MathContent html={opt.text} className="min-w-0 text-xs" />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Footer / Key + Solution toggle */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="font-mono text-xs text-[#6B7280]">
                      Key:{' '}
                      <strong className="text-[#059669]">{correctKey || '—'}</strong>
                    </span>
                    {snap?.solution && snap.solution.trim() && (
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => toggleSolution(item.metaId)}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-[#E8E6E0] bg-white px-3 text-xs font-semibold text-[#4F46E5] transition-colors hover:bg-[#EEF2FF]"
                      >
                        Solution
                        {isOpen ? (
                          <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    )}
                  </div>

                  {isOpen && snap?.solution && (
                    <div className="mt-3 rounded-xl border border-[#E8E6E0] bg-[#F5F4F0]/70 p-3">
                      <MathContent html={snap.solution} className="min-w-0 text-xs sm:text-sm" />
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // Folder List View (matches reference screenshot 2)
  return (
    <div className="space-y-4 ui-fade-in">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBackToProfile}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full border border-[#E8E6E0] bg-white px-3.5 text-xs font-semibold text-[#111827] shadow-2xs transition-colors hover:bg-[#FAFAF8]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Profile
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#111827] leading-tight">
              Files
            </h1>
            <p className="font-mono text-xs text-[#6B7280] tabular-nums">
              {folders.length} {folders.length === 1 ? 'folder' : 'folders'} · {totalSavedQuestions}{' '}
              {totalSavedQuestions === 1 ? 'question' : 'questions'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setCreateOpen((v) => !v);
            setActionError(null);
          }}
          className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full bg-[#4F46E5] px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338CA]"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          New Folder
        </button>
      </div>

      {/* Inline Create Form */}
      {createOpen && (
        <form
          onSubmit={(e) => void handleCreateSubmit(e)}
          className="space-y-3 rounded-2xl border border-[#E8E6E0] bg-white p-4 shadow-2xs"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold text-[#111827]">Create Folder</p>
            <button
              type="button"
              onClick={() => {
                setCreateOpen(false);
                setDraftName('');
                setActionError(null);
              }}
              aria-label="Close create folder form"
              className="rounded-full p-1 text-[#6B7280] hover:bg-[#F5F4F0]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <input
            type="text"
            autoFocus
            maxLength={80}
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            placeholder="Folder name (e.g. Must-Revise Maths)"
            className="w-full rounded-xl border border-[#E8E6E0] bg-[#F5F4F0]/50 px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#4F46E5] focus:bg-white focus:outline-none"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5" role="radiogroup" aria-label="Folder color">
              {FOLDER_COLOR_KEYS.map((key) => {
                const style = FOLDER_COLOR_META[key];
                const active = draftColor === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={style.label}
                    onClick={() => setDraftColor(key)}
                    className={`h-6 w-6 rounded-full ${style.dot} transition-transform ${
                      active ? 'scale-110 ring-2 ring-offset-2 ' + style.ring : 'opacity-75 hover:opacity-100'
                    }`}
                  />
                );
              })}
            </div>
            <button
              type="submit"
              disabled={createBusy || !draftName.trim()}
              className="min-h-[36px] rounded-full bg-[#4F46E5] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#4338CA] disabled:opacity-50"
            >
              {createBusy ? 'Creating...' : 'Create Folder'}
            </button>
          </div>
        </form>
      )}

      {actionError && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} aria-label="Dismiss error">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Folder Cards */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3" ref={menuContainerRef}>
        {folders.map((folder) => {
          const style = FOLDER_COLOR_META[folder.color] ?? FOLDER_COLOR_META.indigo;
          const chapterCount = countDistinctChaptersInFolder(folder);
          const isRenaming = renamingFolderId === folder.folderId;
          const isPickingColor = colorPickerFolderId === folder.folderId;
          const isConfirmingDelete = confirmDeleteFolderId === folder.folderId;
          const isMenuOpen = menuFolderId === folder.folderId;

          return (
            <div
              key={folder.folderId}
              className="relative rounded-2xl border border-[#E8E6E0] bg-white p-4 shadow-2xs transition-colors hover:border-[#D6D3CB]"
            >
              <div className="flex items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => setSelectedFolderId(folder.folderId)}
                  className="flex min-w-0 flex-1 items-center gap-3.5 text-left"
                >
                  <span
                    className={`inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${style.softBg} ${style.iconText}`}
                  >
                    <Folder className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-display text-base font-bold text-[#111827]">
                      {folder.name}
                    </p>
                    <p className="mt-0.5 font-mono text-xs text-[#6B7280] tabular-nums">
                      {folder.items.length} {folder.items.length === 1 ? 'Q' : 'Qs'} · {chapterCount}{' '}
                      {chapterCount === 1 ? 'chapter' : 'chapters'}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={folder.items.length === 0}
                  onClick={() => handlePracticeFolder(folder)}
                  className="inline-flex min-h-[34px] shrink-0 items-center rounded-full border border-[#C7D2FE] bg-white px-3.5 text-xs font-semibold text-[#4F46E5] transition-colors hover:bg-[#EEF2FF] disabled:border-[#E8E6E0] disabled:text-[#9CA3AF] disabled:hover:bg-white"
                >
                  Practice
                </button>

                <button
                  type="button"
                  aria-label={`Folder options for ${folder.name}`}
                  aria-expanded={isMenuOpen}
                  onClick={() => {
                    setMenuFolderId(isMenuOpen ? null : folder.folderId);
                    setConfirmDeleteFolderId(null);
                  }}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#6B7280] transition-colors hover:bg-[#F5F4F0] hover:text-[#111827]"
                >
                  <MoreVertical className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {/* Three-dot popover menu */}
              {isMenuOpen && (
                <div className="absolute right-4 top-14 z-20 w-44 overflow-hidden rounded-2xl border border-[#E8E6E0] bg-white py-1 shadow-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuFolderId(null);
                      setRenamingFolderId(folder.folderId);
                      setRenameDraft(folder.name);
                      setColorPickerFolderId(null);
                      setConfirmDeleteFolderId(null);
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-[#111827] hover:bg-[#F5F4F0]"
                  >
                    <Pencil className="h-3.5 w-3.5 text-[#6B7280]" aria-hidden="true" />
                    Rename
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuFolderId(null);
                      setColorPickerFolderId(folder.folderId);
                      setRenamingFolderId(null);
                      setConfirmDeleteFolderId(null);
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-[#111827] hover:bg-[#F5F4F0]"
                  >
                    <Palette className="h-3.5 w-3.5 text-[#6B7280]" aria-hidden="true" />
                    Change Color
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuFolderId(null);
                      setConfirmDeleteFolderId(folder.folderId);
                      setRenamingFolderId(null);
                      setColorPickerFolderId(null);
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-[#DC2626] hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Delete
                  </button>
                </div>
              )}

              {/* Inline Rename */}
              {isRenaming && (
                <div className="mt-3 flex items-center gap-2 border-t border-[#EFECE6] pt-3">
                  <input
                    type="text"
                    autoFocus
                    maxLength={80}
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleRenameSubmit(folder);
                      } else if (e.key === 'Escape') {
                        setRenamingFolderId(null);
                      }
                    }}
                    className="min-w-0 flex-1 rounded-xl border border-[#E8E6E0] bg-[#F5F4F0]/50 px-3 py-1.5 text-sm text-[#111827] focus:border-[#4F46E5] focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleRenameSubmit(folder)}
                    className="rounded-full bg-[#4F46E5] px-3.5 py-1.5 text-xs font-semibold text-white"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setRenamingFolderId(null)}
                    className="rounded-full px-2.5 py-1.5 text-xs font-semibold text-[#6B7280] hover:bg-[#F5F4F0]"
                  >
                    Cancel
                  </button>
                </div>
              )}

              {/* Inline Color Picker */}
              {isPickingColor && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE6] pt-3">
                  <div className="flex items-center gap-2.5">
                    {FOLDER_COLOR_KEYS.map((colorKey) => {
                      const c = FOLDER_COLOR_META[colorKey];
                      const active = folder.color === colorKey;
                      return (
                        <button
                          key={colorKey}
                          type="button"
                          aria-label={`Set color to ${c.label}`}
                          onClick={() => void handleChangeColor(folder, colorKey)}
                          className={`h-6 w-6 rounded-full ${c.dot} ${
                            active ? 'scale-110 ring-2 ring-offset-2 ' + c.ring : 'opacity-80 hover:opacity-100'
                          }`}
                        />
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => setColorPickerFolderId(null)}
                    className="text-xs font-semibold text-[#6B7280] hover:text-[#111827]"
                  >
                    Done
                  </button>
                </div>
              )}

              {/* Inline Delete Confirmation */}
              {isConfirmingDelete && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2">
                  <p className="text-xs font-medium text-red-800">
                    Delete “{folder.name}”? Questions stay in your tests.
                  </p>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteFolderId(null)}
                      className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-[#4B5563]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteFolderId(null);
                        void onDeleteFolder(folder.folderId);
                      }}
                      className="rounded-full bg-[#DC2626] px-3 py-1 text-xs font-semibold text-white"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Dashed Helper Card */}
      <div className="rounded-2xl border border-dashed border-[#D6D3CB] bg-[#FAFAF8] px-5 py-6 text-center">
        <p className="font-mono text-xs leading-relaxed text-[#6B7280]">
          Tip: Long-press any question in Review or Mistakes to add it to a folder.
        </p>
      </div>
    </div>
  );
};
