import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Disc,
  Gauge,
  Guitar,
  Mic,
  MicOff,
  Minus,
  Plus,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { AcousticSynthEngine } from './audio/guitarSynth';
import { PitchTelemetry, PostPluckPitchEngine } from './audio/pitchDetector';
import { ChordWheel } from './components/ChordWheel';
import { DigitalPitchBar } from './components/DigitalPitchBar';
import { QuintenzirkelNeedleDial } from './components/QuintenzirkelNeedleDial';
import { StringRack } from './components/StringRack';
import { ThreeAcousticStage } from './components/ThreeAcousticStage';
import {
  ChordDiagram,
  GuitarStringSpec,
  InstrumentMode,
  TUNING_PRESETS,
} from './music/guitarTheory';

type MobileTab = 'dial' | 'stage' | 'chords' | 'strings';

const INITIAL_TELEMETRY: PitchTelemetry = {
  active: false,
  rms: 0,
  clarity: 0,
  phase: 'idle',
  settleProgress: 0,
  averagingProgress: 0,
  sampleCount: 0,
  rawNote: null,
  averagedNote: null,
  rawCents: 0,
  averagedCents: 0,
  targetString: null,
  chroma: new Array(12).fill(0),
  detectedChord: null,
  waveform: new Array(64).fill(0),
};

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true,
  );

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return isDesktop;
}

