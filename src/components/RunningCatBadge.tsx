import React from 'react';
import { motion } from 'motion/react';
import { ExternalLink } from 'lucide-react';

export const GITHUB_REPO_URL = 'https://github.com/banri009/Van-Arevir';

interface RunningCatBadgeProps {
  variant?: 'compact' | 'card';
  className?: string;
}

const RunningCatSvg: React.FC<{ size?: 'sm' | 'md' }> = ({ size = 'sm' }) => {
  const dim = size === 'sm' ? 'w-6 h-5' : 'w-8 h-6';
  return (
    <motion.svg
      viewBox="0 0 40 28"
      fill="none"
      className={`${dim} shrink-0 text-[var(--accent-text)]`}
      aria-hidden="true"
      animate={{ y: [0, -1.6, 0, -0.8, 0] }}
      transition={{ duration: 0.56, repeat: Infinity, ease: 'easeInOut' }}
    >
      {/* Speed wind lines behind the cat */}
      <motion.g
        animate={{ opacity: [0.35, 0.9, 0.35], x: [0, -2, 0] }}
        transition={{ duration: 0.56, repeat: Infinity, ease: 'easeInOut' }}
      >
        <line x1="2" y1="12" x2="7" y2="12" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeOpacity="0.65" />
        <line x1="1" y1="16.5" x2="5.5" y2="16.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeOpacity="0.45" />
      </motion.g>

      {/* Wagging tail */}
      <motion.path
        d="M12.5 14.5 C8.5 13 7 8.5 9.5 6.5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        style={{ transformOrigin: '12.5px 14.5px' }}
        animate={{ rotate: [-10, 14, -10] }}
        transition={{ duration: 0.48, repeat: Infinity, ease: 'easeInOut' }}
      />

      {/* Sleek body */}
      <ellipse cx="20.5" cy="15.5" rx="8" ry="4.4" fill="currentColor" />

      {/* Back galloping legs */}
      <motion.g
        style={{ transformOrigin: '14.5px 17.5px' }}
        animate={{ rotate: [26, -24, 26] }}
        transition={{ duration: 0.56, repeat: Infinity, ease: 'easeInOut' }}
      >
        <path d="M14.5 17.5 L11 24" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
      </motion.g>
      <motion.g
        style={{ transformOrigin: '16.5px 18px' }}
        animate={{ rotate: [-18, 22, -18] }}
        transition={{ duration: 0.56, repeat: Infinity, ease: 'easeInOut' }}
      >
        <path d="M16.5 18 L14.5 24.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeOpacity="0.78" />
      </motion.g>

      {/* Front galloping legs */}
      <motion.g
        style={{ transformOrigin: '25.5px 17.5px' }}
        animate={{ rotate: [-28, 24, -28] }}
        transition={{ duration: 0.56, repeat: Infinity, ease: 'easeInOut' }}
      >
        <path d="M25.5 17.5 L30 23.5" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
      </motion.g>
      <motion.g
        style={{ transformOrigin: '24px 18px' }}
        animate={{ rotate: [20, -22, 20] }}
        transition={{ duration: 0.56, repeat: Infinity, ease: 'easeInOut' }}
      >
        <path d="M24 18 L27 24.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeOpacity="0.78" />
      </motion.g>

      {/* Cat head + ears */}
      <circle cx="29.5" cy="11.5" r="4.3" fill="currentColor" />
      <path d="M26.4 8.7 L27.3 4.6 L29.6 7.8 Z" fill="currentColor" />
      <path d="M30.2 7.8 L32.7 4.7 L33.1 9 Z" fill="currentColor" />
      {/* Cute glowing eye */}
      <circle cx="31.2" cy="11" r="0.85" className="fill-white dark:fill-[#0B0E11]" />
    </motion.svg>
  );
};

export const RunningCatBadge: React.FC<RunningCatBadgeProps> = ({
  variant = 'compact',
  className = '',
}) => {
  if (variant === 'compact') {
    return (
      <motion.a
        href={GITHUB_REPO_URL}
        target="_blank"
        rel="noopener noreferrer"
        whileHover={{ scale: 1.02 }}
        whileTap={{ scale: 0.97 }}
        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
        title="Open banri009/Van-Arevir on GitHub"
        className={`min-h-[38px] px-2.5 sm:px-3 rounded-xl bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.1] apple-card inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 transition-colors shrink-0 ${className}`}
      >
        <RunningCatSvg size="sm" />
        <span className="font-mono text-[11px] text-[var(--accent-text)] hidden sm:inline">
          =^·ω·^=
        </span>
        <span className="hidden md:inline truncate max-w-[130px]">GitHub</span>
        <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      </motion.a>
    );
  }

  return (
    <motion.a
      href={GITHUB_REPO_URL}
      target="_blank"
      rel="noopener noreferrer"
      whileHover={{ y: -1 }}
      whileTap={{ scale: 0.99 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
      className={`group rounded-2xl bg-white dark:bg-[#13181E] hover:bg-slate-50/90 dark:hover:bg-[#171E26] border border-slate-200/90 dark:border-white/[0.08] apple-card px-4 py-3 flex items-center justify-between gap-3 transition-colors ${className}`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-11 h-11 rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent-border)] flex items-center justify-center shrink-0 overflow-hidden">
          <RunningCatSvg size="md" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
              Creator GitHub · banri009/Van-Arevir
            </span>
            <motion.span
              animate={{ x: [0, 3, 0] }}
              transition={{ duration: 1.1, repeat: Infinity, ease: 'easeInOut' }}
              className="font-mono text-xs font-semibold text-[var(--accent-text)] whitespace-nowrap"
            >
              =≡Σ(=^·ω·^)=
            </motion.span>
          </div>
          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
            {GITHUB_REPO_URL}
          </p>
        </div>
      </div>

      <span className="min-h-[34px] px-3 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent-text)] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0">
        <span>Open</span>
        <ExternalLink className="w-3.5 h-3.5" />
      </span>
    </motion.a>
  );
};
