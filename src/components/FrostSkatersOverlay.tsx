import React, { useEffect, useRef, useState } from 'react';

function useFrostActive(): boolean {
  const [active, setActive] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.dataset.frost === 'on'
  );

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setActive(root.dataset.frost === 'on');
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(root, { attributes: true, attributeFilter: ['data-frost'] });
    return () => obs.disconnect();
  }, []);

  return active;
}

interface Skater {
  x: number;
  y: number;
  vx: number;
  phase: number;
  amp: number;
  freq: number;
  coat: string;
  scarf: string;
  hat: string;
  trail: Array<{ x: number; y: number }>;
}

interface Flake {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  a: number;
}

const SKATER_PALETTES = [
  { coat: '#f97316', scarf: '#fef08a', hat: '#ffffff' },
  { coat: '#38bdf8', scarf: '#f43f5e', hat: '#e0f2fe' },
  { coat: '#a855f7', scarf: '#fde047', hat: '#f5f3ff' },
  { coat: '#10b981', scarf: '#fb7185', hat: '#ecfdf5' },
  { coat: '#eab308', scarf: '#60a5fa', hat: '#ffffff' },
];

export const FrostSkatersOverlay: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const active = useFrostActive();
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!active) return;
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = Math.max(180, container.clientWidth);
    let height = Math.max(36, container.clientHeight);
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = Math.max(180, container.clientWidth);
      height = Math.max(36, container.clientHeight);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const skaterCount = compact ? 3 : width > 420 ? 5 : 4;
    const skaters: Skater[] = Array.from({ length: skaterCount }, (_, i) => {
      const pal = SKATER_PALETTES[i % SKATER_PALETTES.length];
      const dir = i % 2 === 0 ? 1 : -1;
      return {
        x: ((i + 0.5) / skaterCount) * width,
        y: height * (0.45 + (i % 3) * 0.16),
        vx: dir * (0.42 + (i % 3) * 0.14),
        phase: i * 1.4,
        amp: compact ? 3.5 : Math.min(10, height * 0.16),
        freq: 0.025 + (i % 3) * 0.008,
        coat: pal.coat,
        scarf: pal.scarf,
        hat: pal.hat,
        trail: [],
      };
    });

    const flakeCount = compact ? 10 : 16;
    const flakes: Flake[] = Array.from({ length: flakeCount }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: -0.18 + Math.random() * 0.36,
      vy: 0.15 + Math.random() * 0.32,
      r: 0.8 + Math.random() * 1.2,
      a: 0.3 + Math.random() * 0.45,
    }));

    let rafId = 0;
    let lastTime = 0;

    const drawPixelSkater = (s: Skater) => {
      const px = Math.round(s.x);
      const py = Math.round(s.y);
      const dir = s.vx >= 0 ? 1 : -1;
      const stride = Math.sin(s.phase * 2.2) > 0 ? 1 : 0;

      // Tiny shadow on ice
      ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
      ctx.fillRect(px - 3, py + 2, 6, 1.5);

      // Skate blades
      ctx.fillStyle = 'rgba(224, 242, 254, 0.95)';
      ctx.fillRect(px - 2 - stride, py + 1, 2, 1);
      ctx.fillRect(px + stride, py + 1, 2, 1);

      // Legs
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(px - 1, py - 1, 1.5, 2);
      ctx.fillRect(px + 0.5, py - 1, 1.5, 2);

      // Coat body
      ctx.fillStyle = s.coat;
      ctx.fillRect(px - 2, py - 5, 4, 4);

      // Trailing pixel scarf
      ctx.fillStyle = s.scarf;
      ctx.fillRect(px - dir * 3, py - 5, 3, 1.5);

      // Head + winter hat
      ctx.fillStyle = '#fde68a';
      ctx.fillRect(px - 1.5, py - 8, 3, 3);
      ctx.fillStyle = s.hat;
      ctx.fillRect(px - 2, py - 10, 4, 2);
      ctx.fillRect(px - dir * 1, py - 11, 2, 1);
    };

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (now - lastTime < 32) return; // ~30 fps lightweight loop
      lastTime = now;

      ctx.clearRect(0, 0, width, height);

      // Drifting snow flecks
      for (const f of flakes) {
        f.x += f.vx;
        f.y += f.vy;
        if (f.y > height + 2) {
          f.y = -2;
          f.x = Math.random() * width;
        }
        if (f.x < -2) f.x = width + 2;
        if (f.x > width + 2) f.x = -2;
        ctx.fillStyle = `rgba(255, 255, 255, ${f.a})`;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Skaters + carved ice trails
      const minY = compact ? height * 0.36 : height * 0.32;
      const maxY = height - 6;

      for (const s of skaters) {
        s.phase += s.freq;
        s.x += s.vx;
        const baseMid = minY + (maxY - minY) * 0.55;
        s.y = Math.max(minY, Math.min(maxY, baseMid + Math.sin(s.phase) * s.amp));

        if (s.x < 18) {
          s.x = 18;
          s.vx = Math.abs(s.vx);
        } else if (s.x > width - 18) {
          s.x = width - 18;
          s.vx = -Math.abs(s.vx);
        }

        s.trail.push({ x: s.x, y: s.y + 1 });
        if (s.trail.length > 34) s.trail.shift();

        // Draw smooth curving skate blade trail
        if (s.trail.length > 2) {
          for (let i = 1; i < s.trail.length; i++) {
            const alpha = (i / s.trail.length) * 0.48;
            ctx.strokeStyle = `rgba(240, 249, 255, ${alpha.toFixed(2)})`;
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.moveTo(s.trail[i - 1].x, s.trail[i - 1].y);
            ctx.lineTo(s.trail[i].x, s.trail[i].y);
            ctx.stroke();
          }
        }

        drawPixelSkater(s);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [active, compact]);

  if (!active) return null;

  return (
    <div
      ref={containerRef}
      data-frost-layer="true"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-[inherit]"
    >
      {/* Slowly creeping crystalline frost border glow */}
      <div className="frost-creep-rim pointer-events-none absolute inset-0" />
      <div className="frost-ice-sheen pointer-events-none absolute inset-0 opacity-70" />

      {/* Frost webs in all four corners */}
      <svg
        viewBox="0 0 120 60"
        preserveAspectRatio="none"
        className="frost-creep-rim pointer-events-none absolute inset-0 w-full h-full opacity-65"
      >
        {/* Top-left frost tendrils */}
        <path
          d="M0 0 L16 8 M0 0 L8 16 M6 4 L12 2 M4 8 L2 14 M11 6 L19 5"
          stroke="rgba(224,247,255,0.85)"
          strokeWidth="0.7"
          fill="none"
        />
        {/* Top-right frost tendrils */}
        <path
          d="M120 0 L104 8 M120 0 L112 16 M114 4 L108 2 M116 8 L118 14 M109 6 L101 5"
          stroke="rgba(224,247,255,0.85)"
          strokeWidth="0.7"
          fill="none"
        />
        {/* Bottom-left frost tendrils */}
        <path
          d="M0 60 L16 52 M0 60 L8 44 M6 56 L12 58 M4 52 L2 46"
          stroke="rgba(224,247,255,0.8)"
          strokeWidth="0.7"
          fill="none"
        />
        {/* Bottom-right frost tendrils */}
        <path
          d="M120 60 L104 52 M120 60 L112 44 M114 56 L108 58 M116 52 L118 46"
          stroke="rgba(224,247,255,0.8)"
          strokeWidth="0.7"
          fill="none"
        />
      </svg>

      {/* Pixel ice-skaters + skate trails canvas */}
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
};
