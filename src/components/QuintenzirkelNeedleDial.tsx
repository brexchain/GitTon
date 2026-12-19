import React, { useEffect, useRef, useState } from 'react';
import { AveragerPhase } from '../audio/pitchDetector';
import {
  DetectedNoteInfo,
  GuitarStringSpec,
  QUINTENZIRKEL_SECTORS,
} from '../music/guitarTheory';

interface QuintenzirkelNeedleDialProps {
  theme: 'dark' | 'light';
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

const SECTOR_SPECTRUM = [
  '#f43f5e',
  '#f97316',
  '#f59e0b',
  '#eab308',
  '#84cc16',
  '#10b981',
  '#14b8a6',
  '#06b6d4',
  '#0ea5e9',
  '#6366f1',
  '#a855f7',
  '#ec4899',
] as const;

export const QuintenzirkelNeedleDial: React.FC<QuintenzirkelNeedleDialProps> = ({
  theme,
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

  const isDark = theme === 'dark';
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
    ? isDark
      ? '#64748b'
      : '#94a3b8'
    : isInTune
    ? isDark
      ? '#34d399'
      : '#059669'
    : isFlat
    ? isDark
      ? '#38bdf8'
      : '#0284c7'
    : isDark
    ? '#fb7185'
    : '#e11d48';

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
    <div className="flex flex-col justify-between h-full min-h-0 rounded-2xl border border-slate-200/90 bg-white dark:border-[#2C364D] dark:bg-gradient-to-b dark:from-[#1E2536] dark:to-[#171D2B] p-3 sm:p-4 overflow-hidden shadow-[0_6px_20px_-6px_rgba(15,23,42,0.08)] dark:shadow-[0_10px_28px_-8px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.07)]">
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <h2 className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
            Quintenzirkel &amp; Needle
          </h2>
          <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400 truncate">
            Post-pluck time-averaged dial
          </p>
        </div>
        <span
          className={`text-[11px] font-mono font-medium whitespace-nowrap shrink-0 ${
            phase === 'locked'
              ? 'text-emerald-600 dark:text-emerald-400'
              : phase === 'averaging'
              ? 'text-amber-600 dark:text-amber-300'
              : phase === 'transient'
              ? 'text-sky-600 dark:text-sky-400'
              : 'text-slate-400 dark:text-slate-500'
          }`}
        >
          {phaseText}
        </span>
      </div>

      <div className="relative flex-1 min-h-0 flex items-center justify-center py-1">
        <svg
          viewBox="0 0 360 360"
          className="h-full w-auto max-w-full max-h-[340px] select-none drop-shadow-[0_6px_18px_rgba(15,23,42,0.09)] dark:drop-shadow-[0_12px_24px_rgba(0,0,0,0.45)]"
        >
          <defs>
            <radialGradient id="dialBgDark" cx="50%" cy="35%" r="65%">
              <stop offset="0%" stopColor="#263147" />
              <stop offset="70%" stopColor="#161D2C" />
              <stop offset="100%" stopColor="#0F141F" />
            </radialGradient>
            <radialGradient id="dialBgLight" cx="50%" cy="35%" r="65%">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="76%" stopColor="#F5F7FC" />
              <stop offset="100%" stopColor="#E6ECF5" />
            </radialGradient>
            <radialGradient id="hubBgDark" cx="50%" cy="28%" r="72%">
              <stop offset="0%" stopColor="#1F2739" />
              <stop offset="100%" stopColor="#101521" />
            </radialGradient>
            <radialGradient id="hubBgLight" cx="50%" cy="25%" r="75%">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#F1F5F9" />
            </radialGradient>
          </defs>

          <circle
            cx={cx}
            cy={cy}
            r={168}
            fill={isDark ? 'url(#dialBgDark)' : 'url(#dialBgLight)'}
            stroke={isDark ? '#36425E' : '#D5DEEC'}
            strokeWidth="1.5"
          />
          <circle cx={cx} cy={cy} r={130} fill="none" stroke={isDark ? '#2B354C' : '#DFE6F2'} strokeWidth="1" />

          {QUINTENZIRKEL_SECTORS.map((sec) => {
            const centerAngle = sec.index * 30;
            const startAng = centerAngle - 14;
            const endAng = centerAngle + 14;
            const isMatched = activePitchClass === sec.pitchClass;
            const isTarget = targetString?.pitchClass === sec.pitchClass;
            const labelPt = polarToCartesian(cx, cy, 149, centerAngle);
            const spectrumHex = SECTOR_SPECTRUM[sec.index % SECTOR_SPECTRUM.length];

            const arcColor = isMatched
              ? isInTune
                ? '#10b981'
                : spectrumHex
              : isTarget
              ? spectrumHex
              : spectrumHex;

            const labelFill = isMatched
              ? isInTune
                ? isDark
                  ? '#34d399'
                  : '#047857'
                : isDark
                ? '#fde68a'
                : '#b45309'
              : isTarget
              ? isDark
                ? '#f8fafc'
                : '#0f172a'
              : isDark
              ? '#cbd5e1'
              : '#334155';

            return (
              <g key={sec.major}>
                <path
                  d={describeArc(cx, cy, 149, startAng, endAng)}
                  fill="none"
                  stroke={arcColor}
                  strokeWidth={isMatched ? 28 : 24}
                  strokeLinecap="butt"
                  opacity={
                    isMatched
                      ? isDark
                        ? 0.48
                        : 0.34
                      : isTarget
                      ? isDark
                        ? 0.24
                        : 0.2
                      : isDark
                      ? 0.13
                      : 0.11
                  }
                />
                <path
                  d={describeArc(cx, cy, 163, startAng, endAng)}
                  fill="none"
                  stroke={spectrumHex}
                  strokeWidth={isMatched ? 3.2 : 2}
                  strokeLinecap="round"
                  opacity={isMatched ? 0.95 : isTarget ? 0.75 : isDark ? 0.45 : 0.55}
                />
                <text
                  x={labelPt.x}
                  y={labelPt.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="font-display font-semibold"
                  fontSize={isMatched ? '14' : '12'}
                  fill={labelFill}
                >
                  {sec.major}
                </text>
              </g>
            );
          })}

          <path
            d={describeArc(cx, cy, 114, -55, 55)}
            fill="none"
            stroke={isDark ? '#2D374E' : '#DCE3EE'}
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
                  stroke={c === 0 ? '#10b981' : isDark ? '#54617A' : '#94A3B8'}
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
                    fill={c === 0 ? (isDark ? '#34d399' : '#059669') : isDark ? '#78859E' : '#64748B'}
                  >
                    {c > 0 ? `+${c}` : c}
                  </text>
                )}
              </g>
            );
          })}

          {hasReading && (
            <g transform={`rotate(${rawAngle} ${cx} ${cy})`} opacity={0.45}>
              <line
                x1={cx}
                y1={cy - 48}
                x2={cx}
                y2={cy - 117}
                stroke="#f59e0b"
                strokeWidth="1.6"
                strokeDasharray="3 3"
              />
            </g>
          )}

          <g transform={`rotate(${needleAngle} ${cx} ${cy})`}>
            <line
              x1={cx}
              y1={cy + 62}
              x2={cx}
              y2={cy + 46}
              stroke={isDark ? '#64748b' : '#94a3b8'}
              strokeWidth="3"
              strokeLinecap="round"
            />
            <polygon
              points={`${cx - 2.3},${cy - 54} ${cx + 2.3},${cy - 54} ${cx + 0.8},${cy - 116} ${cx - 0.8},${cy - 116}`}
              fill={needleColor}
            />
            <circle cx={cx} cy={cy - 114} r="2.6" fill={isDark ? '#ffffff' : '#141923'} />
          </g>

          <circle
            cx={cx}
            cy={cy}
            r={54}
            fill={isDark ? 'url(#hubBgDark)' : 'url(#hubBgLight)'}
            stroke={isDark ? '#36425E' : '#DCE2EE'}
            strokeWidth="1.5"
          />
          {progressFraction > 0 && (
            <path
              d={describeArc(cx, cy, 52, 0, Math.min(359.5, progressFraction * 360))}
              fill="none"
              stroke={phase === 'transient' ? '#0ea5e9' : phase === 'locked' ? '#10b981' : '#f59e0b'}
              strokeWidth="2.8"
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
            fill={
              hasReading
                ? isInTune
                  ? isDark
                    ? '#34d399'
                    : '#059669'
                  : isDark
                  ? '#f8fafc'
                  : '#141923'
                : isDark
                ? '#64748b'
                : '#94a3b8'
            }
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
              fill={hasReading ? (isDark ? '#94a3b8' : '#475569') : '#94a3b8'}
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
            fill={isDark ? '#78859E' : '#64748B'}
          >
            {hasReading ? `${averagedNote.frequency.toFixed(1)} Hz` : 'PLUCK'}
          </text>
        </svg>
      </div>

      <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-white/5 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
        <span>
          <span className="inline-block w-2.5 h-0.5 bg-amber-500 align-middle mr-1.5" />
          Dashed: Raw
        </span>
        <span>
          <span className="inline-block w-2.5 h-0.5 bg-emerald-500 align-middle mr-1.5" />
          Solid: Settled Avg
        </span>
      </div>
    </div>
  );
};
