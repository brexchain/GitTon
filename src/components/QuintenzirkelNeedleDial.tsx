import React, { useEffect, useRef, useState } from 'react';
import { AveragerPhase } from '../audio/pitchDetector';
import {
  DetectedNoteInfo,
  GuitarStringSpec,
  QUINTENZIRKEL_SECTORS,
} from '../music/guitarTheory';

interface QuintenzirkelNeedleDialProps {
  phase: AveragerPhase;
  rawCents: number;
  averagedCents: number;
  averagedNote: DetectedNoteInfo | null;
  targetString: GuitarStringSpec | null;
  settleProgress: number;
  averagingProgress: number;
  sampleCount: number;
  settleDelayMs: number;
  averagingWindowMs: number;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArcFlag} 0 ${end.x} ${end.y}`;
}

export const QuintenzirkelNeedleDial: React.FC<QuintenzirkelNeedleDialProps> = ({
  phase,
  rawCents,
  averagedCents,
  averagedNote,
  targetString,
  settleProgress,
  averagingProgress,
  sampleCount,
  settleDelayMs,
  averagingWindowMs,
}) => {
  const [needleAngle, setNeedleAngle] = useState(0);
  const angleRef = useRef(0);
  const velRef = useRef(0);
  const targetAngleRef = useRef(0);

  const hasReading = phase !== 'idle' && averagedNote !== null;
  const targetAngle = hasReading
    ? Math.max(-55, Math.min(55, (averagedCents / 50) * 55))
    : 0;
  targetAngleRef.current = targetAngle;

  useEffect(() => {
    let raf = 0;
    let lastTime = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const stiffness = 140;
      const damping = 18;
      const force = (targetAngleRef.current - angleRef.current) * stiffness;
      velRef.current += (force - velRef.current * damping) * dt;
      angleRef.current += velRef.current * dt;

      if (Math.abs(angleRef.current - targetAngleRef.current) > 0.04 || Math.abs(velRef.current) > 0.04) {
        setNeedleAngle(angleRef.current);
      } else if (angleRef.current !== targetAngleRef.current) {
        angleRef.current = targetAngleRef.current;
        setNeedleAngle(targetAngleRef.current);
      }
      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, []);

  const rawAngle = hasReading
    ? Math.max(-55, Math.min(55, (rawCents / 50) * 55))
    : 0;

  const isInTune = hasReading && Math.abs(averagedCents) <= 3.0;
  const isFlat = hasReading && averagedCents < -3.0;

  const activePitchClass = hasReading
    ? averagedNote.pitchClass
    : targetString?.pitchClass ?? null;

  const needleColor = !hasReading
    ? '#64748b'
    : isInTune
    ? '#10b981'
    : isFlat
    ? '#38bdf8'
    : '#f43f5e';

  const cx = 180;
  const cy = 180;

  const progressFraction =
    phase === 'idle'
      ? 0
      : phase === 'transient'
      ? settleProgress * 0.25
      : phase === 'averaging'
      ? 0.25 + averagingProgress * 0.75
      : 1;

  const phaseText =
    phase === 'idle'
      ? 'Listening'
      : phase === 'transient'
      ? `Guard ${settleDelayMs}ms`
      : phase === 'averaging'
      ? `Avg ${averagingWindowMs}ms (n=${sampleCount})`
      : 'Locked';

  return (
    <div className="flex flex-col justify-between h-full min-h-0 rounded-xl border border-[#1E222D] bg-[#12141C] p-3 sm:p-4 overflow-hidden">
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <h2 className="font-display text-sm sm:text-base font-semibold text-slate-100 truncate">
            Quintenzirkel &amp; Needle
          </h2>
          <p className="hidden sm:block text-xs text-slate-400 truncate">
            Post-pluck time-averaged dial
          </p>
        </div>
        <span
          className={`text-[11px] font-mono font-medium whitespace-nowrap shrink-0 ${
            phase === 'locked'
              ? 'text-emerald-400'
              : phase === 'averaging'
              ? 'text-amber-300'
              : phase === 'transient'
              ? 'text-sky-400'
              : 'text-slate-500'
          }`}
        >
          {phaseText}
        </span>
      </div>

      {/* Responsive SVG Container constrained cleanly within flex-1 min-h-0 */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center py-1">
        <svg
          viewBox="0 0 360 360"
          className="h-full w-auto max-w-full max-h-[340px] select-none"
        >
          <defs>
            <radialGradient id="dialBg" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#161925" />
              <stop offset="75%" stopColor="#0e1017" />
              <stop offset="100%" stopColor="#090a0e" />
            </radialGradient>
            <filter id="needleGlow" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="2.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <circle cx={cx} cy={cy} r={168} fill="url(#dialBg)" stroke="#232836" strokeWidth="1.5" />
          <circle cx={cx} cy={cy} r={130} fill="none" stroke="#1E222D" strokeWidth="1" />

          {QUINTENZIRKEL_SECTORS.map((sec) => {
            const centerAngle = sec.index * 30;
            const startAng = centerAngle - 14;
            const endAng = centerAngle + 14;
            const isMatched = activePitchClass === sec.pitchClass;
            const isTarget = targetString?.pitchClass === sec.pitchClass;
            const labelPt = polarToCartesian(cx, cy, 149, centerAngle);

            return (
              <g key={sec.major}>
                <path
                  d={describeArc(cx, cy, 149, startAng, endAng)}
                  fill="none"
                  stroke={
                    isMatched
                      ? isInTune
                        ? '#10b981'
                        : '#e5a93c'
                      : isTarget
                      ? '#475569'
                      : '#1b1f2b'
                  }
                  strokeWidth={isMatched ? 28 : 24}
                  strokeLinecap="butt"
                  opacity={isMatched ? 0.28 : 0.75}
                />
                <text
                  x={labelPt.x}
                  y={labelPt.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="font-display font-semibold"
                  fontSize={isMatched ? '14' : '12'}
                  fill={
                    isMatched
                      ? isInTune
                        ? '#34d399'
                        : '#fbbf24'
                      : isTarget
                      ? '#e2e8f0'
                      : '#94a3b8'
                  }
                >
                  {sec.major}
                </text>
              </g>
            );
          })}

          <path
            d={describeArc(cx, cy, 114, -55, 55)}
            fill="none"
            stroke="#242938"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <path
            d={describeArc(cx, cy, 114, -3.5, 3.5)}
            fill="none"
            stroke="#10b981"
            strokeWidth="6"
            strokeLinecap="round"
          />

          {[-50, -40, -30, -20, -10, 0, 10, 20, 30, 40, 50].map((c) => {
            const ang = (c / 50) * 55;
            const p1 = polarToCartesian(cx, cy, c % 25 === 0 || c === 0 ? 104 : 108, ang);
            const p2 = polarToCartesian(cx, cy, 120, ang);
            const textPt = polarToCartesian(cx, cy, 94, ang);
            return (
              <g key={c}>
                <line
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke={c === 0 ? '#10b981' : '#475569'}
                  strokeWidth={c === 0 ? 2.2 : 1.2}
                />
                {(c === -50 || c === -25 || c === 0 || c === 25 || c === 50) && (
                  <text
                    x={textPt.x}
                    y={textPt.y}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize="8.5"
                    className="font-mono"
                    fill={c === 0 ? '#34d399' : '#64748b'}
                  >
                    {c > 0 ? `+${c}` : c}
                  </text>
                )}
              </g>
            );
          })}

          {hasReading && (
            <g transform={`rotate(${rawAngle} ${cx} ${cy})`} opacity={0.35}>
              <line
                x1={cx}
                y1={cy - 48}
                x2={cx}
                y2={cy - 117}
                stroke="#f59e0b"
                strokeWidth="1.5"
                strokeDasharray="3 3"
              />
            </g>
          )}

          <g transform={`rotate(${needleAngle} ${cx} ${cy})`} filter="url(#needleGlow)">
            <line
              x1={cx}
              y1={cy + 62}
              x2={cx}
              y2={cy + 46}
              stroke="#475569"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <polygon
              points={`${cx - 2.2},${cy - 54} ${cx + 2.2},${cy - 54} ${cx + 0.7},${cy - 116} ${cx - 0.7},${cy - 116}`}
              fill={needleColor}
            />
            <circle cx={cx} cy={cy - 114} r="2.6" fill="#ffffff" />
          </g>

          <circle cx={cx} cy={cy} r={54} fill="#0B0D12" stroke="#222736" strokeWidth="1.5" />
          {progressFraction > 0 && (
            <path
              d={describeArc(cx, cy, 52, 0, Math.min(359.5, progressFraction * 360))}
              fill="none"
              stroke={phase === 'transient' ? '#38bdf8' : phase === 'locked' ? '#10b981' : '#e5a93c'}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          )}

          <text
            x={cx}
            y={cy - 6}
            textAnchor="middle"
            dominantBaseline="central"
            className="font-display font-bold"
            fontSize={hasReading ? '34' : '26'}
            fill={hasReading ? (isInTune ? '#34d399' : '#f8fafc') : '#475569'}
          >
            {hasReading
              ? averagedNote.noteName
              : targetString
              ? targetString.noteName
              : '--'}
          </text>
          {(hasReading || targetString) && (
            <text
              x={cx + 22}
              y={cy - 14}
              textAnchor="start"
              dominantBaseline="central"
              className="font-mono font-semibold"
              fontSize="13"
              fill={hasReading ? '#94a3b8' : '#475569'}
            >
              {hasReading ? averagedNote.octave : targetString?.octave}
            </text>
          )}

          <text
            x={cx}
            y={cy + 20}
            textAnchor="middle"
            dominantBaseline="central"
            className="font-mono font-semibold"
            fontSize="11.5"
            fill={needleColor}
          >
            {hasReading
              ? `${averagedCents >= 0 ? '+' : ''}${averagedCents.toFixed(1)}¢`
              : 'WAIT'}
          </text>
          <text
            x={cx}
            y={cy + 35}
            textAnchor="middle"
            dominantBaseline="central"
            className="font-mono"
            fontSize="9"
            fill="#64748b"
          >
            {hasReading ? `${averagedNote.frequency.toFixed(1)} Hz` : 'PLUCK'}
          </text>
        </svg>
      </div>

      <div className="flex items-center justify-between pt-2 border-t border-white/5 text-[11px] text-slate-400 shrink-0">
        <span>
          <span className="inline-block w-2.5 h-0.5 bg-amber-400 align-middle mr-1.5" />
          Dashed: Raw
        </span>
        <span>
          <span className="inline-block w-2.5 h-0.5 bg-emerald-400 align-middle mr-1.5" />
          Solid: Settled Avg
        </span>
      </div>
    </div>
  );
};
