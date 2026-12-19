import React, { useEffect, useMemo, useRef } from 'react';

interface GearSpec {
  id: string;
  cx: number;
  cy: number;
  teeth: number;
  outerR: number;
  innerR: number;
  boreR: number;
  spokes: number;
  durationSec: number;
  direction: 'cw' | 'ccw';
  accentCrimson?: boolean;
  phaseDeg?: number;
  opacity?: number;
}

/**
 * Generates an accurate SVG path for a machined mechanical involute-style gear.
 */
function buildGearPath(
  teeth: number,
  outerR: number,
  rootR: number
): string {
  const step = (Math.PI * 2) / teeth;
  const pts: string[] = [];

  for (let i = 0; i < teeth; i++) {
    const base = i * step;
    const a0 = base;
    const a1 = base + step * 0.16;
    const a2 = base + step * 0.30;
    const a3 = base + step * 0.56;
    const a4 = base + step * 0.70;

    const p0x = Math.cos(a0) * rootR;
    const p0y = Math.sin(a0) * rootR;
    const p1x = Math.cos(a1) * rootR;
    const p1y = Math.sin(a1) * rootR;
    const p2x = Math.cos(a2) * outerR;
    const p2y = Math.sin(a2) * outerR;
    const p3x = Math.cos(a3) * outerR;
    const p3y = Math.sin(a3) * outerR;
    const p4x = Math.cos(a4) * rootR;
    const p4y = Math.sin(a4) * rootR;

    if (i === 0) {
      pts.push(`M ${p0x.toFixed(2)} ${p0y.toFixed(2)}`);
    } else {
      pts.push(`L ${p0x.toFixed(2)} ${p0y.toFixed(2)}`);
    }
    pts.push(`L ${p1x.toFixed(2)} ${p1y.toFixed(2)}`);
    pts.push(`L ${p2x.toFixed(2)} ${p2y.toFixed(2)}`);
    pts.push(`L ${p3x.toFixed(2)} ${p3y.toFixed(2)}`);
    pts.push(`L ${p4x.toFixed(2)} ${p4y.toFixed(2)}`);
  }

  pts.push('Z');
  return pts.join(' ');
}

function GearNode({ gear }: { gear: GearSpec }) {
  const path = useMemo(
    () => buildGearPath(gear.teeth, gear.outerR, gear.innerR),
    [gear.teeth, gear.outerR, gear.innerR]
  );

  const spokeAngles = useMemo(() => {
    const arr: number[] = [];
    for (let i = 0; i < gear.spokes; i++) {
      arr.push((i * 360) / gear.spokes);
    }
    return arr;
  }, [gear.spokes]);

  const rimColor = gear.accentCrimson
    ? 'rgba(239, 68, 68, 0.36)'
    : 'rgba(148, 163, 184, 0.22)';

  const fillColor = gear.accentCrimson
    ? 'rgba(42, 16, 20, 0.42)'
    : 'rgba(22, 28, 37, 0.44)';

  const webR = gear.innerR * 0.82;
  const spokeOuter = gear.innerR * 0.74;
  const spokeInner = gear.boreR * 1.18;

  return (
    <g
      transform={`translate(${gear.cx} ${gear.cy})`}
      style={{ opacity: gear.opacity ?? 1 }}
    >
      <g
        data-gear-spin="true"
        style={{
          animation: `${gear.direction === 'cw' ? 'tactical-gear-cw' : 'tactical-gear-ccw'} ${gear.durationSec}s linear infinite`,
          transformOrigin: '0px 0px',
          willChange: 'transform',
        }}
      >
        <g transform={`rotate(${gear.phaseDeg ?? 0})`}>
          {/* Outer tooth body */}
          <path
            d={path}
            fill={fillColor}
            stroke={rimColor}
            strokeWidth={gear.accentCrimson ? '1.35' : '1.1'}
            strokeLinejoin="round"
          />

          {/* Machined recessed ring */}
          <circle
            cx="0"
            cy="0"
            r={webR}
            fill="none"
            stroke={gear.accentCrimson ? 'rgba(239, 68, 68, 0.28)' : 'rgba(255, 255, 255, 0.08)'}
            strokeWidth="1.2"
          />

          {/* Precision ticks inside gear ring */}
          <circle
            cx="0"
            cy="0"
            r={webR * 0.9}
            fill="none"
            stroke={gear.accentCrimson ? 'rgba(248, 113, 113, 0.32)' : 'rgba(148, 163, 184, 0.14)'}
            strokeWidth="2.5"
            strokeDasharray="1.8 6.8"
          />

          {/* Skeletonized spokes */}
          {spokeAngles.map((deg) => (
            <line
              key={deg}
              x1={spokeInner}
              y1="0"
              x2={spokeOuter}
              y2="0"
              stroke={rimColor}
              strokeWidth={gear.outerR > 95 ? '7' : '4.5'}
              strokeLinecap="round"
              transform={`rotate(${deg})`}
              opacity="0.45"
            />
          ))}

          {/* Cutout bolts between spokes */}
          {spokeAngles.map((deg) => (
            <circle
              key={`b-${deg}`}
              cx={webR * 0.86}
              cy="0"
              r={gear.outerR > 95 ? '2.6' : '1.8'}
              fill={gear.accentCrimson ? 'rgba(239, 68, 68, 0.45)' : 'rgba(148, 163, 184, 0.32)'}
              transform={`rotate(${deg + 180 / gear.spokes})`}
            />
          ))}

          {/* Bearing hub */}
          <circle
            cx="0"
            cy="0"
            r={gear.boreR}
            fill="#0a0d12"
            stroke={gear.accentCrimson ? 'rgba(239, 68, 68, 0.65)' : 'rgba(148, 163, 184, 0.38)'}
            strokeWidth="1.5"
          />
          <circle
            cx="0"
            cy="0"
            r={Math.max(3, gear.boreR * 0.38)}
            fill={gear.accentCrimson ? 'rgba(239, 68, 68, 0.68)' : 'rgba(148, 163, 184, 0.28)'}
          />
        </g>
      </g>
    </g>
  );
}

