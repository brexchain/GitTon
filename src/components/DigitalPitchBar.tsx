import React from 'react';
import { AveragerPhase } from '../audio/pitchDetector';
import { DetectedNoteInfo, GuitarStringSpec } from '../music/guitarTheory';

interface DigitalPitchBarProps {
  active: boolean;
  phase: AveragerPhase;
  rawCents: number;
  averagedCents: number;
  averagedNote: DetectedNoteInfo | null;
  targetString: GuitarStringSpec | null;
  a4Freq: number;
}

const SEGMENT_COUNT = 51;
const CENTER_INDEX = 25;

export const DigitalPitchBar: React.FC<DigitalPitchBarProps> = ({
  active,
  phase,
  rawCents,
  averagedCents,
  averagedNote,
  targetString,
  a4Freq,
}) => {
  const hasReading = phase !== 'idle' && averagedNote !== null;
  const clampedAvg = Math.max(-50, Math.min(50, averagedCents));
  const clampedRaw = Math.max(-50, Math.min(50, rawCents));

  const avgIndex = Math.round((clampedAvg + 50) / 2);
  const rawPercent = ((clampedRaw + 50) / 100) * 100;
  const avgPercent = ((clampedAvg + 50) / 100) * 100;

  const isInTune = hasReading && Math.abs(clampedAvg) <= 3.0;
  const isFlat = hasReading && clampedAvg < -3.0;
  const isSharp = hasReading && clampedAvg > 3.0;

  let statusLabel = 'READY · PLUCK';
  let statusColor = 'text-slate-500 dark:text-slate-400';
  if (hasReading) {
    if (phase === 'transient') {
      statusLabel = 'SETTLING PLUCK';
      statusColor = 'text-amber-600 dark:text-amber-300';
    } else if (isInTune) {
      statusLabel = phase === 'locked' ? 'IN TUNE · LOCKED' : 'IN TUNE';
      statusColor = 'text-emerald-600 dark:text-emerald-400';
    } else if (isFlat) {
      statusLabel = clampedAvg < -15 ? 'FLAT · TIGHTEN' : 'SLIGHTLY FLAT';
      statusColor = 'text-sky-600 dark:text-sky-400';
    } else if (isSharp) {
      statusLabel = clampedAvg > 15 ? 'SHARP · LOOSEN' : 'SLIGHTLY SHARP';
      statusColor = 'text-rose-600 dark:text-rose-400';
    }
  }

  const formattedCents = hasReading
    ? `${clampedAvg >= 0 ? '+' : ''}${clampedAvg.toFixed(1)}¢`
    : '0.0¢';

  return (
    <section
      aria-label="Digital horizontal pitch bar"
      className="w-full rounded-2xl border border-slate-200/90 bg-white dark:border-[#2C364D] dark:bg-gradient-to-b dark:from-[#1E2536] dark:to-[#171D2B] px-3 py-2 sm:px-4 sm:py-2.5 shrink-0 shadow-[0_6px_20px_-6px_rgba(15,23,42,0.08)] dark:shadow-[0_10px_28px_-8px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.07)]"
    >
      {/* Single-line Header Telemetry Row */}
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="hidden sm:inline text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
            Pitch Bar
          </span>
          <span aria-hidden="true" className="hidden sm:inline text-slate-300 dark:text-slate-600">·</span>
          <span className={`text-[11px] sm:text-xs font-mono font-semibold tracking-wide truncate ${statusColor}`}>
            {statusLabel}
          </span>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 text-[11px] sm:text-xs font-mono tabular-nums shrink-0">
          <span className="text-slate-800 dark:text-slate-100 font-semibold">
            {hasReading ? `${averagedNote.frequency.toFixed(1)}Hz` : '--.-Hz'}
          </span>
          <span className="hidden sm:inline text-slate-300 dark:text-slate-600">/</span>
          <span className="hidden sm:inline text-amber-600 dark:text-amber-300 font-medium">
            {hasReading
              ? `${averagedNote.targetFrequency.toFixed(1)}Hz`
              : targetString
              ? `${(a4Freq * Math.pow(2, (targetString.midi - 69) / 12)).toFixed(1)}Hz`
              : '--.-Hz'}
          </span>
          <span
            className={`text-xs sm:text-sm font-bold min-w-[54px] text-right ${
              !hasReading
                ? 'text-slate-400 dark:text-slate-500'
                : isInTune
                ? 'text-emerald-600 dark:text-emerald-400'
                : isFlat
                ? 'text-sky-600 dark:text-sky-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formattedCents}
          </span>
        </div>
      </div>

      {/* Horizontal Segmented LED Pitch Track */}
      <div className="relative pt-2 pb-3.5 sm:pb-4">
        {active && hasReading && (
          <div
            className="absolute top-0 -translate-x-1/2 transition-transform duration-75"
            style={{ left: `${rawPercent}%` }}
            title={`Instantaneous raw pitch: ${clampedRaw.toFixed(1)} cents`}
          >
            <div className="w-0 h-0 border-l-[4px] border-r-[4px] border-t-[5px] border-l-transparent border-r-transparent border-t-amber-500 dark:border-t-amber-300/85" />
          </div>
        )}

        <div className="grid grid-cols-51 gap-[1.5px] sm:gap-[2.5px] items-center h-6 sm:h-7 px-1 rounded-xl bg-slate-100/90 border border-slate-200/90 shadow-inner dark:bg-[#0F141F] dark:border-white/[0.06] dark:shadow-[inset_0_2px_6px_rgba(0,0,0,0.65)]">
          {Array.from({ length: SEGMENT_COUNT }, (_, idx) => {
            const distFromCenter = idx - CENTER_INDEX;
            const isCenterZone = Math.abs(distFromCenter) <= 1;
            const isBetweenAvgAndCenter =
              hasReading &&
              ((avgIndex <= CENTER_INDEX && idx >= avgIndex && idx <= CENTER_INDEX) ||
                (avgIndex >= CENTER_INDEX && idx <= avgIndex && idx >= CENTER_INDEX));
            const isExactAvgLed = hasReading && idx === avgIndex;

            let ledColor = 'bg-slate-200/90 dark:bg-[#232B3E]';
            if (isCenterZone && !hasReading) {
              ledColor = 'bg-emerald-200/80 border border-emerald-400/50 dark:bg-emerald-950/80 dark:border-emerald-500/25';
            }

            if (hasReading && (isBetweenAvgAndCenter || isExactAvgLed)) {
              if (Math.abs(distFromCenter) <= 1) {
                ledColor = 'bg-emerald-500 dark:bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.6)]';
              } else if (Math.abs(distFromCenter) <= 4) {
                ledColor = distFromCenter < 0 ? 'bg-teal-500 dark:bg-teal-400' : 'bg-amber-500 dark:bg-amber-400';
              } else if (distFromCenter < 0) {
                ledColor = Math.abs(distFromCenter) > 14 ? 'bg-sky-500' : 'bg-cyan-500 dark:bg-cyan-400';
              } else {
                ledColor = distFromCenter > 14 ? 'bg-rose-500' : 'bg-orange-500 dark:bg-orange-400';
              }
            }

            const barHeight =
              idx === CENTER_INDEX
                ? 'h-5 sm:h-5.5'
                : idx % 5 === 0
                ? 'h-3.5 sm:h-4'
                : 'h-2.5 sm:h-3';

            return (
              <div
                key={idx}
                className={`w-full rounded-[2px] transition-colors duration-75 ${barHeight} ${ledColor} ${
                  isExactAvgLed ? 'ring-1 ring-slate-900/50 dark:ring-white/80 scale-y-110' : ''
                }`}
              />
            );
          })}
        </div>

        {hasReading && (
          <div
            className="absolute bottom-1.5 sm:bottom-2 -translate-x-1/2 transition-all duration-100"
            style={{ left: `${avgPercent}%` }}
          >
            <div
              className={`w-1.5 h-1.5 rotate-45 ${
                isInTune ? 'bg-emerald-500 dark:bg-emerald-400' : isFlat ? 'bg-sky-500 dark:bg-sky-400' : 'bg-rose-500 dark:bg-rose-400'
              }`}
            />
          </div>
        )}

        <div className="flex items-center justify-between mt-1 px-0.5 text-[9px] sm:text-[10px] font-mono text-slate-400 dark:text-slate-500 leading-none">
          <span>-50¢</span>
          <span>-25¢</span>
          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">0¢</span>
          <span>+25¢</span>
          <span>+50¢</span>
        </div>
      </div>
    </section>
  );
};
