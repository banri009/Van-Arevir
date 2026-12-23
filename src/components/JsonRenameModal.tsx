import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Download, FileJson, X } from 'lucide-react';
import { sanitizeJsonFilename, stripJsonExtension } from '../utils/exportUtils';

interface JsonRenameModalProps {
  open: boolean;
  title?: string;
  description?: string;
  defaultFilename: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: (finalFilename: string) => void;
}

export const JsonRenameModal: React.FC<JsonRenameModalProps> = ({
  open,
  title = 'Save JSON File As',
  description = 'Enter a custom filename before downloading.',
  defaultFilename,
  confirmLabel = 'Save JSON',
  onCancel,
  onConfirm,
}) => {
  const [draftName, setDraftName] = useState(() => stripJsonExtension(defaultFilename));
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setDraftName(stripJsonExtension(defaultFilename));
    }
  }, [open, defaultFilename]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  const sanitizedPreview = sanitizeJsonFilename(draftName, defaultFilename);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm(sanitizedPreview);
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center p-0 sm:p-4 pt-safe"
          onClick={(e) => e.stopPropagation()}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onCancel}
            className="fixed inset-0 bg-black/50 dark:bg-black/75"
          />

          <motion.form
            onSubmit={handleSubmit}
            initial={{ y: '100%', opacity: 0.7 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.1] shadow-2xl p-5 pb-safe apple-card space-y-4"
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto -mt-1 sm:hidden" />

            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                  <FileJson className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white truncate">
                    {title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {description}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onCancel}
                aria-label="Cancel rename"
                className="min-h-[38px] min-w-[38px] rounded-full bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200 dark:hover:bg-white/[0.12] flex items-center justify-center text-slate-500 dark:text-slate-300 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="json-rename-input"
                  className="text-[11px] font-medium text-slate-600 dark:text-slate-300 block"
                >
                  Filename
                </label>
                <div className="flex items-center gap-2.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      const now = new Date();
                      const stamp = `${String(now.getHours()).padStart(2, '0')}${String(
                        now.getMinutes()
                      ).padStart(2, '0')}`;
                      const base = (draftName.trim() || stripJsonExtension(defaultFilename)).replace(
                        /-\d{4}$/,
                        ''
                      );
                      setDraftName(`${base}-${stamp}`);
                    }}
                    className="font-semibold text-[var(--accent-text)] hover:underline whitespace-nowrap shrink-0"
                  >
                    + Time
                  </button>
                  <button
                    type="button"
                    onClick={() => setDraftName(stripJsonExtension(defaultFilename))}
                    className="text-slate-500 dark:text-slate-400 hover:underline whitespace-nowrap shrink-0"
                  >
                    Reset
                  </button>
                </div>
              </div>
              <div className="tactical-focus-line relative flex items-center rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/90 dark:border-white/[0.1] focus-within:border-[var(--accent-border)] overflow-hidden">
                <input
                  id="json-rename-input"
                  ref={inputRef}
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder={stripJsonExtension(defaultFilename)}
                  className="flex-1 min-w-0 min-h-[44px] bg-transparent px-3.5 text-sm font-mono text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
                />
                {draftName && (
                  <button
                    type="button"
                    aria-label="Clear filename"
                    onClick={() => {
                      setDraftName('');
                      inputRef.current?.focus();
                    }}
                    className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-white shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
                <span className="pr-3.5 text-xs font-mono font-semibold text-slate-400 dark:text-slate-500 shrink-0 select-none">
                  .json
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Will save as:{' '}
                <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                  {sanitizedPreview}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onCancel}
                className="flex-1 min-h-[44px] rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#242E3A] border border-slate-200/80 dark:border-white/[0.08] text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-spark="true"
                className="flex-[1.3] min-h-[44px] rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
              >
                <Download className="w-4 h-4" />
                <span>{confirmLabel}</span>
              </button>
            </div>
          </motion.form>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
