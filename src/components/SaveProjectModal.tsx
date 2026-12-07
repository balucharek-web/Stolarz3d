import React, { useEffect, useRef, useState } from 'react';
import { Cloud, CopyPlus, HardDrive, Save, X } from 'lucide-react';

interface SaveProjectModalProps {
  open: boolean;
  currentName: string;
  partsCount: number;
  isCloudSignedIn: boolean;
  onClose: () => void;
  onSaveRename: (newName: string) => void;
  onSaveAsCopy: (newName: string) => void;
}

export const SaveProjectModal: React.FC<SaveProjectModalProps> = ({
  open,
  currentName,
  partsCount,
  isCloudSignedIn,
  onClose,
  onSaveRename,
  onSaveAsCopy,
}) => {
  const [name, setName] = useState(currentName);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(currentName);
    const id = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 30);
    return () => window.clearTimeout(id);
  }, [open, currentName]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const trimmed = name.trim();
  const canSubmit = trimmed.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[3px] p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Zapisz projekt pod własną nazwą"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!canSubmit) return;
          onSaveRename(trimmed);
          onClose();
        }}
        className="studio-sheet animate-studio-pop w-full max-w-md overflow-hidden rounded-2xl text-zinc-100"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 shrink-0">
              <Save className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-white tracking-tight">
                Zapisz projekt
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Nadaj własną nazwę lub zapisz niezależną kopię ({partsCount} elem.)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-400 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer shrink-0"
            aria-label="Zamknij"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-4">
          <div>
            <label
              htmlFor="save-project-name-input"
              className="block text-xs font-medium text-zinc-300 mb-1.5"
            >
              Nazwa projektu
            </label>
            <input
              ref={inputRef}
              id="save-project-name-input"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="np. Stół dębowy 140×80, Wiata garażowa, Buda ocieplana..."
              maxLength={80}
              className="w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2 text-xs text-zinc-400">
            {isCloudSignedIn ? (
              <>
                <Cloud className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>
                  Projekt zostanie zapisany lokalnie oraz automatycznie zsynchronizowany z chmurą Firebase.
                </span>
              </>
            ) : (
              <>
                <HardDrive className="h-4 w-4 text-zinc-400 shrink-0" />
                <span>
                  Projekt zapisze się na tym urządzeniu. Możesz też zalogować się w chmurze, aby mieć dostęp na innych urządzeniach.
                </span>
              </>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] bg-black/25 px-5 py-3.5">
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => {
              if (!canSubmit) return;
              onSaveAsCopy(trimmed);
              onClose();
            }}
            className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.05] px-3.5 text-xs font-medium text-zinc-100 hover:bg-white/[0.1] disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
          >
            <CopyPlus className="h-3.5 w-3.5 text-amber-400 shrink-0" />
            <span>Zapisz jako kopię</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-xl px-3 text-xs font-medium text-zinc-300 hover:bg-white/[0.07] transition-colors cursor-pointer"
            >
              Anuluj
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-amber-500 px-4 text-xs font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5 shrink-0" />
              <span>Zapisz</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
