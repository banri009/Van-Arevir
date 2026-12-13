import React, { memo, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronRight, Layers } from 'lucide-react';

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
    <div className="mb-3 rounded-xl border border-white/[0.08] bg-[#13181E] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="w-full min-h-[44px] px-3.5 py-2 flex items-center justify-between gap-2 text-xs font-medium text-slate-300 hover:text-white hover:bg-white/[0.03] transition-colors"
      >
        <span className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>
            {open ? 'Hide thinking' : isStreaming ? 'Thinking...' : 'Show thinking'}
          </span>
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
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden border-t border-white/[0.06]"
          >
            <div className="max-h-64 overflow-y-auto px-3.5 py-3 text-[13px] leading-relaxed text-slate-400 font-mono whitespace-pre-wrap">
              {thinking}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
});

ThinkingDrawer.displayName = 'ThinkingDrawer';
