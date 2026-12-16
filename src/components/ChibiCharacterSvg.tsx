import React, { useEffect, useRef } from 'react';
import { ChibiCharacterId, ChibiColorPalette, ChibiPose } from '../types/chat';

interface ChibiCharacterSvgProps {
  characterId?: ChibiCharacterId;
  pose: ChibiPose;
  palette: ChibiColorPalette;
  facing?: 'left' | 'right';
  wallSide?: 'left' | 'right' | null;
  climbDirection?: 'up' | 'down';
  size?: number;
  isSpeaking?: boolean;
  customAvatarDataUrl?: string;
}

interface SpriteSheetDef {
  src: string;
  frameCount: number;
  frameW: number;
  frameH: number;
  intervalMs: number;
}

const CHARACTER_SHEETS: Record<
  ChibiCharacterId,
  Record<'idle' | 'walk' | 'dialogue' | 'attack' | 'protection', SpriteSheetDef>
> = {
  mika: {
    idle: {
      src: '/assets/aistudio/Idle_75d4194b.png',
      frameCount: 6,
      frameW: 128,
      frameH: 128,
      intervalMs: 185,
    },
    walk: {
      src: '/assets/aistudio/Walk_3386a30f.png',
      frameCount: 12,
      frameW: 128,
      frameH: 128,
      intervalMs: 85,
    },
    dialogue: {
      src: '/assets/aistudio/Dialogue_dd812924.png',
      frameCount: 5,
      frameW: 128,
      frameH: 128,
      intervalMs: 140,
    },
    attack: {
      src: '/assets/aistudio/Attack_c66adb85.png',
      frameCount: 6,
      frameW: 128,
      frameH: 128,
      intervalMs: 90,
    },
    protection: {
      src: '/assets/aistudio/Protection_fdd43bb0.png',
      frameCount: 3,
      frameW: 128,
      frameH: 128,
      intervalMs: 210,
    },
  },
  yuki: {
    idle: {
      src: '/assets/aistudio/Idle_24b74e82.png',
      frameCount: 9,
      frameW: 128,
      frameH: 128,
      intervalMs: 165,
    },
    walk: {
      src: '/assets/aistudio/Walk_2ead5e13.png',
      frameCount: 12,
      frameW: 128,
      frameH: 128,
      intervalMs: 85,
    },
    dialogue: {
      src: '/assets/aistudio/Dialogue_b904df11.png',
      frameCount: 11,
      frameW: 128,
      frameH: 128,
      intervalMs: 115,
    },
    attack: {
      src: '/assets/aistudio/Attack_c6dafcf1.png',
      frameCount: 8,
      frameW: 128,
      frameH: 128,
      intervalMs: 85,
    },
    protection: {
      src: '/assets/aistudio/Protection_081d002a.png',
      frameCount: 4,
      frameW: 128,
      frameH: 128,
      intervalMs: 160,
    },
  },
};

const BOOK_SPRITE: SpriteSheetDef = {
  src: '/assets/aistudio/Book_324d2810.png',
  frameCount: 10,
  frameW: 64,
  frameH: 64,
  intervalMs: 65,
};

const IMAGE_CACHE = new Map<string, HTMLImageElement>();

function getCachedSpriteImage(src: string, onLoad?: () => void): HTMLImageElement {
  let img = IMAGE_CACHE.get(src);
  if (!img) {
    img = new Image();
    img.src = src;
    IMAGE_CACHE.set(src, img);
  }
  if (!img.complete && onLoad) {
    img.addEventListener('load', onLoad, { once: true });
  }
  return img;
}

// Preload both girls' sprite sheets once on module import for zero-glitch transitions
if (typeof window !== 'undefined') {
  Object.values(CHARACTER_SHEETS.mika).forEach((s) => getCachedSpriteImage(s.src));
  Object.values(CHARACTER_SHEETS.yuki).forEach((s) => getCachedSpriteImage(s.src));
  getCachedSpriteImage(BOOK_SPRITE.src);
}

