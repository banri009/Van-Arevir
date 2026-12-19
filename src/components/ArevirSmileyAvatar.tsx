import React, { memo, useEffect, useId, useState } from 'react';
import { motion } from 'motion/react';

export type SmileyAvatarMode = 'idle' | 'thinking' | 'hero';

interface ArevirSmileyAvatarProps {
  mode?: SmileyAvatarMode;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  xs: { box: 'w-7 h-7 rounded-xl', svg: 'w-4.5 h-4.5', doomSvg: 'w-5.5 h-5.5' },
  sm: { box: 'w-7 h-7 rounded-xl', svg: 'w-4.5 h-4.5', doomSvg: 'w-5.5 h-5.5' },
  md: { box: 'w-9 h-9 rounded-xl', svg: 'w-5.5 h-5.5', doomSvg: 'w-7 h-7' },
  lg: { box: 'w-16 h-16 rounded-2xl', svg: 'w-10 h-10', doomSvg: 'w-13 h-13' },
} as const;

export const ArevirSmileyAvatar: React.FC<ArevirSmileyAvatarProps> = memo(
  ({ mode = 'idle', size = 'sm', className = '' }) => {
    const uid = useId().replace(/:/g, '');
    const [isDoomTheme, setIsDoomTheme] = useState<boolean>(() =>
      typeof document !== 'undefined'
        ? document.documentElement.dataset.accent === 'doom'
        : false
    );
    const [isTacticalTheme, setIsTacticalTheme] = useState<boolean>(() =>
      typeof document !== 'undefined'
        ? document.documentElement.dataset.tactical === 'on'
        : false
    );

    useEffect(() => {
      if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
      const root = document.documentElement;
      const sync = () => {
        setIsDoomTheme(root.dataset.accent === 'doom');
        setIsTacticalTheme(root.dataset.tactical === 'on');
      };
      sync();
      const observer = new MutationObserver(sync);
      observer.observe(root, { attributes: true, attributeFilter: ['data-accent', 'data-tactical'] });
      return () => observer.disconnect();
    }, []);

    const dims = SIZE_MAP[size];
    const isThinking = mode === 'thinking';
    const isHero = mode === 'hero';

    if (isTacticalTheme) {
      const plateGradId = `tac-plate-${uid}`;
      const glowId = `tac-glow-${uid}`;

      return (
        <motion.div
          initial={false}
          animate={
            isThinking
              ? { scale: [1, 1.07, 1] }
              : isHero
              ? { y: [0, -3, 0] }
              : { scale: 1 }
          }
          transition={
            isThinking
              ? { duration: 1.4, repeat: Infinity, ease: 'easeInOut' }
              : isHero
              ? { duration: 3.4, repeat: Infinity, ease: 'easeInOut' }
              : { duration: 0.22 }
          }
          style={{
            boxShadow: isThinking
              ? '0 0 20px rgba(239, 68, 68, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.24)'
              : isHero
              ? '0 10px 30px rgba(220, 38, 38, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.22)'
              : '0 0 12px rgba(220, 38, 38, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.16)',
            clipPath:
              'polygon(22% 0%, 78% 0%, 100% 22%, 100% 78%, 78% 100%, 22% 100%, 0% 78%, 0% 22%)',
          }}
          className={`relative inline-flex items-center justify-center shrink-0 select-none overflow-hidden ${dims.box} rounded-none bg-gradient-to-b from-[#1e232b] via-[#0e1116] to-[#1a0d0f] border border-red-500/60 ${className}`}
          aria-hidden="true"
        >
          {/* Breathing crimson inner ring */}
          <span
            className="absolute inset-[2px] border border-red-500/50 tactical-ring-inner pointer-events-none"
            style={{
              clipPath:
                'polygon(22% 0%, 78% 0%, 100% 22%, 100% 78%, 78% 100%, 22% 100%, 0% 78%, 0% 22%)',
            }}
          />

          {/* Laser sweep beam during thinking / hero */}
          {(isThinking || isHero) && (
            <span className="absolute inset-x-0 top-1/2 h-[1.5px] bg-gradient-to-r from-transparent via-red-400 to-transparent shadow-[0_0_8px_#ef4444] tactical-laser-beam pointer-events-none" />
          )}

          <svg viewBox="0 0 32 32" fill="none" className={dims.doomSvg}>
            <defs>
              <linearGradient id={plateGradId} x1="4" y1="4" x2="28" y2="28" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#fca5a5" />
                <stop offset="50%" stopColor="#ef4444" />
                <stop offset="100%" stopColor="#991b1b" />
              </linearGradient>
              <filter id={glowId} x="-40%" y="-40%" width="180%" height="180%">
                <feGaussianBlur stdDeviation={isThinking ? '1.2' : '0.6'} result="b" />
                <feMerge>
                  <feMergeNode in="b" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Outer rotating tactical tick ring */}
            <g
              className={isThinking ? 'tactical-ticks-align' : 'tactical-ticks-idle'}
              style={{ transformOrigin: '16px 16px' }}
            >
              <circle
                cx="16"
                cy="16"
                r="12.2"
                stroke="#94a3b8"
                strokeOpacity="0.55"
                strokeWidth="1.2"
                strokeDasharray="2 3.2"
              />
            </g>

            {/* Inner biometric ring */}
            <circle
              cx="16"
              cy="16"
              r="8.4"
              stroke={`url(#${plateGradId})`}
              strokeWidth="1.35"
              strokeOpacity="0.9"
              filter={`url(#${glowId})`}
            />

            {/* Precision biometric arches / crosshair core */}
            <g stroke="#fca5a5" strokeWidth="1.25" strokeLinecap="round" filter={`url(#${glowId})`}>
              <path d="M12.2 15.8A3.8 3.8 0 0 1 19.8 15.8" strokeOpacity="0.9" />
              <path d="M13.6 18.8A3.2 3.2 0 0 1 13.7 13.4" strokeOpacity="0.85" />
              <path d="M18.3 13.4A3.2 3.2 0 0 1 18.4 18.8" strokeOpacity="0.85" />
              <path d="M15.9 14.4V18.9" stroke="#ffffff" strokeWidth="1.4" />
            </g>

            {/* Corner bracket ticks */}
            <path
              d="M5 10V6H9M23 6H27V10M27 22V26H23M9 26H5V22"
              stroke="#ef4444"
              strokeOpacity="0.7"
              strokeWidth="1"
              strokeLinecap="round"
            />
          </svg>
        </motion.div>
      );
    }

    if (isDoomTheme) {
      const steelId = `doom-steel-${uid}`;
      const cloakId = `doom-cloak-${uid}`;
      const eyeGlowId = `doom-eye-glow-${uid}`;

      return (
        <motion.div
          initial={false}
          animate={
            isThinking
              ? { scale: [1, 1.06, 1] }
              : isHero
              ? { y: [0, -3, 0] }
              : { scale: 1 }
          }
          transition={
            isThinking
              ? { duration: 1.8, repeat: Infinity, ease: 'easeInOut' }
              : isHero
              ? { duration: 3.6, repeat: Infinity, ease: 'easeInOut' }
              : { duration: 0.25 }
          }
          style={{
            boxShadow: isThinking
              ? '0 0 18px rgba(74, 222, 128, 0.55), inset 0 1px 0 rgba(226, 232, 240, 0.22)'
              : isHero
              ? '0 12px 32px rgba(34, 197, 94, 0.42), inset 0 1px 0 rgba(226, 232, 240, 0.22)'
              : '0 2px 12px rgba(34, 197, 94, 0.25), inset 0 1px 0 rgba(226, 232, 240, 0.16)',
          }}
          className={`relative inline-flex items-center justify-center shrink-0 select-none overflow-hidden ${dims.box} bg-gradient-to-b from-[#13291b] to-[#0a120e] border border-emerald-500/45 ${className}`}
          aria-hidden="true"
        >
          {isThinking && (
            <motion.span
              animate={{ opacity: [0.35, 0.95, 0.35], scale: [0.95, 1.06, 0.95] }}
              transition={{ duration: 1.3, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute inset-0 rounded-[inherit] border border-emerald-400/70 pointer-events-none"
            />
          )}

          <svg viewBox="0 0 32 32" fill="none" className={dims.doomSvg}>
            <defs>
              <linearGradient id={cloakId} x1="16" y1="2" x2="16" y2="31" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#166534" />
                <stop offset="65%" stopColor="#14532d" />
                <stop offset="100%" stopColor="#052e16" />
              </linearGradient>
              <linearGradient id={steelId} x1="9" y1="8" x2="23" y2="27" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#e2e8f0" />
                <stop offset="48%" stopColor="#94a3b8" />
                <stop offset="100%" stopColor="#475569" />
              </linearGradient>
              <filter id={eyeGlowId} x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation={isThinking ? '1.35' : '0.65'} result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Cloak of Doom outer hood & cape shoulders */}
            <path
              d="M3.5 30C3.8 23.2 5.4 18.2 7.2 13.5C8.5 6.8 11.4 3 16 2.5C20.6 3 23.5 6.8 24.8 13.5C26.6 18.2 28.2 23.2 28.5 30Z"
              fill={`url(#${cloakId})`}
              stroke="#22c55e"
              strokeOpacity={isThinking ? 0.85 : 0.48}
              strokeWidth="1.1"
              strokeLinejoin="round"
            />

            {/* Deep inner hood cowl shadow */}
            <path
              d="M7.6 25.5C7.8 18.4 8.8 9.2 16 6.2C23.2 9.2 24.2 18.4 24.4 25.5C22.4 28.2 19.6 29.4 16 29.4C12.4 29.4 9.6 28.2 7.6 25.5Z"
              fill="#050807"
            />

            {/* Armored steel mask plate */}
            <path
              d="M10.2 12.2C10.5 9.6 12.8 8.2 16 8.2C19.2 8.2 21.5 9.6 21.8 12.2L22.2 19.6C22.1 22.8 19.7 26.2 16 27.1C12.3 26.2 9.9 22.8 9.8 19.6Z"
              fill={`url(#${steelId})`}
              stroke="#cbd5e1"
              strokeOpacity="0.6"
              strokeWidth="0.7"
              strokeLinejoin="round"
            />

            {/* Brow ridge & nose armor facets */}
            <path
              d="M10.4 13.4L14.5 14.8L16 14.1L17.5 14.8L21.6 13.4"
              stroke="#1e293b"
              strokeWidth="1.15"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M16 9V19.6M13.6 19.8L16 21L18.4 19.8"
              stroke="#334155"
              strokeOpacity="0.75"
              strokeWidth="0.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Jawline & chin rivets */}
            <circle cx="11.6" cy="21.4" r="0.55" fill="#1e293b" />
            <circle cx="20.4" cy="21.4" r="0.55" fill="#1e293b" />
            <line x1="13.5" y1="22.8" x2="18.5" y2="22.8" stroke="#1e293b" strokeWidth="0.85" strokeLinecap="round" />
            <line x1="14.2" y1="24.4" x2="17.8" y2="24.4" stroke="#1e293b" strokeWidth="0.85" strokeLinecap="round" />

            {/* Dark armored eye sockets */}
            <path d="M11.2 14.9L14.6 15.8L14.1 17.3L11.4 16.7Z" fill="#050807" />
            <path d="M20.8 14.9L17.4 15.8L17.9 17.3L20.6 16.7Z" fill="#050807" />

            {/* Glowing Arcane Eyes — flare brightly when Thinking / Loading */}
            <motion.g
              filter={`url(#${eyeGlowId})`}
              animate={
                isThinking
                  ? {
                      opacity: [0.55, 1, 0.7, 1, 0.55],
                      scale: [0.92, 1.18, 1.0, 1.2, 0.92],
                    }
                  : {
                      opacity: [0.78, 1, 0.78],
                    }
              }
              transition={
                isThinking
                  ? { duration: 1.15, repeat: Infinity, ease: 'easeInOut' }
                  : { duration: 3.2, repeat: Infinity, ease: 'easeInOut' }
              }
              style={{ transformOrigin: '16px 16px' }}
            >
              <path
                d="M11.8 15.4L14.2 16.05L13.85 16.85L11.85 16.4Z"
                fill={isThinking ? '#bbf7d0' : '#4ade80'}
              />
              <path
                d="M20.2 15.4L17.8 16.05L18.15 16.85L20.15 16.4Z"
                fill={isThinking ? '#bbf7d0' : '#4ade80'}
              />
            </motion.g>

            {/* Cloak clasp pins near collar */}
            <circle cx="9.1" cy="25.6" r="1.15" fill="#94a3b8" stroke="#1e293b" strokeWidth="0.6" />
            <circle cx="22.9" cy="25.6" r="1.15" fill="#94a3b8" stroke="#1e293b" strokeWidth="0.6" />
          </svg>
        </motion.div>
      );
    }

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
