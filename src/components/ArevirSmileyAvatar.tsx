import React, { memo } from 'react';
import { motion } from 'motion/react';

export type SmileyAvatarMode = 'idle' | 'thinking' | 'hero';

interface ArevirSmileyAvatarProps {
  mode?: SmileyAvatarMode;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  xs: { box: 'w-7 h-7 rounded-xl', svg: 'w-4.5 h-4.5' },
  sm: { box: 'w-7 h-7 rounded-xl', svg: 'w-4.5 h-4.5' },
  md: { box: 'w-9 h-9 rounded-xl', svg: 'w-5.5 h-5.5' },
  lg: { box: 'w-16 h-16 rounded-2xl', svg: 'w-10 h-10' },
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
            animate={{ opacity: [0.3, 0.85, 0.3], scale: [0.96, 1.08, 0.96] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute inset-0 rounded-[inherit] border border-[var(--accent-border)] pointer-events-none"
          />
        )}

        <svg
          viewBox="0 0 24 24"
          fill="none"
          className={`${dims.svg} text-[var(--accent-text)]`}
        >
          {/* Cat head silhouette with cute pointed ears */}
          <path
            d="M5.1 9.5L4.3 4.4C4.2 3.7 5.0 3.2 5.6 3.7L9.1 6.4C10.9 5.8 13.1 5.8 14.9 6.4L18.4 3.7C19.0 3.2 19.8 3.7 19.7 4.4L18.9 9.5C19.9 10.8 20.4 12.4 20.2 14.1C19.8 17.8 16.5 20.2 12 20.2C7.5 20.2 4.2 17.8 3.8 14.1C3.6 12.4 4.1 10.8 5.1 9.5Z"
            fill="currentColor"
            fillOpacity="0.1"
            stroke="currentColor"
            strokeOpacity={isThinking ? 0.9 : 0.78}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />

          {/* Blinking cat eyes */}
          <motion.g
            animate={
              isThinking
                ? {
                    x: [-0.7, 1.1, 1.1, -0.7],
                    y: [-0.9, -0.9, -0.3, -0.9],
                    scaleY: [1, 1, 0.15, 1, 1],
                  }
                : {
                    scaleY: [1, 1, 0.1, 1, 1],
                  }
            }
            transition={
              isThinking
                ? { duration: 2.6, repeat: Infinity, ease: 'easeInOut' }
                : {
                    duration: 3.8,
                    repeat: Infinity,
                    times: [0, 0.89, 0.94, 0.98, 1],
                    ease: 'easeInOut',
                  }
            }
            style={{ transformOrigin: '12px 11.6px' }}
          >
            <circle cx="8.9" cy="11.6" r="1.25" fill="currentColor" />
            <circle cx="15.1" cy="11.6" r="1.25" fill="currentColor" />
          </motion.g>

          {/* Cute cat nose / mouth */}
          {isThinking ? (
            <motion.path
              d="M9.7 15.6 Q12 14.6 14.3 15.6"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              animate={{
                d: [
                  'M9.7 15.6 Q12 14.6 14.3 15.6',
                  'M10.1 15.8 Q12 16.7 13.9 15.3',
                  'M9.7 15.6 Q12 14.6 14.3 15.6',
                ],
              }}
              transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
            />
          ) : (
            <path
              d="M9.3 15.1 Q10.65 16.5 12 15.2 Q13.35 16.5 14.7 15.1"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </svg>
      </motion.div>
    );
  }
);

ArevirSmileyAvatar.displayName = 'ArevirSmileyAvatar';
