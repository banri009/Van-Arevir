import React, { memo } from 'react';
import { motion } from 'motion/react';

export type SmileyAvatarMode = 'idle' | 'thinking' | 'hero';

interface ArevirSmileyAvatarProps {
  mode?: SmileyAvatarMode;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  xs: { box: 'w-6 h-6 rounded-lg', svg: 'w-4 h-4' },
  sm: { box: 'w-7 h-7 rounded-xl', svg: 'w-4.5 h-4.5' },
  md: { box: 'w-9 h-9 rounded-xl', svg: 'w-5 h-5' },
  lg: { box: 'w-16 h-16 rounded-2xl', svg: 'w-9 h-9' },
} as const;

export const ArevirSmileyAvatar: React.FC<ArevirSmileyAvatarProps> = memo(
  ({ mode = 'idle', size = 'sm', className = '' }) => {
    const dims = SIZE_MAP[size];
    const isThinking = mode === 'thinking';
    const isHero = mode === 'hero';

    return (
      <motion.div
        initial={false}
        animate={
          isThinking
            ? { scale: [1, 1.05, 1], rotate: [0, -3, 3, 0] }
            : isHero
            ? { y: [0, -3, 0] }
            : { scale: 1, rotate: 0 }
        }
        transition={
          isThinking
            ? { duration: 2.2, repeat: Infinity, ease: 'easeInOut' }
            : isHero
            ? { duration: 3.6, repeat: Infinity, ease: 'easeInOut' }
            : { duration: 0.25 }
        }
        style={{
          boxShadow: isThinking
            ? '0 0 16px var(--accent-glow)'
            : isHero
            ? '0 10px 28px var(--accent-glow)'
            : '0 2px 10px var(--accent-glow)',
        }}
        className={`relative inline-flex items-center justify-center shrink-0 select-none ${dims.box} bg-[var(--accent-soft)] dark:bg-[#131A22] border border-[var(--accent-border)] ${className}`}
        aria-hidden="true"
      >
        {isThinking && (
          <motion.span
            animate={{ opacity: [0.3, 0.85, 0.3], scale: [0.95, 1.12, 0.95] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute inset-0 rounded-[inherit] border border-[var(--accent-border)] pointer-events-none"
          />
        )}

        <svg
          viewBox="0 0 24 24"
          fill="none"
          className={`${dims.svg} text-[var(--accent-text)]`}
        >
          <circle
            cx="12"
            cy="12"
            r="9.2"
            stroke="currentColor"
            strokeOpacity={isThinking ? 0.55 : 0.42}
            strokeWidth="1.5"
          />

          <motion.g
            animate={
              isThinking
                ? {
                    x: [-0.8, 1.3, 1.3, -0.8],
                    y: [-1.3, -1.3, -0.6, -1.3],
                  }
                : {
                    scaleY: [1, 1, 0.15, 1, 1],
                  }
            }
            transition={
              isThinking
                ? { duration: 2.4, repeat: Infinity, ease: 'easeInOut' }
                : {
                    duration: 4.5,
                    repeat: Infinity,
                    times: [0, 0.92, 0.96, 0.99, 1],
                    ease: 'easeInOut',
                  }
            }
            style={{ transformOrigin: '12px 10px' }}
          >
            <circle cx="8.8" cy="10" r="1.25" fill="currentColor" />
            <circle cx="15.2" cy="10" r="1.25" fill="currentColor" />
          </motion.g>

          {isThinking ? (
            <motion.path
              d="M9.4 15.2 Q12 14 14.7 15.1"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              animate={{
                d: [
                  'M9.4 15.2 Q12 14 14.7 15.1',
                  'M9.8 15.4 Q12 16.4 14.2 14.8',
                  'M9.4 15.2 Q12 14 14.7 15.1',
                ],
              }}
              transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
            />
          ) : (
            <path
              d="M8.3 14.2 Q12 17.8 15.7 14.2"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
            />
          )}
        </svg>

        {isThinking && (
          <span className="absolute -top-1 -right-1 flex items-center gap-0.5 pointer-events-none">
            <motion.span
              animate={{ y: [0, -2.5, 0], opacity: [0.4, 1, 0.4] }}
              transition={{ duration: 1.1, repeat: Infinity, delay: 0 }}
              className="w-1.5 h-1.5 rounded-full bg-[var(--accent-solid)]"
            />
            <motion.span
              animate={{ y: [0, -3, 0], opacity: [0.3, 1, 0.3] }}
              transition={{ duration: 1.1, repeat: Infinity, delay: 0.28 }}
              className="w-1 h-1 rounded-full bg-[var(--accent-text)]"
            />
          </span>
        )}
      </motion.div>
    );
  }
);

ArevirSmileyAvatar.displayName = 'ArevirSmileyAvatar';
