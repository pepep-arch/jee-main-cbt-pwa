import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Folder, Plus, X } from 'lucide-react';
import type { CustomFolder, CustomFolderItem, FolderColorKey } from '../types/exam';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { registerOverlayBackHandler } from '../utils/historyNav';
import {
  FOLDER_COLOR_KEYS,
  FOLDER_COLOR_META,
  getFolderIdsContainingMeta,
} from '../utils/customFolders';

interface AddToFolderSheetProps {
  item: CustomFolderItem;
  folders: CustomFolder[];
  onCreateFolder: (params: { name: string; color: FolderColorKey }) => Promise<CustomFolder>;
  onSaveMembership: (item: CustomFolderItem, selectedFolderIds: string[]) => Promise<void>;
  onClose: () => void;
}

export const AddToFolderSheet: React.FC<AddToFolderSheetProps> = ({
  item,
  folders,
  onCreateFolder,
  onSaveMembership,
  onClose,
}) => {
  useBodyScrollLock(true);

  const initialSelected = useMemo(
    () => getFolderIdsContainingMeta(folders, item.metaId),
    // Initialize strictly when the target question changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [item.metaId]
  );

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(initialSelected));
  const [creating, setCreating] = useState(folders.length === 0);
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState<FolderColorKey>('indigo');
  const [createBusy, setCreateBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedIds(new Set(getFolderIdsContainingMeta(folders, item.metaId)));
    setCreating(folders.length === 0);
    setNewName('');
    setNewColor('indigo');
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.metaId]);

  const saveBusyRef = React.useRef(saveBusy);
  const createBusyRef = React.useRef(createBusy);
  const onCloseRef = React.useRef(onClose);
  saveBusyRef.current = saveBusy;
  createBusyRef.current = createBusy;
  onCloseRef.current = onClose;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saveBusyRef.current && !createBusyRef.current) {
        e.preventDefault();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const unregister = registerOverlayBackHandler('add-to-folder-sheet', () => {
      if (!saveBusyRef.current && !createBusyRef.current) onCloseRef.current();
    });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unregister();
    };
  }, []);

  const toggleFolder = (folderId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const handleCreateInline = async () => {
    const clean = newName.trim();
    if (!clean) {
      setError('Enter a folder name.');
      return;
    }
    setError(null);
    setCreateBusy(true);
    try {
      const created = await onCreateFolder({ name: clean, color: newColor });
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.add(created.folderId);
        return next;
      });
      setNewName('');
      setNewColor('indigo');
      setCreating(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create folder.');
    } finally {
      setCreateBusy(false);
    }
  };

  const handleSave = async () => {
    setError(null);
    setSaveBusy(true);
    try {
      await onSaveMembership(item, Array.from(selectedIds));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save folder changes.');
    } finally {
      setSaveBusy(false);
    }
  };

  const subtitleParts = [item.subject, item.chapter].filter(Boolean);

  const sheet = (
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/40 backdrop-blur-[1.5px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Add Q.${item.questionNumber} to Folder`}
      onClick={() => {
        if (!saveBusy && !createBusy) onClose();
      }}
    >
      <div
        className="flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-[#E8E6E0] bg-white shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag Handle */}
        <div className="flex shrink-0 justify-center pt-2.5 pb-1 sm:hidden" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-[#D6D3CB]" />
        </div>

        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 px-5 pt-2 pb-3 sm:pt-4">
          <div className="min-w-0">
            <h2 className="truncate font-display text-lg font-bold tracking-tight text-[#111827]">
              Add Q.{item.questionNumber} to Folder
            </h2>
            <p className="mt-0.5 truncate font-mono text-xs text-[#6B7280]">
              {subtitleParts.join(' · ') || item.sourceTitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saveBusy || createBusy}
            aria-label="Close Add to Folder sheet"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#4B5563] transition-colors hover:bg-[#F5F4F0] disabled:opacity-50"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Folder List */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-3">
          {folders.length === 0 && !creating ? (
            <div className="rounded-2xl border border-dashed border-[#D6D3CB] bg-[#FAFAF8] px-4 py-6 text-center">
              <p className="text-sm font-medium text-[#374151]">No folders yet</p>
              <p className="mt-1 font-mono text-xs text-[#6B7280]">
                Create your first folder below to organize questions.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#EFECE6]">
              {folders.map((folder) => {
                const checked = selectedIds.has(folder.folderId);
                const style = FOLDER_COLOR_META[folder.color] ?? FOLDER_COLOR_META.indigo;
                const count = folder.items.length;
                return (
                  <button
                    key={folder.folderId}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => toggleFolder(folder.folderId)}
                    className="flex min-h-[52px] w-full items-center gap-3 py-2.5 text-left transition-colors hover:bg-[#FAFAF8] active:bg-[#F5F4F0]"
                  >
                    <span
                      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                        checked
                          ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                          : 'border-[#D1D5DB] bg-white text-transparent'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5 stroke-[2.5]" aria-hidden="true" />
                    </span>
                    <Folder className={`h-4.5 w-4.5 shrink-0 ${style.iconText}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-[#111827]">
                      {folder.name}
                    </span>
                    <span className="shrink-0 font-mono text-xs text-[#6B7280] tabular-nums">
                      {count} {count === 1 ? 'Q' : 'Qs'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Inline + New Folder */}
          <div className="mt-1 border-t border-[#EFECE6] pt-2">
            {!creating ? (
              <button
                type="button"
                onClick={() => {
                  setCreating(true);
                  setError(null);
                }}
                className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-1 text-left text-sm font-semibold text-[#4F46E5] transition-colors hover:bg-[#EEF2FF]/60"
              >
                <Plus className="h-4.5 w-4.5" aria-hidden="true" />
                <span>New Folder</span>
              </button>
            ) : (
              <div className="mt-1 space-y-2.5 rounded-2xl border border-[#E8E6E0] bg-[#F5F4F0]/70 p-3">
                <input
                  type="text"
                  autoFocus
                  value={newName}
                  maxLength={80}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleCreateInline();
                    }
                  }}
                  placeholder="Folder name (e.g. Must-Revise Maths)"
                  className="w-full rounded-xl border border-[#E8E6E0] bg-white px-3 py-2 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#4F46E5] focus:outline-none"
                />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2" role="radiogroup" aria-label="Folder color">
                    {FOLDER_COLOR_KEYS.map((colorKey) => {
                      const style = FOLDER_COLOR_META[colorKey];
                      const active = newColor === colorKey;
                      return (
                        <button
                          key={colorKey}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          aria-label={style.label}
                          onClick={() => setNewColor(colorKey)}
                          className={`h-6 w-6 rounded-full ${style.dot} transition-transform ${
                            active ? 'scale-110 ring-2 ring-offset-2 ' + style.ring : 'opacity-80 hover:opacity-100'
                          }`}
                        />
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {folders.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setCreating(false);
                          setNewName('');
                          setError(null);
                        }}
                        disabled={createBusy}
                        className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#6B7280] hover:bg-white"
                      >
                        Cancel
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={createBusy || !newName.trim()}
                      onClick={() => void handleCreateInline()}
                      className="rounded-lg bg-[#4F46E5] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#4338CA] disabled:opacity-50"
                    >
                      {createBusy ? 'Adding...' : 'Create'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {error && (
            <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {error}
            </p>
          )}
        </div>

        {/* Sticky Footer Save Pill */}
        <div className="shrink-0 bg-white px-5 pt-2 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <button
            type="button"
            disabled={saveBusy || createBusy}
            onClick={() => void handleSave()}
            className="flex min-h-[46px] w-full items-center justify-center rounded-full bg-[#4F46E5] px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#4338CA] disabled:opacity-60"
          >
            {saveBusy ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(sheet, document.body) : null;
};
