import React, { useEffect, useRef } from 'react';

interface SparkParticle {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  colorIdx: number;
}

interface ShockRing {
  x: number;
  y: number;
  maxRadius: number;
  life: number;
  maxLife: number;
}

export interface TacticalSparkDetail {
  x: number;
  y: number;
  intensity?: 'micro' | 'normal' | 'ignition';
}

export function emitTacticalSpark(
  x: number,
  y: number,
  intensity: TacticalSparkDetail['intensity'] = 'normal'
) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<TacticalSparkDetail>('tactical-spark', {
      detail: { x, y, intensity },
    })
  );
}

const SPARK_COLORS = ['#ffffff', '#fde68a', '#fb923c', '#ef4444'];
const MAX_SPARKS = 64;

/**
 * Ultra-lightweight 60fps canvas spark burst engine optimized for mobile GPUs.
 * Uses 1x logical canvas resolution, batched color strokes, and zero GC churn.
 */
export const TacticalSparkLayer: React.FC<{ active: boolean }> = ({ active }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sparksRef = useRef<SparkParticle[]>([]);
  const ringsRef = useRef<ShockRing[]>([]);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);

  useEffect(() => {
    if (!active) return;

    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let vw = window.innerWidth;
    let vh = window.innerHeight;

    // Logical 1x resolution cuts mobile GPU fill-rate by 4x while keeping streaks crisp
    const resize = () => {
      vw = window.innerWidth;
      vh = window.innerHeight;
      canvas.width = vw;
      canvas.height = vh;
    };

    resize();
    window.addEventListener('resize', resize, { passive: true });

    const startLoop = () => {
      if (rafRef.current !== null) return;
      lastTimeRef.current = performance.now();

      const tick = (now: number) => {
        const dt = Math.max(0, Math.min(0.033, (now - lastTimeRef.current) / 1000));
        lastTimeRef.current = now;

        ctx.clearRect(0, 0, vw, vh);

        // Update & draw shockwave rings
        const rings = ringsRef.current;
        for (let i = rings.length - 1; i >= 0; i--) {
          const r = rings[i];
          r.life += dt;
          if (r.life >= r.maxLife) {
            rings[i] = rings[rings.length - 1];
            rings.pop();
            continue;
          }
          const p = Math.max(0, Math.min(1, r.life / r.maxLife));
          const inv = 1 - p;
          const radius = Math.max(0.5, r.maxRadius * (1 - inv * inv * inv));
          ctx.globalAlpha = inv * 0.6;
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = Math.max(0.8, 1.8 * inv);
          ctx.beginPath();
          ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Update sparks in-place (zero array allocations) & batch strokes by color
        const sparks = sparksRef.current;
        const drag = Math.max(0.75, 1 - dt * 2.4);
        ctx.lineCap = 'round';

        for (let i = sparks.length - 1; i >= 0; i--) {
          const s = sparks[i];
          s.life += dt;
          if (s.life >= s.maxLife) {
            sparks[i] = sparks[sparks.length - 1];
            sparks.pop();
            continue;
          }
          s.prevX = s.x;
          s.prevY = s.y;
          s.vy += 290 * dt;
          s.vx *= drag;
          s.vy *= drag;
          s.x += s.vx * dt;
          s.y += s.vy * dt;
        }

        // Batched draw pass: 1 stroke per color instead of 2 draw calls per spark
        for (let c = 0; c < SPARK_COLORS.length; c++) {
          ctx.strokeStyle = SPARK_COLORS[c];
          ctx.beginPath();
          let hasAny = false;
          for (let i = 0; i < sparks.length; i++) {
            const s = sparks[i];
            if (s.colorIdx !== c) continue;
            hasAny = true;
            ctx.moveTo(s.prevX, s.prevY);
            ctx.lineTo(s.x, s.y);
          }
          if (hasAny) {
            ctx.globalAlpha = 0.95;
            ctx.lineWidth = c === 0 ? 2.0 : 2.6;
            ctx.stroke();
          }
        }
        ctx.globalAlpha = 1;

        if (sparks.length > 0 || rings.length > 0) {
          rafRef.current = requestAnimationFrame(tick);
        } else {
          rafRef.current = null;
          ctx.clearRect(0, 0, vw, vh);
        }
      };

      rafRef.current = requestAnimationFrame(tick);
    };

    const spawnBurst = (
      x: number,
      y: number,
      intensity: TacticalSparkDetail['intensity'] = 'normal'
    ) => {
      const count = intensity === 'ignition' ? 18 : intensity === 'normal' ? 12 : 8;
      const speedMin = intensity === 'ignition' ? 105 : 65;
      const speedMax = intensity === 'ignition' ? 260 : intensity === 'normal' ? 190 : 135;

      const sparks = sparksRef.current;
      const room = MAX_SPARKS - sparks.length;
      if (room < count) {
        sparks.splice(0, Math.min(sparks.length, count - room));
      }

      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
        const speed = speedMin + Math.random() * (speedMax - speedMin);
        sparks.push({
          x,
          y,
          prevX: x,
          prevY: y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 30,
          life: 0,
          maxLife: 0.28 + Math.random() * (intensity === 'ignition' ? 0.26 : 0.16),
          size: intensity === 'ignition' ? 2.2 : 1.7,
          colorIdx: i % SPARK_COLORS.length,
        });
      }

      // Single crisp shockwave ring on toggle/ignition bursts
      if (intensity !== 'micro' || ringsRef.current.length < 3) {
        ringsRef.current.push({
          x,
          y,
          maxRadius: intensity === 'ignition' ? 44 : 26,
          life: 0,
          maxLife: intensity === 'ignition' ? 0.36 : 0.26,
        });
      }

      startLoop();
    };

    const onCustomSpark = (ev: Event) => {
      const detail = (ev as CustomEvent<TacticalSparkDetail>).detail;
      if (!detail) return;
      spawnBurst(detail.x, detail.y, detail.intensity || 'normal');
    };

    const onGlobalClick = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;

      const interactive = target.closest(
        'button[role="switch"], nav button, [role="tab"], button[class*="bg-[var(--accent-solid)]"], button[data-spark="true"], .tactical-spark-trigger'
      ) as HTMLElement | null;

      if (!interactive) return;
      const rect = interactive.getBoundingClientRect();
      const x = ev.clientX > 0 ? ev.clientX : rect.left + rect.width / 2;
      const y = ev.clientY > 0 ? ev.clientY : rect.top + rect.height / 2;

      const isSwitch = interactive.getAttribute('role') === 'switch';
      spawnBurst(x, y, isSwitch ? 'ignition' : 'micro');
      window.dispatchEvent(new Event('tactical-gear-kick'));
    };

    // Subtle ignition spark burst on enable
    spawnBurst(vw * 0.28, 22, 'normal');
    spawnBurst(vw * 0.72, 22, 'normal');

    window.addEventListener('tactical-spark', onCustomSpark);
    document.addEventListener('click', onGlobalClick, true);

    return () => {
      window.removeEventListener('resize', resize);
      window.removeEventListener('tactical-spark', onCustomSpark);
      document.removeEventListener('click', onGlobalClick, true);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      sparksRef.current = [];
      ringsRef.current = [];
    };
  }, [active]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 w-full h-full z-[90]"
    />
  );
};