const PALETTE_GLOW: Record<ChibiColorPalette, string> = {
  crimson: 'drop-shadow-[0_4px_10px_rgba(225,29,72,0.24)]',
  cyber: 'drop-shadow-[0_4px_10px_rgba(34,211,238,0.28)]',
  violet: 'drop-shadow-[0_4px_10px_rgba(139,92,246,0.28)]',
  sunny: 'drop-shadow-[0_4px_10px_rgba(245,158,11,0.28)]',
};

export const ChibiCharacterSvg: React.FC<ChibiCharacterSvgProps> = ({
  characterId = 'mika',
  pose,
  palette,
  facing = 'right',
  wallSide = null,
  climbDirection = 'up',
  size = 92,
  isSpeaking = false,
  customAvatarDataUrl,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sheets = CHARACTER_SHEETS[characterId] || CHARACTER_SHEETS.mika;

  let sheetKey: keyof typeof sheets = 'idle';
  let intervalOverride: number | null = null;

  if (pose === 'mad') {
    sheetKey = 'attack';
  } else if (pose === 'protection') {
    sheetKey = 'protection';
  } else if (pose === 'closeup') {
    sheetKey = isSpeaking ? 'dialogue' : 'protection';
  } else if (pose === 'walk' || pose === 'climb') {
    sheetKey = 'walk';
  } else if (pose === 'run') {
    sheetKey = 'walk';
    intervalOverride = 52;
  } else if (pose === 'smile') {
    sheetKey = isSpeaking ? 'dialogue' : 'idle';
  } else if (pose === 'sleep') {
    sheetKey = 'idle';
    intervalOverride = 320;
  } else {
    sheetKey = isSpeaking ? 'dialogue' : 'idle';
  }

  const sheet = sheets[sheetKey];
  const intervalMs = intervalOverride ?? sheet.intervalMs;

  useEffect(() => {
    if (customAvatarDataUrl) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frame = 0;
    let rafId = 0;
    let lastTick = performance.now();

    const drawFrame = (f: number) => {
      const img = getCachedSpriteImage(sheet.src, () => drawFrame(frame));
      if (!img.complete || img.naturalWidth === 0) return;
      ctx.clearRect(0, 0, sheet.frameW, sheet.frameH);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        img,
        f * sheet.frameW,
        0,
        sheet.frameW,
        sheet.frameH,
        0,
        0,
        sheet.frameW,
        sheet.frameH
      );
    };

    drawFrame(0);

    const loop = (now: number) => {
      if (now - lastTick >= intervalMs) {
        const steps = Math.max(1, Math.floor((now - lastTick) / intervalMs));
        frame = (frame + steps) % sheet.frameCount;
        lastTick = now;
        drawFrame(frame);
      }
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [sheet.src, sheet.frameCount, sheet.frameW, sheet.frameH, intervalMs, customAvatarDataUrl]);

  const glowClass =
    characterId === 'yuki'
      ? 'drop-shadow-[0_4px_10px_rgba(56,189,248,0.28)]'
      : PALETTE_GLOW[palette] || PALETTE_GLOW.crimson;

  if (customAvatarDataUrl) {
    const dim = pose === 'closeup' ? Math.max(size, 156) : size;
    return (
      <div className="relative select-none" style={{ width: dim, height: dim }}>
        <img
          src={customAvatarDataUrl}
          alt="Chibi companion"
          referrerPolicy="no-referrer"
          className={`w-full h-full object-cover rounded-full border-2 shadow-lg ${
            pose === 'mad'
              ? 'border-rose-500'
              : pose === 'sleep'
              ? 'border-indigo-400 opacity-90'
              : 'border-white/90 dark:border-white/30'
          }`}
          style={{ transform: facing === 'left' && pose !== 'closeup' ? 'scaleX(-1)' : undefined }}
        />
      </div>
    );
  }

  const displaySize = pose === 'closeup' ? Math.max(size, 184) : Math.max(size, 84);

  // Compute natural sprite transform (wall-step rotation when climbing, or crisp horizontal flip)
  let spriteTransform: string | undefined;
  const effectiveWallSide = pose === 'climb' ? wallSide || 'left' : null;
  if (pose === 'climb' && effectiveWallSide === 'left') {
    // Feet touch x=0; climbDirection='up' flips facing left->upward after +90deg rotation
    spriteTransform =
      climbDirection === 'up' ? 'rotate(90deg) scaleX(-1)' : 'rotate(90deg)';
  } else if (pose === 'climb' && effectiveWallSide === 'right') {
    // Feet touch right wall; climbDirection='up' faces upward naturally after -90deg rotation
    spriteTransform =
      climbDirection === 'down' ? 'rotate(-90deg) scaleX(-1)' : 'rotate(-90deg)';
  } else if (facing === 'left' && pose !== 'closeup') {
    spriteTransform = 'scaleX(-1)';
  }

  return (
    <div
      className={`relative select-none ${glowClass} ${
        pose === 'closeup' ? 'chibi-anim-closeup' : ''
      }`}
      style={{ width: displaySize, height: displaySize }}
    >
      {/* Speed streaks when sprinting */}
      {pose === 'run' && (
        <div
          aria-hidden="true"
          className={`absolute bottom-3 ${
            facing === 'left' ? '-right-2' : '-left-2'
          } h-10 flex flex-col justify-around pointer-events-none opacity-80`}
        >
          <span className="w-3 h-0.5 rounded-full bg-rose-400" />
          <span className="w-4 h-0.5 rounded-full bg-amber-300" />
          <span className="w-2.5 h-0.5 rounded-full bg-rose-400" />
        </div>
      )}

      {/* Pixel-exact Canvas Viewport (zero subpixel bleed or idle drift) */}
      <canvas
        ref={canvasRef}
        width={128}
        height={128}
        className={`w-full h-full block pointer-events-none ${
          pose === 'sleep' ? 'opacity-80 saturate-75' : ''
        }`}
        style={{
          imageRendering: 'pixelated',
          transform: spriteTransform,
          transformOrigin: 'center center',
        }}
      />

      {/* Expression Accents */}
      {pose === 'sleep' && (
        <div className="pointer-events-none absolute top-3 right-1 flex gap-0.5 font-display font-extrabold text-indigo-400 drop-shadow">
          <span className="text-xs chibi-zzz-1">Z</span>
          <span className="text-sm chibi-zzz-2">z</span>
        </div>
      )}

      {pose === 'mad' && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-2 right-1 text-base leading-none drop-shadow"
        >
          💢
        </span>
      )}

      {pose === 'smile' && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-2 right-1 text-sm leading-none text-rose-500 drop-shadow"
        >
          ♥
        </span>
      )}
    </div>
  );
};

