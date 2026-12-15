import React, { memo, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronRight } from 'lucide-react';
import { ArevirSmileyAvatar } from './ArevirSmileyAvatar';

interface ThinkingDrawerProps {
  thinking: string;
  isStreaming?: boolean;
  defaultOpen: boolean;
  hideCompletely: boolean;
}

export const ThinkingDrawer: React.FC<ThinkingDrawerProps> = memo(({
  thinking,
  isStreaming = false,
  defaultOpen,
  hideCompletely,
}) => {
  const [open, setOpen] = useState(defaultOpen);

  useEffect(() => {
    setOpen(defaultOpen);
  }, [defaultOpen]);

  if (hideCompletely || !thinking.trim()) {
    return null;
  }

  return (
    <div
      style={isStreaming ? { boxShadow: '0 0 16px var(--accent-glow)' } : undefined}
      className={`mb-3 rounded-2xl border bg-white dark:bg-[#13181E] overflow-hidden transition-colors apple-card ${
        isStreaming
          ? 'border-[var(--accent-border)]'
          : 'border-slate-200/85 dark:border-white/[0.08]'
      }`}
    >
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="w-full min-h-[44px] px-3.5 py-2 flex items-center justify-between gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors"
      >
        <span className="flex items-center gap-2.5">
          <ArevirSmileyAvatar mode={isStreaming ? 'thinking' : 'idle'} size="xs" />
          <span className={isStreaming ? 'text-[var(--accent-text)] font-semibold' : ''}>
            {open ? (isStreaming ? 'Thinking...' : 'Hide thinking') : isStreaming ? 'Thinking...' : 'Show thinking'}
          </span>
          {isStreaming && (
            <span className="inline-flex items-center gap-1 ml-0.5" aria-hidden="true">
              <motion.span
                animate={{ opacity: [0.3, 1, 0.3], y: [0, -2, 0] }}
                transition={{ duration: 0.9, repeat: Infinity, delay: 0 }}
                className="w-1 h-1 rounded-full bg-[var(--accent-solid)]"
              />
              <motion.span
                animate={{ opacity: [0.3, 1, 0.3], y: [0, -2, 0] }}
                transition={{ duration: 0.9, repeat: Infinity, delay: 0.2 }}
                className="w-1 h-1 rounded-full bg-[var(--accent-solid)]"
              />
              <motion.span
                animate={{ opacity: [0.3, 1, 0.3], y: [0, -2, 0] }}
                transition={{ duration: 0.9, repeat: Infinity, delay: 0.4 }}
                className="w-1 h-1 rounded-full bg-[var(--accent-text)]"
              />
            </span>
          )}
        </span>
        <ChevronRight
          className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
            open ? 'rotate-90' : ''
          }`}
        />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-t border-slate-200/80 dark:border-white/[0.06]"
          >
            <div className="max-h-64 overflow-y-auto px-3.5 py-3 text-[13px] leading-relaxed text-slate-600 dark:text-slate-400 font-mono whitespace-pre-wrap">
              {thinking}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
});

ThinkingDrawer.displayName = 'ThinkingDrawer';
