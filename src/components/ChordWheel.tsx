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

export const ChordWheel: React.FC<ChordWheelProps> = ({
  chroma,
  detectedChord,
  instrument,
  onStrumChord,
}) => {
  const [selectedChordName, setSelectedChordName] = useState<string>('G');
  const [selectedKeyIndex, setSelectedKeyIndex] = useState<number>(1);

  const activeDiagram = CHORD_VOICINGS[selectedChordName] ?? CHORD_VOICINGS.G;

  const ivIndex = (selectedKeyIndex + 11) % 12;
  const vIndex = (selectedKeyIndex + 1) % 12;

  const cx = 155;
  const cy = 155;

  return (
    <div className="flex flex-col justify-between h-full min-h-0 rounded-xl border border-[#1E222D] bg-[#12141C] p-3 sm:p-4 overflow-hidden">
      <div className="flex items-start justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <h2 className="font-display text-sm sm:text-base font-semibold text-slate-100 truncate">
            Chord Wheel
          </h2>
          <p className="hidden sm:block text-xs text-slate-400 truncate">
            Live chord sensing &amp; {instrument === '12-string' ? '12-string' : 'acoustic'} voicings
          </p>
        </div>
        {detectedChord ? (
          <div className="text-right shrink-0">
            <span className="text-[10px] font-mono uppercase tracking-wider text-emerald-400 block leading-none">
              Detected
            </span>
            <span className="font-display text-sm sm:text-base font-bold text-slate-100">
              {detectedChord.label}
            </span>
          </div>
        ) : (
          <div className="text-right shrink-0">
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 block leading-none">
              Key
            </span>
            <span className="font-display text-xs sm:text-sm font-semibold text-amber-300">
              {QUINTENZIRKEL_SECTORS[selectedKeyIndex].major} / {QUINTENZIRKEL_SECTORS[selectedKeyIndex].minor}
            </span>
          </div>
        )}
      </div>

      {/* Responsive SVG Wheel constrained cleanly inside flex-1 min-h-0 */}
      <div className="flex-1 min-h-0 flex items-center justify-center py-1">
        <svg viewBox="0 0 310 310" className="h-full w-auto max-w-full max-h-[275px] select-none">
          {QUINTENZIRKEL_SECTORS.map((sec) => {
            const start = sec.index * 30 - 14.5;
            const end = sec.index * 30 + 14.5;
            const mid = sec.index * 30;

            const chromaEnergy = chroma[sec.pitchClass] ?? 0;
            const minorEnergy = chroma[sec.minorPitchClass] ?? 0;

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

            const isDiatonicMaj = sec.index === selectedKeyIndex || sec.index === ivIndex || sec.index === vIndex;
            const isDiatonicMin = sec.index === selectedKeyIndex || sec.index === ivIndex || sec.index === vIndex;

            const majText = polarToCartesian(cx, cy, 122, mid);
            const minText = polarToCartesian(cx, cy, 84, mid);
            const dimText = polarToCartesian(cx, cy, 52, mid);

            return (
              <g key={sec.major}>
                <path
                  d={wedgePath(cx, cy, 101, 143, start, end)}
                  fill={
                    isDetectedMaj
                      ? '#10b981'
                      : isSelectedMaj
                      ? '#e5a93c'
                      : chromaEnergy > 0.58
                      ? '#0ea5e9'
                      : isDiatonicMaj
                      ? '#1c2333'
                      : '#141722'
                  }
                  fillOpacity={
                    isDetectedMaj || isSelectedMaj
                      ? 0.92
                      : chromaEnergy > 0.58
                      ? 0.35 + chromaEnergy * 0.35
                      : 1
                  }
                  stroke="#090a0e"
                  strokeWidth="1.5"
                  className="cursor-pointer transition-opacity hover:opacity-85"
                  onClick={() => {
                    setSelectedChordName(sec.major);
                    setSelectedKeyIndex(sec.index);
                  }}
                />
                <text
                  x={majText.x}
                  y={majText.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="pointer-events-none font-display font-semibold"
                  fontSize="13"
                  fill={isDetectedMaj || isSelectedMaj ? '#090a0e' : isDiatonicMaj ? '#f8fafc' : '#94a3b8'}
                >
                  {sec.major}
                </text>

                <path
                  d={wedgePath(cx, cy, 67, 100, start, end)}
                  fill={
                    isDetectedMin
                      ? '#10b981'
                      : isSelectedMin
                      ? '#e5a93c'
                      : minorEnergy > 0.62
                      ? '#38bdf8'
                      : isDiatonicMin
                      ? '#181e2c'
                      : '#10131c'
                  }
                  fillOpacity={isDetectedMin || isSelectedMin ? 0.92 : 1}
                  stroke="#090a0e"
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
                  fill={isDetectedMin || isSelectedMin ? '#090a0e' : isDiatonicMin ? '#e2e8f0' : '#7b879c'}
                >
                  {sec.minor}
                </text>

                <path
                  d={wedgePath(cx, cy, 38, 66, start, end)}
                  fill="#0d0f16"
                  stroke="#090a0e"
                  strokeWidth="1.2"
                />
                <text
                  x={dimText.x}
                  y={dimText.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="pointer-events-none font-mono"
                  fontSize="8.5"
                  fill={sec.index === selectedKeyIndex ? '#fbbf24' : '#475569'}
                >
                  {sec.index === selectedKeyIndex
                    ? 'I'
                    : sec.index === ivIndex
                    ? 'IV'
                    : sec.index === vIndex
                    ? 'V'
                    : sec.accidentals}
                </text>
              </g>
            );
          })}

          <circle cx={cx} cy={cy} r={35} fill="#090A0E" stroke="#222736" strokeWidth="1.5" />
          <text
            x={cx}
            y={cy - 4}
            textAnchor="middle"
            dominantBaseline="central"
            className="font-display font-bold"
            fontSize="18"
            fill={detectedChord ? '#34d399' : '#f8fafc'}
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
            fill="#64748b"
          >
            {(detectedChord ? detectedChord.notes : activeDiagram.notes).join('·')}
          </text>
        </svg>
      </div>

      {/* Selected Acoustic Chord Voicing Card + Strum Action */}
      <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/5 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <svg viewBox="0 0 84 62" className="w-[68px] h-[50px] shrink-0">
            {activeDiagram.baseFret > 1 ? (
              <text x="4" y="21" fontSize="8" fill="#94a3b8" className="font-mono">
                {activeDiagram.baseFret}fr
              </text>
            ) : (
              <line x1="16" y1="12" x2="76" y2="12" stroke="#e2e8f0" strokeWidth="2.5" />
            )}
            {[0, 1, 2, 3, 4].map((f) => (
              <line
                key={f}
                x1="16"
                y1={12 + f * 11}
                x2="76"
                y2={12 + f * 11}
                stroke="#334155"
                strokeWidth="1"
              />
            ))}
            {[0, 1, 2, 3, 4, 5].map((s) => {
              const x = 16 + s * 12;
              const fretVal = activeDiagram.frets[s];
              const relFret = fretVal - activeDiagram.baseFret + 1;
              return (
                <g key={s}>
                  <line x1={x} y1="12" x2={x} y2="56" stroke="#475569" strokeWidth="1" />
                  {fretVal === -1 && (
                    <text x={x} y="7" textAnchor="middle" fontSize="7.5" fill="#f43f5e" className="font-mono">
                      x
                    </text>
                  )}
                  {fretVal === 0 && (
                    <circle cx={x} cy="5" r="2.3" fill="none" stroke="#34d399" strokeWidth="1.2" />
                  )}
                  {fretVal > 0 && relFret >= 1 && relFret <= 4 && (
                    <circle cx={x} cy={12 + (relFret - 0.5) * 11} r="3.8" fill="#e5a93c" />
                  )}
                </g>
              );
            })}
          </svg>

          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-200 truncate">
              {activeDiagram.label} Voicing
            </div>
            <div className="text-[11px] font-mono text-slate-400 truncate">
              {activeDiagram.notes.join(' · ')}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onStrumChord(activeDiagram)}
          className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-lg bg-[#1C202E] border border-white/10 text-xs font-medium text-amber-300 hover:bg-[#252B3D] hover:text-amber-200 transition-colors whitespace-nowrap shrink-0"
        >
          <Volume2 className="w-3.5 h-3.5" />
          <span>Strum</span>
        </button>
      </div>
    </div>
  );
};
