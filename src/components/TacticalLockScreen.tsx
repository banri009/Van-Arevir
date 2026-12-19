import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight, Fingerprint, ShieldCheck } from 'lucide-react';

interface TacticalLockScreenProps {
  open: boolean;
  onUnlock: () => void;
  protocolLabel?: string;
  licenseId?: string;
}

export const TacticalLockScreen: React.FC<TacticalLockScreenProps> = ({
  open,
  onUnlock,
  protocolLabel = 'U.A. PROTOCOL // SECURE',
  licenseId = 'HERO LIC. #0715',
}) => {
  const [clock, setClock] = useState({ hh: '08', mm: '45', date: '' });
  const [batteryPct, setBatteryPct] = useState<number>(100);

  // Biometric press-and-hold state
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0); // 0..100
  const [isVerified, setIsVerified] = useState(false);

  // Slide-to-unlock state
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragRatio, setDragRatio] = useState(0); // 0..1
  const [isDragging, setIsDragging] = useState(false);
  const [trailOpacity, setTrailOpacity] = useState(0);
  const [isUnlocking, setIsUnlocking] = useState(false);

  const scanRafRef = useRef<number | null>(null);
  const scanStartRef = useRef<number>(0);
  const dragStartXRef = useRef<number>(0);
  const dragMaxPxRef = useRef<number>(200);
  const activePointerIdRef = useRef<number | null>(null);

  // Real-time clock
  useEffect(() => {
    if (!open) return;
    const tick = () => {
      const now = new Date();
      setClock({
        hh: String(now.getHours()).padStart(2, '0'),
        mm: String(now.getMinutes()).padStart(2, '0'),
        date: now.toLocaleDateString(undefined, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        }),
      });
    };
    tick();
    const id = window.setInterval(tick, 10_000);
    return () => window.clearInterval(id);
  }, [open]);

  // Optional native Battery Status API readout
  useEffect(() => {
    if (!open) return;
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{ level: number }>;
    };
    if (typeof nav.getBattery === 'function') {
      nav
        .getBattery()
        .then((bat) => setBatteryPct(Math.round(bat.level * 100)))
        .catch(() => {
          // ignore unsupported devices
        });
    }
  }, [open]);

  // Reset state whenever opened
  useEffect(() => {
    if (!open) return;
    setIsScanning(false);
    setScanProgress(0);
    setIsVerified(false);
    setDragRatio(0);
    setIsDragging(false);
    setTrailOpacity(0);
    setIsUnlocking(false);
  }, [open]);

  const triggerUnlock = useCallback(() => {
    if (isUnlocking) return;
    setIsUnlocking(true);
    setIsVerified(true);
    setScanProgress(100);
    window.setTimeout(() => {
      onUnlock();
    }, 360);
  }, [isUnlocking, onUnlock]);

  // Hold-to-scan biometric ring
  const startScan = () => {
    if (isUnlocking || isVerified) return;
    setIsScanning(true);
    scanStartRef.current = performance.now();
    const duration = 950;

    const step = (now: number) => {
      const pct = Math.min(100, ((now - scanStartRef.current) / duration) * 100);
      setScanProgress(pct);
      if (pct >= 100) {
        scanRafRef.current = null;
        setIsScanning(false);
        triggerUnlock();
        return;
      }
      scanRafRef.current = requestAnimationFrame(step);
    };

    if (scanRafRef.current !== null) cancelAnimationFrame(scanRafRef.current);
    scanRafRef.current = requestAnimationFrame(step);
  };

  const stopScan = () => {
    if (scanRafRef.current !== null) {
      cancelAnimationFrame(scanRafRef.current);
      scanRafRef.current = null;
    }
    if (!isVerified && !isUnlocking) {
      setIsScanning(false);
      setScanProgress(0);
    }
  };

  useEffect(() => {
    return () => {
      if (scanRafRef.current !== null) cancelAnimationFrame(scanRafRef.current);
    };
  }, []);

  // Brushed Metal Slide-to-Unlock pointer handlers
  const handleSliderPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (isUnlocking) return;
    const track = trackRef.current;
    if (!track) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointerIdRef.current = e.pointerId;
    dragStartXRef.current = e.clientX;
    dragMaxPxRef.current = Math.max(120, track.clientWidth - 62);
    setIsDragging(true);
    setTrailOpacity(1);
  };

  const handleSliderPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!isDragging || activePointerIdRef.current !== e.pointerId || isUnlocking) return;
    const delta = e.clientX - dragStartXRef.current;
    const ratio = Math.max(0, Math.min(1, delta / dragMaxPxRef.current));
    setDragRatio(ratio);
    setTrailOpacity(Math.min(1, 0.25 + ratio * 0.75));
    if (ratio >= 0.9) {
      setIsDragging(false);
      activePointerIdRef.current = null;
      setDragRatio(1);
      triggerUnlock();
    }
  };

  const handleSliderPointerUp = () => {
    if (!isDragging) return;
    setIsDragging(false);
    activePointerIdRef.current = null;
    if (dragRatio >= 0.86) {
      setDragRatio(1);
      triggerUnlock();
    } else {
      setDragRatio(0);
      setTrailOpacity(0);
    }
  };

  if (!open) return null;

  // 36 precision outer metal tick marks
  const outerTicks = Array.from({ length: 36 }, (_, i) => i * 10);
  const progressCircumference = 2 * Math.PI * 76;
  const progressOffset = progressCircumference * (1 - scanProgress / 100);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Tactical Biometric Lock Screen"
      className={`fixed inset-0 z-[120] tactical-brushed-metal text-slate-100 select-none overflow-hidden flex flex-col justify-between items-center px-6 py-10 sm:py-14 transition-all ${
        isUnlocking ? 'pointer-events-none' : ''
      }`}
      style={{
        opacity: isUnlocking ? 0 : 1,
        transform: isUnlocking ? 'scale(0.95)' : 'scale(1)',
        transitionDuration: '350ms',
        transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      {/* Subtle Top & Bottom Parting Seam Accent */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-red-500/70 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-red-500/50 to-transparent"
      />

      {/* Top Clock & Protocol Status */}
      <div className="flex flex-col items-center text-center pt-safe">
        <div className="font-mono text-[68px] sm:text-[78px] font-light tracking-[-0.04em] leading-none text-white tabular-nums drop-shadow-[0_4px_24px_rgba(0,0,0,0.65)]">
          {clock.hh}
          <span className="opacity-70">:</span>
          {clock.mm}
        </div>
        <div className="mt-2 flex items-center gap-2 text-[11px] font-mono tracking-[0.26em] text-slate-400 uppercase">
          <span
            className="w-1.5 h-1.5 rounded-full bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.9)]"
            style={{ animation: 'tactical-live-dot 2s ease-in-out infinite' }}
          />
          <span>{protocolLabel}</span>
        </div>
        {clock.date && (
          <div className="mt-1 text-[10px] font-mono tracking-[0.2em] text-slate-500 uppercase">
            {clock.date}
          </div>
        )}
      </div>

      {/* License Badge Card (Dot-grid glass + crimson side slits) */}
      <div className="w-full max-w-[304px] relative">
        <div className="absolute -left-0.5 top-1/2 -translate-y-1/2 w-[3px] h-10 rounded-full bg-red-500 shadow-[0_0_12px_rgba(239,68,68,0.9)] z-10" />
        <div className="absolute -right-0.5 top-1/2 -translate-y-1/2 w-[3px] h-10 rounded-full bg-red-500 shadow-[0_0_12px_rgba(239,68,68,0.9)] z-10" />

        <div className="tactical-chamfer tactical-dot-grid border border-white/[0.14] px-5 py-4 shadow-[0_14px_38px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-md">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-mono text-[13px] font-semibold tracking-[0.14em] text-white uppercase">
                {licenseId}
              </div>
              <div className="mt-2 text-[10px] font-mono tracking-[0.18em] text-slate-400 uppercase">
                Stamina
              </div>
              <div className="font-mono text-xl font-bold text-white tabular-nums leading-tight">
                {batteryPct}%
              </div>
            </div>
            <ShieldCheck className="w-5 h-5 text-red-400/90 shrink-0 mt-0.5 drop-shadow-[0_0_8px_rgba(239,68,68,0.65)]" />
          </div>
          <div className="mt-3 h-1 w-full rounded-full bg-white/[0.08] overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-red-700 via-red-500 to-rose-400 shadow-[0_0_10px_rgba(239,68,68,0.75)] transition-all duration-500"
              style={{ width: `${batteryPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Biometric Ring Pulse Scanner */}
      <div className="relative flex flex-col items-center justify-center">
        <button
          type="button"
          onPointerDown={startScan}
          onPointerUp={stopScan}
          onPointerCancel={stopScan}
          onPointerLeave={stopScan}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              triggerUnlock();
            }
          }}
          aria-label="Hold to scan fingerprint and unlock"
          className="relative w-[224px] h-[224px] flex items-center justify-center rounded-full focus:outline-none touch-none cursor-pointer group"
        >
          {/* Ambient crimson bloom */}
          <div
            aria-hidden="true"
            className="absolute inset-4 rounded-full bg-red-600/20 blur-2xl tactical-ring-inner"
          />

          {/* Horizontal crosshair flares */}
          <div
            aria-hidden="true"
            className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-px bg-gradient-to-r from-transparent via-red-500/45 to-transparent"
          />

          {/* Rotating Outer Metal Ticks (aligns sharply on press!) */}
          <svg
            viewBox="0 0 224 224"
            className={`absolute inset-0 w-full h-full ${
              isScanning || isVerified ? 'tactical-ticks-align' : 'tactical-ticks-idle'
            }`}
          >
            {outerTicks.map((deg) => {
              const major = deg % 30 === 0;
              return (
                <line
                  key={deg}
                  x1="112"
                  y1={major ? '12' : '16'}
                  x2="112"
                  y2={major ? '24' : '22'}
                  stroke={isScanning || isVerified ? '#ef4444' : 'rgba(226,232,240,0.42)'}
                  strokeWidth={major ? '2' : '1.1'}
                  transform={`rotate(${deg} 112 112)`}
                />
              );
            })}
          </svg>

          {/* Outer breathing concentric ring */}
          <div
            aria-hidden="true"
            className="absolute inset-[30px] rounded-full border border-red-500/45 tactical-ring-outer"
          />

          {/* Progress ring arc */}
          <svg viewBox="0 0 180 180" className="absolute inset-[22px] w-[180px] h-[180px] -rotate-90">
            <circle
              cx="90"
              cy="90"
              r="76"
              fill="none"
              stroke="rgba(239,68,68,0.2)"
              strokeWidth="2"
            />
            <circle
              cx="90"
              cy="90"
              r="76"
              fill="none"
              stroke={isVerified ? '#34d399' : '#ef4444'}
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeDasharray={progressCircumference}
              strokeDashoffset={progressOffset}
              style={{
                filter: isVerified
                  ? 'drop-shadow(0 0 8px rgba(52,211,153,0.9))'
                  : 'drop-shadow(0 0 8px rgba(239,68,68,0.9))',
              }}
            />
          </svg>

          {/* Inner concentric glow ring */}
          <div
            aria-hidden="true"
            className={`absolute inset-[50px] rounded-full border transition-all duration-200 ${
              isVerified
                ? 'border-emerald-400/80 shadow-[0_0_26px_rgba(52,211,153,0.55),inset_0_0_18px_rgba(52,211,153,0.3)]'
                : 'border-red-500/75 shadow-[0_0_28px_rgba(239,68,68,0.45),inset_0_0_22px_rgba(239,68,68,0.25)] tactical-ring-inner'
            }`}
          />

          {/* Red Laser Sweep inside scanner circle while holding */}
          <div
            aria-hidden="true"
            className="absolute inset-[54px] rounded-full overflow-hidden pointer-events-none"
          >
            {isScanning && !isVerified && (
              <div className="w-full h-1.5 bg-gradient-to-r from-transparent via-red-400 to-transparent shadow-[0_0_18px_#ef4444,0_0_8px_#fecaca] tactical-laser-beam" />
            )}
          </div>

          {/* Core Fingerprint Glyph */}
          <Fingerprint
            className={`relative z-10 w-16 h-16 transition-all duration-200 ${
              isVerified
                ? 'text-emerald-300 scale-95 drop-shadow-[0_0_18px_rgba(52,211,153,0.9)]'
                : isScanning
                ? 'text-red-300 scale-95 drop-shadow-[0_0_18px_rgba(239,68,68,0.95)]'
                : 'text-red-400/90 drop-shadow-[0_0_14px_rgba(239,68,68,0.75)] group-hover:scale-105'
            }`}
            strokeWidth={1.3}
          />
        </button>

        <div className="mt-1 text-[10px] font-mono tracking-[0.22em] text-slate-400 uppercase">
          {isVerified
            ? 'ACCESS GRANTED'
            : isScanning
            ? `VERIFYING ${Math.round(scanProgress)}%`
            : 'HOLD BIOMETRIC SENSOR'}
        </div>
      </div>

      {/* Brushed Metal Slide-to-Unlock Track */}
      <div className="w-full max-w-[304px] pb-safe">
        <div
          ref={trackRef}
          className="relative h-[56px] rounded-[14px] border border-white/[0.14] bg-gradient-to-b from-[#11151b] to-[#0a0d12] shadow-[inset_0_2px_10px_rgba(0,0,0,0.85),0_8px_24px_rgba(0,0,0,0.5)] overflow-hidden flex items-center"
        >
          {/* Dynamic Crimson Light Trail following the handle */}
          <div
            aria-hidden="true"
            className="absolute inset-y-0 left-0 pointer-events-none"
            style={{
              width: `calc(${dragRatio * 100}% + 30px)`,
              opacity: trailOpacity,
              background:
                'linear-gradient(90deg, rgba(220,38,38,0.06) 0%, rgba(239,68,68,0.34) 75%, rgba(248,113,113,0.68) 100%)',
              boxShadow: 'inset -6px 0 18px rgba(239,68,68,0.45)',
              transition: isDragging
                ? 'opacity 80ms linear'
                : 'width 320ms cubic-bezier(0.16, 1, 0.3, 1), opacity 360ms ease',
            }}
          />

          {/* Label + Animated Chevrons */}
          <div
            className="w-full flex items-center justify-center gap-2 pl-12 pr-4 pointer-events-none transition-opacity duration-150"
            style={{ opacity: Math.max(0.12, 1 - dragRatio * 1.4) }}
          >
            <span className="font-mono text-[11px] font-semibold tracking-[0.22em] text-slate-300 uppercase">
              Slide to Unlock
            </span>
            <span className="inline-flex items-center -space-x-2 text-red-400">
              <ChevronRight className="w-3.5 h-3.5 tactical-chevron-1" />
              <ChevronRight className="w-3.5 h-3.5 tactical-chevron-2" />
              <ChevronRight className="w-3.5 h-3.5 tactical-chevron-3" />
              <ChevronRight className="w-3.5 h-3.5 tactical-chevron-4" />
            </span>
          </div>

          {/* Brushed Metal Draggable Handle */}
          <button
            type="button"
            onPointerDown={handleSliderPointerDown}
            onPointerMove={handleSliderPointerMove}
            onPointerUp={handleSliderPointerUp}
            onPointerCancel={handleSliderPointerUp}
            aria-label="Slide right to unlock"
            style={{
              transform: `translateX(${dragRatio * dragMaxPxRef.current}px)`,
              transition: isDragging
                ? 'none'
                : 'transform 320ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
            className="absolute left-1.5 top-1.5 bottom-1.5 w-[50px] rounded-[10px] border border-white/[0.24] cursor-grab active:cursor-grabbing touch-none flex items-center justify-end pr-1 shadow-[0_4px_14px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.28)]"
          >
            <span
              aria-hidden="true"
              className="absolute inset-0 rounded-[9px]"
              style={{
                background:
                  'repeating-linear-gradient(90deg, rgba(255,255,255,0.08) 0px, rgba(255,255,255,0.08) 1px, transparent 1px, transparent 2px), linear-gradient(180deg, #525864 0%, #2a2f38 55%, #1d2128 100%)',
              }}
            />
            <span
              aria-hidden="true"
              className="relative z-10 w-[3px] h-6 rounded-full bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.95)]"
            />
          </button>
        </div>
      </div>
    </div>
  );
};