/**
 * Interlocking background mechanical gears that rotate smoothly on the GPU
 * and accelerate seamlessly via Web Animations playbackRate (zero React re-renders).
 */
export const TacticalMechanicalBg: React.FC<{ active: boolean }> = ({ active }) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const surgeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!active) return;

    const setRate = (rate: number) => {
      const svg = svgRef.current;
      if (!svg) return;
      const nodes = svg.querySelectorAll('[data-gear-spin="true"]');
      nodes.forEach((node) => {
        if (typeof node.getAnimations === 'function') {
          node.getAnimations().forEach((anim) => {
            anim.playbackRate = rate;
          });
        }
      });
    };

    const handleSurge = () => {
      setRate(3.4);
      if (surgeTimerRef.current !== null) {
        window.clearTimeout(surgeTimerRef.current);
      }
      surgeTimerRef.current = window.setTimeout(() => {
        setRate(1);
        surgeTimerRef.current = null;
      }, 480);
    };

    window.addEventListener('tactical-gear-kick', handleSurge);
    return () => {
      window.removeEventListener('tactical-gear-kick', handleSurge);
      if (surgeTimerRef.current !== null) {
        window.clearTimeout(surgeTimerRef.current);
      }
    };
  }, [active]);

  if (!active) return null;

  // Cluster A (Top-Right): 20T big gunmetal gear meshed with 12T crimson pinion & 16T steel gear
  // Cluster B (Bottom-Left): 24T main flywheel meshed with 14T crimson driver
  // Cluster C (Mid-Left subtle): 18T background ring gear
  const gears: GearSpec[] = [
    // Cluster A (viewBox 0 0 1000 1000, positioned nicely across mobile & desktop)
    {
      id: 'tr-main',
      cx: 905,
      cy: 155,
      teeth: 20,
      outerR: 132,
      innerR: 112,
      boreR: 26,
      spokes: 6,
      durationSec: 44,
      direction: 'cw',
      opacity: 0.9,
    },
    {
      id: 'tr-pinion',
      cx: 742,
      cy: 222,
      teeth: 12,
      outerR: 72,
      innerR: 56,
      boreR: 16,
      spokes: 4,
      durationSec: 26.4, // 44 * (12/20) exact tooth mesh ratio
      direction: 'ccw',
      accentCrimson: true,
      phaseDeg: 14,
      opacity: 0.95,
    },
    {
      id: 'tr-aux',
      cx: 702,
      cy: 75,
      teeth: 16,
      outerR: 92,
      innerR: 76,
      boreR: 18,
      spokes: 5,
      durationSec: 35.2, // 26.4 * (16/12) exact tooth mesh ratio
      direction: 'cw',
      phaseDeg: 8,
      opacity: 0.65,
    },

    // Cluster B (Bottom-Left interlocking mechanism)
    {
      id: 'bl-main',
      cx: 95,
      cy: 845,
      teeth: 24,
      outerR: 158,
      innerR: 136,
      boreR: 32,
      spokes: 6,
      durationSec: 54,
      direction: 'ccw',
      opacity: 0.9,
    },
    {
      id: 'bl-pinion',
      cx: 282,
      cy: 775,
      teeth: 14,
      outerR: 80,
      innerR: 62,
      boreR: 17,
      spokes: 5,
      durationSec: 31.5, // 54 * (14/24) exact tooth mesh ratio
      direction: 'cw',
      accentCrimson: true,
      phaseDeg: 11,
      opacity: 0.92,
    },

    // Cluster C (Mid-Right subtle counter-balance flywheel)
    {
      id: 'mr-ring',
      cx: 940,
      cy: 640,
      teeth: 18,
      outerR: 112,
      innerR: 94,
      boreR: 22,
      spokes: 6,
      durationSec: 48,
      direction: 'ccw',
      opacity: 0.55,
    },
    {
      id: 'ml-small',
      cx: 58,
      cy: 390,
      teeth: 14,
      outerR: 68,
      innerR: 54,
      boreR: 14,
      spokes: 4,
      durationSec: 32,
      direction: 'cw',
      accentCrimson: true,
      opacity: 0.55,
    },
  ];

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 w-full h-full z-0 overflow-hidden select-none"
    >
      {/* Fine brushed vertical metal base + subtle radial crimson heat */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: `
            repeating-linear-gradient(
              90deg,
              rgba(255, 255, 255, 0.012) 0px,
              rgba(255, 255, 255, 0.012) 1px,
              transparent 1px,
              transparent 3px
            ),
            linear-gradient(125deg, rgba(255,255,255,0.025) 0%, transparent 32%, transparent 68%, rgba(220,38,38,0.06) 100%),
            radial-gradient(ellipse at 85% 15%, rgba(220, 38, 38, 0.16) 0%, transparent 45%),
            radial-gradient(ellipse at 12% 85%, rgba(220, 38, 38, 0.14) 0%, transparent 45%)
          `,
        }}
      />

      {/* Subtle etched tactical blueprint grid & diagonal plate seams */}
      <div
        className="absolute inset-0 opacity-35"
        style={{
          backgroundImage: `
            linear-gradient(rgba(255, 255, 255, 0.03) 1px, transparent 1px),
            linear-gradient(90deg, rgba(255, 255, 255, 0.03) 1px, transparent 1px)
          `,
          backgroundSize: '42px 42px',
          maskImage: 'radial-gradient(ellipse at center, black 35%, transparent 92%)',
          WebkitMaskImage: 'radial-gradient(ellipse at center, black 35%, transparent 92%)',
        }}
      />

      {/* Precision SVG interlocking mechanical gear train */}
      <svg
        ref={svgRef}
        viewBox="0 0 1000 1000"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 w-full h-full"
      >
        {/* Subtle structural link rails connecting gear axles */}
        <g stroke="rgba(148, 163, 184, 0.12)" strokeWidth="1.2" strokeDasharray="4 6">
          <line x1="905" y1="155" x2="742" y2="222" />
          <line x1="742" y1="222" x2="702" y2="75" />
          <line x1="95" y1="845" x2="282" y2="775" />
        </g>

        {/* Crosshair registration marks */}
        <g stroke="rgba(239, 68, 68, 0.22)" strokeWidth="1">
          <path d="M 480 48 L 520 48 M 500 28 L 500 68" />
          <path d="M 480 952 L 520 952 M 500 932 L 500 972" />
          <path d="M 48 500 L 88 500 M 68 480 L 68 520" />
        </g>

        {/* Moving interlocking gears */}
        {gears.map((g) => (
          <GearNode key={g.id} gear={g} />
        ))}
      </svg>
    </div>
  );
};