export default function App() {
  const isDesktop = useIsDesktop();
  const [mobileTab, setMobileTab] = useState<MobileTab>('dial');
  const [instrument, setInstrument] = useState<InstrumentMode>('6-string');
  const [presetId, setPresetId] = useState<string>('std-6');
  const [guidedStringId, setGuidedStringId] = useState<string | null>(null);
  const [a4Freq, setA4Freq] = useState<number>(440);
  const [settleDelayMs, setSettleDelayMs] = useState<number>(140);
  const [averagingWindowMs, setAveragingWindowMs] = useState<number>(450);

  const [micActive, setMicActive] = useState<boolean>(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<PitchTelemetry>(INITIAL_TELEMETRY);
  const [tunedIds, setTunedIds] = useState<Set<string>>(() => new Set());
  const [showCalibration, setShowCalibration] = useState<boolean>(false);

  const availablePresets = useMemo(
    () => TUNING_PRESETS.filter((p) => p.instrument === instrument),
    [instrument],
  );

  const activePreset = useMemo(
    () => availablePresets.find((p) => p.id === presetId) ?? availablePresets[0],
    [availablePresets, presetId],
  );

  const guidedString = useMemo(
    () => activePreset.strings.find((s) => s.id === guidedStringId) ?? null,
    [activePreset, guidedStringId],
  );

  // Audio & DSP Refs
  const engineRef = useRef<PostPluckPitchEngine>(new PostPluckPitchEngine());
  const synthRef = useRef<AcousticSynthEngine | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const synthAnalyserRef = useRef<AnalyserNode | null>(null);
  const lockTimerRef = useRef<{ id: string | null; since: number }>({ id: null, since: 0 });

  const configRef = useRef({
    a4Freq,
    settleDelayMs,
    averagingWindowMs,
    guidedString,
    allStrings: activePreset.strings,
  });
  configRef.current = {
    a4Freq,
    settleDelayMs,
    averagingWindowMs,
    guidedString,
    allStrings: activePreset.strings,
  };

  const getSynth = useCallback(() => {
    if (!synthRef.current) {
      synthRef.current = new AcousticSynthEngine();
    }
    const ctx = synthRef.current.getAudioContext();
    if (!synthAnalyserRef.current) {
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      analyser.smoothingTimeConstant = 0;
      synthAnalyserRef.current = analyser;
    }
    return { synth: synthRef.current, analyser: synthAnalyserRef.current };
  }, []);

  const stopMic = useCallback(() => {
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (micCtxRef.current) {
      void micCtxRef.current.close();
      micCtxRef.current = null;
    }
    micAnalyserRef.current = null;
    setMicActive(false);
    engineRef.current.reset();
    setTelemetry(INITIAL_TELEMETRY);
  }, []);

  const startMic = useCallback(async () => {
    setMicError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMicError('Microphone access is not supported in this browser.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      const ctx = new AudioContext();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      analyser.smoothingTimeConstant = 0;
      source.connect(analyser);

      micStreamRef.current = stream;
      micCtxRef.current = ctx;
      micAnalyserRef.current = analyser;
      engineRef.current.reset();
      setMicActive(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to access microphone.';
      setMicError(message);
      setMicActive(false);
    }
  }, []);

  useEffect(() => {
    let raf = 0;
    const micBuf = new Float32Array(4096);
    const synthBuf = new Float32Array(4096);
    let lastUiUpdate = 0;

    const loop = (nowMs: number) => {
      raf = requestAnimationFrame(loop);

      const micAnalyser = micAnalyserRef.current;
      const synthAnalyser = synthAnalyserRef.current;

      let activeBuffer: Float32Array | null = null;
      let sampleRate = 48000;

      if (micAnalyser && micCtxRef.current) {
        micAnalyser.getFloatTimeDomainData(micBuf);
        activeBuffer = micBuf;
        sampleRate = micCtxRef.current.sampleRate;
      }

      if (synthAnalyser && synthRef.current) {
        synthAnalyser.getFloatTimeDomainData(synthBuf);
        let synthRms = 0;
        for (let i = 0; i < synthBuf.length; i += 8) {
          synthRms += synthBuf[i] * synthBuf[i];
        }
        synthRms = Math.sqrt(synthRms / (synthBuf.length / 8));
        if (synthRms > 0.004 || !activeBuffer) {
          activeBuffer = synthBuf;
          sampleRate = synthRef.current.getAudioContext().sampleRate;
        }
      }

      if (!activeBuffer) return;

      const cfg = configRef.current;
      const result = engineRef.current.processFrame(activeBuffer, sampleRate, nowMs, {
        a4Freq: cfg.a4Freq,
        settleDelayMs: cfg.settleDelayMs,
        averagingWindowMs: cfg.averagingWindowMs,
        noiseGateRms: 0.006,
        guidedString: cfg.guidedString,
        allStrings: cfg.allStrings,
      });

      const targetId = result.targetString?.id ?? null;
      if (result.phase === 'locked' && targetId && Math.abs(result.averagedCents) <= 3.0) {
        if (lockTimerRef.current.id !== targetId) {
          lockTimerRef.current = { id: targetId, since: nowMs };
        } else if (nowMs - lockTimerRef.current.since > 320) {
          setTunedIds((prev) => {
            if (prev.has(targetId)) return prev;
            const next = new Set(prev);
            next.add(targetId);
            return next;
          });
        }
      } else {
        lockTimerRef.current = { id: null, since: 0 };
      }

      if (nowMs - lastUiUpdate >= 28) {
        lastUiUpdate = nowMs;
        setTelemetry(result);
      }
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    return () => {
      stopMic();
      synthRef.current?.dispose();
    };
  }, [stopMic]);

  const handleInstrumentChange = (nextMode: InstrumentMode) => {
    setInstrument(nextMode);
    const firstPreset = TUNING_PRESETS.find((p) => p.instrument === nextMode);
    if (firstPreset) {
      setPresetId(firstPreset.id);
    }
    setGuidedStringId(null);
    setTunedIds(new Set());
    engineRef.current.reset();
  };

  const handleToggleGuidedString = (spec: GuitarStringSpec) => {
    setGuidedStringId((prev) => (prev === spec.id ? null : spec.id));
  };

  const handlePlayReference = (spec: GuitarStringSpec) => {
    const { synth, analyser } = getSynth();
    setGuidedStringId(spec.id);
    synth.playStringTone(spec, a4Freq, analyser, 0);
  };

  const handleSimulateOutOfTunePluck = (spec: GuitarStringSpec) => {
    const { synth, analyser } = getSynth();
    setGuidedStringId(spec.id);
    const sign = Math.random() > 0.5 ? 1 : -1;
    const offset = sign * (8 + Math.random() * 18);
    synth.playStringTone(spec, a4Freq, analyser, offset);
  };

  const handleStrumChord = (chord: ChordDiagram) => {
    const { synth, analyser } = getSynth();
    setGuidedStringId(null);
    synth.playChord(chord.frets, activePreset.strings, a4Freq, instrument === '12-string', analyser);
  };

  const activeStringId = telemetry.targetString?.id ?? null;

  // Fundamental strings (6 courses) for quick single-row thumb selector inside Mobile Dial tab
  const quickCourseStrings = useMemo(() => {
    const seenCourses = new Set<number>();
    const list: GuitarStringSpec[] = [];
    for (const s of activePreset.strings) {
      if (instrument === '12-string') {
        // prefer fundamental or unison for quick 6-course tap
        if (s.subIndex === 1 && !seenCourses.has(s.course)) {
          seenCourses.add(s.course);
          list.push(s);
        }
      } else {
        list.push(s);
      }
    }
    return list;
  }, [activePreset.strings, instrument]);

  return (
    <div className="h-[100dvh] w-full overflow-hidden flex flex-col bg-[#090A0E] text-slate-100 select-none">
      {/* Strict 3-Zone Top Bar */}
      <header className="w-full shrink-0 border-b border-[#1B1F2A] bg-[#0B0D13]">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 h-12 sm:h-13 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Single text wordmark */}
          <span className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
            LuthierLab
          </span>

          {/* Zone 2: Clean desktop nav links (hidden on narrow mobile where bottom tabs live) */}
          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-400">
            <span className="text-slate-200 whitespace-nowrap shrink-0">Pitch Bar</span>
            <span className="text-slate-200 whitespace-nowrap shrink-0">Quintenzirkel</span>
            <span className="text-slate-200 whitespace-nowrap shrink-0">3D Soundstage</span>
            <span className="text-slate-200 whitespace-nowrap shrink-0">Chord Wheel</span>
          </nav>

          {/* Zone 3: 1 primary CTA action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={micActive ? stopMic : () => void startMic()}
              className={`inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                micActive
                  ? 'bg-rose-500/15 text-rose-300 border border-rose-500/40 hover:bg-rose-500/25'
                  : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
              }`}
            >
              {micActive ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              <span>{micActive ? 'Stop Mic' : 'Start Mic'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Locked-Viewport Workspace */}
      <main className="flex-1 min-h-0 w-full max-w-[1440px] mx-auto px-2.5 sm:px-5 py-2 sm:py-3 flex flex-col gap-2 sm:gap-3 overflow-hidden">
        {/* Compact Single-Row Instrument & Tuning Toolbar */}
        <section
          aria-label="Instrument and tuning selector"
          className="shrink-0 flex items-center justify-between gap-2 rounded-xl border border-[#1E222D] bg-[#12141C] px-2.5 py-1.5 sm:px-3.5 sm:py-2"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {/* 6-String / 12-String Quick Toggle */}
            <div className="inline-flex items-center p-0.5 rounded-lg bg-[#090A0E] border border-white/5 shrink-0">
              <button
                type="button"
                onClick={() => handleInstrumentChange('6-string')}
                className={`min-h-[32px] px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  instrument === '6-string'
                    ? 'bg-[#1D2230] text-amber-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <span className="sm:hidden">6-Str</span>
                <span className="hidden sm:inline">6-String Acoustic</span>
              </button>
              <button
                type="button"
                onClick={() => handleInstrumentChange('12-string')}
                className={`min-h-[32px] px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  instrument === '12-string'
                    ? 'bg-[#1D2230] text-amber-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <span className="sm:hidden">12-Str</span>
                <span className="hidden sm:inline">12-String Guitar</span>
              </button>
            </div>

            {/* Tuning Preset Dropdown */}
            <select
              aria-label="Tuning preset"
              value={activePreset.id}
              onChange={(e) => {
                setPresetId(e.target.value);
                setGuidedStringId(null);
                setTunedIds(new Set());
              }}
              className="min-w-0 flex-1 sm:flex-initial max-w-[240px] min-h-[34px] bg-[#090A0E] border border-white/10 rounded-lg px-2 py-1 text-xs font-medium text-slate-100 truncate focus:outline-none focus:border-amber-400"
            >
              {availablePresets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            {/* Guided Lock Chip on Desktop */}
            <button
              type="button"
              onClick={() => {
                if (guidedStringId) setGuidedStringId(null);
                else if (activePreset.strings[0]) setGuidedStringId(activePreset.strings[0].id);
              }}
              className={`hidden md:inline-flex items-center min-h-[34px] px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                guidedStringId
                  ? 'bg-amber-500/15 border-amber-400/50 text-amber-200'
                  : 'bg-[#090A0E] border-white/10 text-slate-300 hover:text-white'
              }`}
            >
              {guidedStringId ? `Locked: ${guidedString?.label}` : 'Auto Detect'}
            </button>
          </div>

          {/* Calibration Sheet Trigger (saves vertical space on mobile) */}
          <button
            type="button"
            onClick={() => setShowCalibration(true)}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 rounded-lg border border-white/10 bg-[#090A0E] text-xs font-mono text-slate-200 hover:border-amber-400/50 transition-colors whitespace-nowrap shrink-0"
            title="A4 calibration & post-pluck averaging settings"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
            <span>{a4Freq}Hz</span>
          </button>
        </section>

        {/* Mic Error Banner (compact, dismissible) */}
        {micError && (
          <div className="shrink-0 flex items-center justify-between gap-2 text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-lg px-3 py-1.5">
            <span className="truncate">{micError} — Use Strings tab to test tones.</span>
            <button
              type="button"
              onClick={() => setMicError(null)}
              className="text-rose-200 hover:text-white shrink-0"
              aria-label="Dismiss microphone error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Always-Visible Digital Horizontal Pitch Bar */}
        <DigitalPitchBar
          active={telemetry.active}
          phase={telemetry.phase}
          rawCents={telemetry.rawCents}
          averagedCents={telemetry.averagedCents}
          averagedNote={telemetry.averagedNote}
          targetString={telemetry.targetString}
          a4Freq={a4Freq}
        />

        {/* Responsive Viewport Content: Desktop Multi-Column OR Mobile Single-Screen Tabs */}
        {isDesktop ? (
          <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
            <div className="flex-1 min-h-0 grid grid-cols-12 gap-3">
              <div className="col-span-4 min-h-0 h-full">
                <QuintenzirkelNeedleDial
                  phase={telemetry.phase}
                  rawCents={telemetry.rawCents}
                  averagedCents={telemetry.averagedCents}
                  averagedNote={telemetry.averagedNote}
                  targetString={telemetry.targetString}
                  settleProgress={telemetry.settleProgress}
                  averagingProgress={telemetry.averagingProgress}
                  sampleCount={telemetry.sampleCount}
                  settleDelayMs={settleDelayMs}
                  averagingWindowMs={averagingWindowMs}
                />
              </div>

              <div className="col-span-4 min-h-0 h-full">
                <ThreeAcousticStage
                  instrument={instrument}
                  strings={activePreset.strings}
                  activeStringId={activeStringId}
                  guidedStringId={guidedStringId}
                  averagedCents={telemetry.averagedCents}
                  phase={telemetry.phase}
                  rms={telemetry.rms}
                  tunedIds={tunedIds}
                  onSelectString={handleToggleGuidedString}
                />
              </div>

              <div className="col-span-4 min-h-0 h-full">
                <ChordWheel
                  chroma={telemetry.chroma}
                  detectedChord={telemetry.detectedChord}
                  instrument={instrument}
                  onStrumChord={handleStrumChord}
                />
              </div>
            </div>

            <StringRack
              compact
              instrument={instrument}
              strings={activePreset.strings}
              guidedStringId={guidedStringId}
              activeStringId={activeStringId}
              tunedIds={tunedIds}
              a4Freq={a4Freq}
              onToggleGuidedString={handleToggleGuidedString}
              onPlayReference={handlePlayReference}
              onSimulateOutOfTunePluck={handleSimulateOutOfTunePluck}
              onResetTuned={() => setTunedIds(new Set())}
            />
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
            {mobileTab === 'dial' && (
              <>
                <div className="flex-1 min-h-0">
                  <QuintenzirkelNeedleDial
                    phase={telemetry.phase}
                    rawCents={telemetry.rawCents}
                    averagedCents={telemetry.averagedCents}
                    averagedNote={telemetry.averagedNote}
                    targetString={telemetry.targetString}
                    settleProgress={telemetry.settleProgress}
                    averagingProgress={telemetry.averagingProgress}
                    sampleCount={telemetry.sampleCount}
                    settleDelayMs={settleDelayMs}
                    averagingWindowMs={averagingWindowMs}
                  />
                </div>
                {/* 1-Row Quick Course Lock Strip right above thumb nav */}
                <div className="shrink-0 grid grid-cols-6 gap-1.5">
                  {quickCourseStrings.map((spec) => {
                    const isGuided = guidedStringId === spec.id;
                    const isActive = activeStringId === spec.id;
                    const isTuned = tunedIds.has(spec.id);
                    return (
                      <button
                        key={spec.id}
                        type="button"
                        onClick={() => handleToggleGuidedString(spec)}
                        className={`min-h-[40px] rounded-lg border text-xs font-display font-bold transition-colors flex flex-col items-center justify-center ${
                          isGuided
                            ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                            : isActive
                            ? 'bg-sky-500/15 border-sky-400/60 text-sky-200'
                            : isTuned
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                            : 'bg-[#12141C] border-[#1E222D] text-slate-300'
                        }`}
                      >
                        <span>{spec.noteName}</span>
                        <span className="text-[9px] font-mono font-normal text-slate-400 leading-none">
                          {spec.course}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {mobileTab === 'stage' && (
              <div className="flex-1 min-h-0">
                <ThreeAcousticStage
                  instrument={instrument}
                  strings={activePreset.strings}
                  activeStringId={activeStringId}
                  guidedStringId={guidedStringId}
                  averagedCents={telemetry.averagedCents}
                  phase={telemetry.phase}
                  rms={telemetry.rms}
                  tunedIds={tunedIds}
                  onSelectString={handleToggleGuidedString}
                />
              </div>
            )}

            {mobileTab === 'chords' && (
              <div className="flex-1 min-h-0">
                <ChordWheel
                  chroma={telemetry.chroma}
                  detectedChord={telemetry.detectedChord}
                  instrument={instrument}
                  onStrumChord={handleStrumChord}
                />
              </div>
            )}

            {mobileTab === 'strings' && (
              <div className="flex-1 min-h-0">
                <StringRack
                  instrument={instrument}
                  strings={activePreset.strings}
                  guidedStringId={guidedStringId}
                  activeStringId={activeStringId}
                  tunedIds={tunedIds}
                  a4Freq={a4Freq}
                  onToggleGuidedString={handleToggleGuidedString}
                  onPlayReference={handlePlayReference}
                  onSimulateOutOfTunePluck={handleSimulateOutOfTunePluck}
                  onResetTuned={() => setTunedIds(new Set())}
                />
              </div>
            )}
          </div>
        )}
      </main>

      {/* Mobile Thumb-Zone Bottom Tab Bar (< 1024px) */}
      {!isDesktop && (
        <nav
          aria-label="Tuner view tabs"
          className="shrink-0 grid grid-cols-4 h-14 border-t border-[#1B1F2A] bg-[#0B0D13]"
        >
          {(
            [
              { id: 'dial', label: 'Dial', Icon: Gauge },
              { id: 'stage', label: '3D Stage', Icon: Box },
              { id: 'chords', label: 'Chords', Icon: Disc },
              { id: 'strings', label: 'Strings', Icon: Guitar },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = mobileTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setMobileTab(id)}
                className={`flex flex-col items-center justify-center min-h-[44px] gap-0.5 transition-colors ${
                  active ? 'text-amber-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium tracking-tight leading-none">
                  {label}
                </span>
              </button>
            );
          })}
        </nav>
      )}

      {/* Calibration & Post-Pluck Averager Bottom Sheet / Modal */}
      {showCalibration && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65"
          onClick={() => setShowCalibration(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-[#242938] bg-[#12141C] p-5 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-700 rounded-full mx-auto sm:hidden" />

            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-100">
                  Calibration &amp; Pluck Averaging
                </h3>
                <p className="text-xs text-slate-400">
                  Tune reference pitch and post-pluck transient filtering
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCalibration(false)}
                aria-label="Close calibration settings"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-white/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* A4 Reference Pitch */}
            <div className="flex items-center justify-between rounded-xl bg-[#090A0E] border border-white/5 px-3.5 py-2.5">
              <div>
                <div className="text-xs font-medium text-slate-200">Concert Pitch (A4)</div>
                <div className="text-[11px] text-slate-400">Standard 440 Hz</div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setA4Freq((f) => Math.max(430, f - 1))}
                  className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg bg-[#161923] border border-white/10 text-slate-200"
                  aria-label="Decrease A4"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="font-mono text-sm font-semibold text-amber-300 min-w-[56px] text-center">
                  {a4Freq} Hz
                </span>
                <button
                  type="button"
                  onClick={() => setA4Freq((f) => Math.min(450, f + 1))}
                  className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg bg-[#161923] border border-white/10 text-slate-200"
                  aria-label="Increase A4"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Detection Mode */}
            <div className="flex items-center justify-between rounded-xl bg-[#090A0E] border border-white/5 px-3.5 py-2.5">
              <div>
                <div className="text-xs font-medium text-slate-200">Detection Mode</div>
                <div className="text-[11px] text-slate-400">
                  {guidedStringId ? `Locked to ${guidedString?.label}` : 'Chromatic auto-detect'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (guidedStringId) setGuidedStringId(null);
                  else if (activePreset.strings[0]) setGuidedStringId(activePreset.strings[0].id);
                }}
                className={`min-h-[38px] px-3 rounded-lg border text-xs font-semibold transition-colors ${
                  guidedStringId
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                    : 'bg-[#161923] border-white/10 text-slate-200'
                }`}
              >
                {guidedStringId ? 'Switch to Auto' : 'Lock String'}
              </button>
            </div>

            {/* Attack Ignore Slider */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">Post-Pluck Transient Guard</span>
                <span className="font-mono text-amber-300">{settleDelayMs} ms</span>
              </div>
              <input
                type="range"
                min={50}
                max={300}
                step={10}
                value={settleDelayMs}
                onChange={(e) => setSettleDelayMs(Number(e.target.value))}
                className="w-full h-7 accent-amber-400"
              />
            </div>

            {/* Sustain Averaging Window Slider */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">Sustain Averaging Window</span>
                <span className="font-mono text-emerald-400">{averagingWindowMs} ms</span>
              </div>
              <input
                type="range"
                min={200}
                max={1000}
                step={25}
                value={averagingWindowMs}
                onChange={(e) => setAveragingWindowMs(Number(e.target.value))}
                className="w-full h-7 accent-emerald-400"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowCalibration(false)}
              className="w-full min-h-[44px] rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 transition-colors"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
