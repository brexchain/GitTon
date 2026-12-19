import React, { useState } from 'react';
import { Volume2 } from 'lucide-react';
import {
  CHORD_VOICINGS,
  ChordDiagram,
  ChordMatch,
  InstrumentMode,
  QUINTENZIRKEL_SECTORS,
} from '../music/guitarTheory';

interface ChordWheelProps {
  theme: 'dark' | 'light';
  chroma: number[];
  detectedChord: ChordMatch | null;
  instrument: InstrumentMode;
  onStrumChord: (chord: ChordDiagram) => void;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function wedgePath(cx: number, cy: number, rIn: number, rOut: number, startAngle: number, endAngle: number) {
  const p1 = polarToCartesian(cx, cy, rOut, startAngle);
  const p2 = polarToCartesian(cx, cy, rOut, endAngle);
  const p3 = polarToCartesian(cx, cy, rIn, endAngle);
  const p4 = polarToCartesian(cx, cy, rIn, startAngle);
  return `M ${p1.x} ${p1.y} A ${rOut} ${rOut} 0 0 1 ${p2.x} ${p2.y} L ${p3.x} ${p3.y} A ${rIn} ${rIn} 0 0 0 ${p4.x} ${p4.y} Z`;
}

const CHORD_SPECTRUM = [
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

export const ChordWheel: React.FC<ChordWheelProps> = ({
  theme,
  chroma,
  detectedChord,
  instrument,
  onStrumChord,
}) => {
  const [selectedChordName, setSelectedChordName] = useState<string>('G');
  const [selectedKeyIndex, setSelectedKeyIndex] = useState<number>(1);

  const isDark = theme === 'dark';
  const activeDiagram = CHORD_VOICINGS[selectedChordName] ?? CHORD_VOICINGS.G;

  const ivIndex = (selectedKeyIndex + 11) % 12;
  const vIndex = (selectedKeyIndex + 1) % 12;

  const cx = 155;
  const cy = 155;

  return (
    <div className="flex flex-col justify-between h-full min-h-0 rounded-2xl border border-slate-200/90 bg-white dark:border-[#2C364D] dark:bg-gradient-to-b dark:from-[#1E2536] dark:to-[#171D2B] p-3 sm:p-4 overflow-hidden shadow-[0_6px_20px_-6px_rgba(15,23,42,0.08)] dark:shadow-[0_10px_28px_-8px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.07)]">
      <div className="flex items-start justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <h2 className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
            Chord Wheel
          </h2>
          <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400 truncate">
            Live chord sensing &amp; {instrument === '12-string' ? '12-string' : 'acoustic'} voicings
          </p>
        </div>
        {detectedChord ? (
          <div className="text-right shrink-0">
            <span className="text-[10px] font-mono uppercase tracking-wider text-emerald-600 dark:text-emerald-400 block leading-none">
              Detected
            </span>
            <span className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
              {detectedChord.label}
            </span>
          </div>
        ) : (
          <div className="text-right shrink-0">
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 dark:text-slate-500 block leading-none">
              Key
            </span>
            <span className="font-display text-xs sm:text-sm font-semibold text-amber-600 dark:text-amber-300">
              {QUINTENZIRKEL_SECTORS[selectedKeyIndex].major} / {QUINTENZIRKEL_SECTORS[selectedKeyIndex].minor}
            </span>
          </div>
        )}
      </div>

      <div className="flex-1 min-h-0 flex items-center justify-center py-1">
        <svg
          viewBox="0 0 310 310"
          className="h-full w-auto max-w-full max-h-[275px] select-none drop-shadow-[0_6px_16px_rgba(15,23,42,0.08)] dark:drop-shadow-[0_12px_22px_rgba(0,0,0,0.45)]"
        >
          <defs>
            <radialGradient id="chordHubDark" cx="50%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#222B3F" />
              <stop offset="100%" stopColor="#111622" />
            </radialGradient>
            <radialGradient id="chordHubLight" cx="50%" cy="25%" r="75%">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#F1F5F9" />
            </radialGradient>
          </defs>

          {QUINTENZIRKEL_SECTORS.map((sec) => {
            const start = sec.index * 30 - 14.5;
            const end = sec.index * 30 + 14.5;
            const mid = sec.index * 30;

            const chromaEnergy = chroma[sec.pitchClass] ?? 0;
            const minorEnergy = chroma[sec.minorPitchClass] ?? 0;
            const spectrumHex = CHORD_SPECTRUM[sec.index % CHORD_SPECTRUM.length];

            const isSelectedMaj = selectedChordName === sec.major;
            const isSelectedMin = selectedChordName === sec.minor;
            const isDetectedMaj =
              detectedChord &&
              detectedChord.rootPitchClass === sec.pitchClass &&
              (detectedChord.quality === 'maj' || detectedChord.quality === '7' || detectedChord.quality === 'maj7');
            const isDetectedMin =
              detectedChord &&
              detectedChord.rootPitchClass === sec.minorPitchClass &&
              (detectedChord.quality === 'min' || detectedChord.quality === 'min7');

            const isRoot = sec.index === selectedKeyIndex;
            const isSubdom = sec.index === ivIndex;
            const isDom = sec.index === vIndex;
            const isDiatonicMaj = isRoot || isSubdom || isDom;
            const isDiatonicMin = isRoot || isSubdom || isDom;

            const majText = polarToCartesian(cx, cy, 122, mid);
            const minText = polarToCartesian(cx, cy, 84, mid);
            const dimText = polarToCartesian(cx, cy, 52, mid);

            const wedgeStroke = isDark ? '#111622' : '#FFFFFF';
            const majFill = isDetectedMaj
              ? '#10b981'
              : isSelectedMaj
              ? '#f59e0b'
              : chromaEnergy > 0.58
              ? '#0ea5e9'
              : isDiatonicMaj
              ? spectrumHex
              : isDark
              ? '#1E2538'
              : '#F1F5F9';

            const majOpacity =
              isDetectedMaj || isSelectedMaj
                ? 0.96
                : chromaEnergy > 0.58
                ? 0.45 + chromaEnergy * 0.35
                : isDiatonicMaj
                ? isDark
                  ? 0.28
                  : 0.2
                : 1;

            const minFill = isDetectedMin
              ? '#10b981'
              : isSelectedMin
              ? '#f59e0b'
              : minorEnergy > 0.62
              ? '#38bdf8'
              : isDiatonicMin
              ? spectrumHex
              : isDark
              ? '#171E2E'
              : '#F8FAFC';

            const minOpacity =
              isDetectedMin || isSelectedMin
                ? 0.96
                : isDiatonicMin
                ? isDark
                  ? 0.2
                  : 0.14
                : 1;

            return (
              <g key={sec.major}>
                <path
                  d={wedgePath(cx, cy, 101, 143, start, end)}
                  fill={majFill}
                  fillOpacity={majOpacity}
                  stroke={wedgeStroke}
                  strokeWidth="1.5"
                  className="cursor-pointer transition-opacity hover:opacity-85"
                  onClick={() => {
                    setSelectedChordName(sec.major);
                    setSelectedKeyIndex(sec.index);
                  }}
                />
                <path
                  d={wedgePath(cx, cy, 141, 144.5, start, end)}
                  fill={spectrumHex}
                  fillOpacity={isDetectedMaj || isSelectedMaj || isDiatonicMaj ? 0.9 : isDark ? 0.45 : 0.55}
                  className="pointer-events-none"
                />
                <text
                  x={majText.x}
                  y={majText.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="pointer-events-none font-display font-semibold"
                  fontSize="13"
                  fill={
                    isDetectedMaj || isSelectedMaj
                      ? '#0f172a'
                      : isDiatonicMaj
                      ? isDark
                        ? '#f8fafc'
                        : '#0f172a'
                      : isDark
                      ? '#a5b4fc'
                      : '#475569'
                  }
                >
                  {sec.major}
                </text>

                <path
                  d={wedgePath(cx, cy, 67, 100, start, end)}
                  fill={minFill}
                  fillOpacity={minOpacity}
                  stroke={wedgeStroke}
                  strokeWidth="1.5"
                  className="cursor-pointer transition-opacity hover:opacity-85"
                  onClick={() => {
                    setSelectedChordName(sec.minor);
                    setSelectedKeyIndex(sec.index);
                  }}
                />
                <text
                  x={minText.x}
                  y={minText.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="pointer-events-none font-sans font-medium"
                  fontSize="10.5"
                  fill={
                    isDetectedMin || isSelectedMin
                      ? '#0f172a'
                      : isDiatonicMin
                      ? isDark
                        ? '#f1f5f9'
                        : '#1e293b'
                      : isDark
                      ? '#7b879c'
                      : '#64748b'
                  }
                >
                  {sec.minor}
                </text>

                <path
                  d={wedgePath(cx, cy, 38, 66, start, end)}
                  fill={isDark ? '#141926' : '#F1F5F9'}
                  stroke={wedgeStroke}
                  strokeWidth="1.2"
                />
                <text
                  x={dimText.x}
                  y={dimText.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="pointer-events-none font-mono"
                  fontSize="8.5"
                  fill={
                    isRoot
                      ? isDark
                        ? '#fbbf24'
                        : '#d97706'
                      : isSubdom || isDom
                      ? isDark
                        ? '#34d399'
                        : '#059669'
                      : isDark
                      ? '#64748b'
                      : '#94a3b8'
                  }
                >
                  {isRoot ? 'I' : isSubdom ? 'IV' : isDom ? 'V' : sec.accidentals}
                </text>
              </g>
            );
          })}

          <circle
            cx={cx}
            cy={cy}
            r={35}
            fill={isDark ? 'url(#chordHubDark)' : 'url(#chordHubLight)'}
            stroke={isDark ? '#36425E' : '#DCE2EE'}
            strokeWidth="1.5"
          />
          <text
            x={cx}
            y={cy - 4}
            textAnchor="middle"
            dominantBaseline="central"
            className="font-display font-bold"
            fontSize="18"
            fill={
              detectedChord
                ? isDark
                  ? '#34d399'
                  : '#059669'
                : isDark
                ? '#f8fafc'
                : '#141923'
            }
          >
            {detectedChord ? detectedChord.label : activeDiagram.label}
          </text>
          <text
            x={cx}
            y={cy + 14}
            textAnchor="middle"
            dominantBaseline="central"
            className="font-mono"
            fontSize="8.5"
            fill={isDark ? '#78859E' : '#64748B'}
          >
            {(detectedChord ? detectedChord.notes : activeDiagram.notes).join('·')}
          </text>
        </svg>
      </div>

      {/* Selected Acoustic Chord Voicing Card + Strum Action */}
      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-white/[0.06] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <svg viewBox="0 0 84 62" className="w-[68px] h-[50px] shrink-0">
            {activeDiagram.baseFret > 1 ? (
              <text x="4" y="21" fontSize="8" fill={isDark ? '#94a3b8' : '#64748b'} className="font-mono">
                {activeDiagram.baseFret}fr
              </text>
            ) : (
              <line x1="16" y1="12" x2="76" y2="12" stroke={isDark ? '#e2e8f0' : '#1e293b'} strokeWidth="2.5" />
            )}
            {[0, 1, 2, 3, 4].map((f) => (
              <line
                key={f}
                x1="16"
                y1={12 + f * 11}
                x2="76"
                y2={12 + f * 11}
                stroke={isDark ? '#334155' : '#cbd5e1'}
                strokeWidth="1"
              />
            ))}
            {[0, 1, 2, 3, 4, 5].map((s) => {
              const x = 16 + s * 12;
              const fretVal = activeDiagram.frets[s];
              const relFret = fretVal - activeDiagram.baseFret + 1;
              return (
                <g key={s}>
                  <line x1={x} y1="12" x2={x} y2="56" stroke={isDark ? '#475569' : '#94a3b8'} strokeWidth="1" />
                  {fretVal === -1 && (
                    <text x={x} y="7" textAnchor="middle" fontSize="7.5" fill="#f43f5e" className="font-mono">
                      x
                    </text>
                  )}
                  {fretVal === 0 && (
                    <circle cx={x} cy="5" r="2.3" fill="none" stroke="#10b981" strokeWidth="1.2" />
                  )}
                  {fretVal > 0 && relFret >= 1 && relFret <= 4 && (
                    <circle cx={x} cy={12 + (relFret - 0.5) * 11} r="3.8" fill="#f59e0b" />
                  )}
                </g>
              );
            })}
          </svg>

          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
              {activeDiagram.label} Voicing
            </div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
              {activeDiagram.notes.join(' · ')}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onStrumChord(activeDiagram)}
          className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-1.5 rounded-xl bg-gradient-to-b from-amber-400 to-orange-500 text-slate-950 font-semibold text-xs shadow-[0_6px_14px_-4px_rgba(245,158,11,0.55),inset_0_1px_0_rgba(255,255,255,0.4)] hover:brightness-105 active:scale-[0.97] transition-all whitespace-nowrap shrink-0"
        >
          <Volume2 className="w-3.5 h-3.5" />
          <span>Strum</span>
        </button>
      </div>
    </div>
  );
};
