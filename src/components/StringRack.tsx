import React from 'react';
import { Check, Lock, RotateCcw, Volume2, Waves } from 'lucide-react';
import {
  COURSE_ACCENTS,
  GuitarStringSpec,
  InstrumentMode,
  midiToFreq,
} from '../music/guitarTheory';

interface StringRackProps {
  instrument: InstrumentMode;
  strings: GuitarStringSpec[];
  guidedStringId: string | null;
  activeStringId: string | null;
  tunedIds: Set<string>;
  a4Freq: number;
  compact?: boolean;
  onToggleGuidedString: (spec: GuitarStringSpec) => void;
  onPlayReference: (spec: GuitarStringSpec) => void;
  onSimulateOutOfTunePluck: (spec: GuitarStringSpec) => void;
  onResetTuned: () => void;
}

export const StringRack: React.FC<StringRackProps> = ({
  instrument,
  strings,
  guidedStringId,
  activeStringId,
  tunedIds,
  a4Freq,
  compact = false,
  onToggleGuidedString,
  onPlayReference,
  onSimulateOutOfTunePluck,
  onResetTuned,
}) => {
  const courses = [6, 5, 4, 3, 2, 1];
  const tunedCount = strings.filter((s) => tunedIds.has(s.id)).length;

  return (
    <section
      id="string-guide"
      aria-label="Guitar string course selector"
      className={`rounded-2xl border border-slate-200/90 bg-white dark:border-[#2C364D] dark:bg-gradient-to-b dark:from-[#1E2536] dark:to-[#171D2B] flex flex-col justify-between shadow-[0_6px_20px_-6px_rgba(15,23,42,0.08)] dark:shadow-[0_10px_28px_-8px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.07)] ${
        compact ? 'p-3 shrink-0' : 'h-full min-h-0 p-3 sm:p-4 overflow-hidden'
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
            {instrument === '12-string' ? '12-String Paired Courses' : '6-String Acoustic'}
          </h2>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {tunedCount}/{strings.length} tuned
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden lg:inline text-xs text-slate-500 dark:text-slate-400">
            Tap string to lock · Speaker plays tone · Wave simulates pluck
          </span>
          {tunedCount > 0 && (
            <button
              type="button"
              onClick={onResetTuned}
              className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-600 hover:text-slate-900 dark:border-white/10 dark:bg-[#242C3F] dark:text-slate-300 dark:hover:text-white active:scale-[0.97] transition-all whitespace-nowrap shrink-0 shadow-xs"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      <div
        className={`grid gap-2 ${
          compact
            ? 'grid-cols-6'
            : 'grid-cols-2 flex-1 min-h-0 auto-rows-fr'
        }`}
      >
        {courses.map((courseNum) => {
          const courseStrings = strings.filter((s) => s.course === courseNum);
          const accent = COURSE_ACCENTS[courseNum] ?? { hex: '#F59E0B', name: 'Gold' };

          return (
            <div
              key={courseNum}
              className={`rounded-xl border border-slate-200/80 bg-slate-50/80 dark:border-white/[0.06] dark:bg-[#121723]/90 shadow-inner dark:shadow-[inset_0_1px_4px_rgba(0,0,0,0.45)] flex flex-col justify-center ${
                compact ? 'p-2 gap-1' : 'p-2 gap-1.5'
              }`}
            >
              <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 dark:text-slate-400 leading-none">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      backgroundColor: accent.hex,
                      boxShadow: `0 0 8px ${accent.hex}80`,
                    }}
                  />
                  <span>Course {courseNum}</span>
                </span>
                {instrument === '12-string' && (
                  <span style={{ color: accent.hex }} className="font-semibold">
                    {courseNum >= 3 ? 'Oct' : 'Uni'}
                  </span>
                )}
              </div>

              <div className="flex flex-col gap-1">
                {courseStrings.map((spec) => {
                  const isGuided = guidedStringId === spec.id;
                  const isActive = activeStringId === spec.id;
                  const isTuned = tunedIds.has(spec.id);
                  const freq = midiToFreq(spec.midi, a4Freq);

                  return (
                    <div
                      key={spec.id}
                      className={`flex items-center justify-between gap-1 rounded-lg border transition-all ${
                        compact ? 'px-2 py-1' : 'px-2 py-0.5 min-h-[40px]'
                      } ${
                        isGuided
                          ? 'bg-amber-50/90 border-amber-400 text-amber-950 shadow-xs dark:bg-amber-500/18 dark:border-amber-400/70 dark:text-amber-100 dark:shadow-[0_0_14px_-4px_rgba(245,158,11,0.4)]'
                          : isActive
                          ? 'bg-sky-50/90 border-sky-400 text-sky-950 shadow-xs dark:bg-sky-500/18 dark:border-sky-400/60 dark:text-slate-100 dark:shadow-[0_0_14px_-4px_rgba(14,165,233,0.4)]'
                          : isTuned
                          ? 'bg-emerald-50/90 border-emerald-400/70 text-emerald-950 shadow-xs dark:bg-emerald-500/18 dark:border-emerald-500/50 dark:text-emerald-100 dark:shadow-[0_0_14px_-4px_rgba(16,185,129,0.4)]'
                          : 'bg-white border-slate-200/90 text-slate-800 hover:border-slate-300 shadow-xs dark:bg-[#1E2537] dark:border-white/[0.08] dark:text-slate-100 dark:hover:border-white/20 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onToggleGuidedString(spec)}
                        className={`flex items-center gap-1.5 text-left min-w-0 flex-1 active:scale-[0.98] transition-transform ${
                          compact ? 'py-0.5' : 'min-h-[38px]'
                        }`}
                        title={`Lock tuner to ${spec.label} (${freq.toFixed(2)} Hz)`}
                      >
                        <span
                          aria-hidden="true"
                          className="w-1.5 h-3.5 rounded-full shrink-0"
                          style={{ backgroundColor: accent.hex }}
                        />
                        <span className="font-display font-bold text-xs sm:text-sm leading-none">
                          {spec.label}
                        </span>
                        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                          {instrument === '12-string'
                            ? spec.role === 'octave'
                              ? 'Oct'
                              : spec.role === 'fundamental'
                              ? 'Bass'
                              : 'Uni'
                            : `${freq.toFixed(0)}Hz`}
                        </span>
                        {isGuided && <Lock className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />}
                        {!isGuided && isTuned && <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />}
                      </button>

                      <div className="flex items-center shrink-0">
                        <button
                          type="button"
                          onClick={() => onPlayReference(spec)}
                          title={`Play clean ${spec.label} reference tone`}
                          className={`rounded-md text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:text-slate-400 dark:hover:text-amber-300 dark:hover:bg-white/10 active:scale-95 transition-all flex items-center justify-center ${
                            compact ? 'p-1' : 'min-w-[34px] min-h-[36px]'
                          }`}
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onSimulateOutOfTunePluck(spec)}
                          title={`Simulate out-of-tune pluck on ${spec.label}`}
                          className={`rounded-md text-slate-500 hover:text-sky-600 hover:bg-sky-50 dark:text-slate-400 dark:hover:text-sky-300 dark:hover:bg-white/10 active:scale-95 transition-all flex items-center justify-center ${
                            compact ? 'p-1' : 'min-w-[34px] min-h-[36px]'
                          }`}
                        >
                          <Waves className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