interface FlyingBookSpriteProps {
  size?: number;
  landed?: boolean;
}

export const FlyingBookSprite: React.FC<FlyingBookSpriteProps> = ({
  size = 52,
  landed = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frame = landed ? 9 : 0;
    let rafId = 0;
    let lastTick = performance.now();

    const draw = (f: number) => {
      const img = getCachedSpriteImage(BOOK_SPRITE.src, () => draw(frame));
      if (!img.complete || img.naturalWidth === 0) return;
      ctx.clearRect(0, 0, BOOK_SPRITE.frameW, BOOK_SPRITE.frameH);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        img,
        f * BOOK_SPRITE.frameW,
        0,
        BOOK_SPRITE.frameW,
        BOOK_SPRITE.frameH,
        0,
        0,
        BOOK_SPRITE.frameW,
        BOOK_SPRITE.frameH
      );
    };

    draw(frame);
    if (landed) return;

    const loop = (now: number) => {
      if (now - lastTick >= BOOK_SPRITE.intervalMs) {
        // Frames 0..8 spin in mid-air; frame 9 is ground rest
        frame = (frame + 1) % 9;
        lastTick = now;
        draw(frame);
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [landed]);

  return (
    <canvas
      ref={canvasRef}
      width={64}
      height={64}
      className="pointer-events-none block drop-shadow-[0_4px_10px_rgba(0,0,0,0.4)]"
      style={{ width: size, height: size, imageRendering: 'pixelated' }}
    />
  );
};
