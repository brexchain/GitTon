import {
  ChordMatch,
  DetectedNoteInfo,
  GuitarStringSpec,
  centsBetween,
  freqToNoteInfo,
  matchChromagramChord,
  midiToFreq,
} from '../music/guitarTheory';

export type AveragerPhase = 'idle' | 'transient' | 'averaging' | 'locked';

export interface PitchTelemetry {
  active: boolean;
  rms: number;
  clarity: number;
  phase: AveragerPhase;
  settleProgress: number; // 0..1 during post-pluck transient wait
  averagingProgress: number; // 0..1 during averaging window
  sampleCount: number;
  rawNote: DetectedNoteInfo | null;
  averagedNote: DetectedNoteInfo | null;
  rawCents: number;
  averagedCents: number;
  targetString: GuitarStringSpec | null;
  chroma: number[]; // length 12, normalized 0..1
  detectedChord: ChordMatch | null;
  waveform: number[]; // downsampled time-domain snippet for visuals
}

export interface AnalyzerConfig {
  a4Freq: number;
  settleDelayMs: number; // ignore immediate pluck transient (e.g. 140ms)
  averagingWindowMs: number; // post-pluck averaging window (e.g. 450ms)
  noiseGateRms: number; // minimum signal level
  guidedString: GuitarStringSpec | null; // null = Chromatic Auto
  allStrings: GuitarStringSpec[];
}

interface TimestampedSample {
  t: number;
  freq: number;
  cents: number;
  clarity: number;
}

/**
 * YIN fundamental frequency estimator with parabolic interpolation
 * and optional target-frequency windowing for 12-string / octave disambiguation.
 */
export function detectPitchYIN(
  buffer: Float32Array,
  sampleRate: number,
  minFreq = 62,
  maxFreq = 980,
  targetFreq?: number,
): { frequency: number; clarity: number } | null {
  const halfLen = Math.floor(buffer.length / 2);
  const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));
  const maxTau = Math.min(halfLen - 2, Math.ceil(sampleRate / minFreq));
  if (maxTau <= minTau) return null;

  const diff = new Float32Array(maxTau + 1);
  for (let tau = minTau; tau <= maxTau; tau++) {
    let sum = 0;
    for (let i = 0; i < halfLen; i++) {
      const d = buffer[i] - buffer[i + tau];
      sum += d * d;
    }
    diff[tau] = sum;
  }

  // Cumulative mean normalized difference function (CMNDF)
  const cmndf = new Float32Array(maxTau + 1);
  cmndf[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    runningSum += diff[tau];
    cmndf[tau] = runningSum > 0 ? (diff[tau] * tau) / runningSum : 1;
  }

  // If guided target frequency is given, search local valley around ±280 cents first
  let bestTau = -1;
  const yinThreshold = 0.16;

  if (targetFreq && targetFreq >= minFreq && targetFreq <= maxFreq) {
    const targetTau = sampleRate / targetFreq;
    const lowTau = Math.max(minTau + 1, Math.floor(targetTau * Math.pow(2, -280 / 1200)));
    const highTau = Math.min(maxTau - 1, Math.ceil(targetTau * Math.pow(2, 280 / 1200)));
    let minVal = 1;
    let candidate = -1;
    for (let tau = lowTau; tau <= highTau; tau++) {
      if (cmndf[tau] < cmndf[tau - 1] && cmndf[tau] <= cmndf[tau + 1] && cmndf[tau] < minVal) {
        minVal = cmndf[tau];
        candidate = tau;
      }
    }
    if (candidate !== -1 && minVal < 0.28) {
      bestTau = candidate;
    }
  }

  // Standard YIN first-dip below threshold
  if (bestTau === -1) {
    for (let tau = minTau + 1; tau < maxTau; tau++) {
      if (cmndf[tau] < yinThreshold) {
        while (tau + 1 < maxTau && cmndf[tau + 1] < cmndf[tau]) {
          tau++;
        }
        bestTau = tau;
        break;
      }
    }
  }

  // Fallback global minimum if below relaxed clarity threshold
  if (bestTau === -1) {
    let globalMin = 1;
    for (let tau = minTau + 1; tau < maxTau; tau++) {
      if (cmndf[tau] < globalMin) {
        globalMin = cmndf[tau];
        bestTau = tau;
      }
    }
    if (globalMin > 0.34) return null;
  }

  if (bestTau <= minTau || bestTau >= maxTau) return null;

  // Parabolic interpolation for sub-sample precision
  const s0 = cmndf[bestTau - 1];
  const s1 = cmndf[bestTau];
  const s2 = cmndf[bestTau + 1];
  const denom = 2 * (s0 - 2 * s1 + s2);
  let betterTau = bestTau;
  if (Math.abs(denom) > 1e-12) {
    const shift = (s0 - s2) / denom;
    if (Math.abs(shift) < 1) {
      betterTau = bestTau + shift;
    }
  }

  const frequency = sampleRate / betterTau;
  const clarity = Math.max(0, Math.min(1, 1 - s1));
  if (!Number.isFinite(frequency) || frequency < minFreq || frequency > maxFreq) return null;

  return { frequency, clarity };
}

/**
 * Computes a 12-bin Pitch Class Profile (Chromagram) over guitar range (E2..G5)
 * using Goertzel DFT filters so strummed chords illuminate the Chord Wheel accurately.
 */
export function computeGuitarChromagram(
  buffer: Float32Array,
  sampleRate: number,
  a4Freq: number,
): Float32Array {
  const chroma = new Float32Array(12);
  const N = buffer.length;

  // Evaluate MIDI 40 (E2) through 76 (E5)
  for (let midi = 40; midi <= 76; midi++) {
    const freq = midiToFreq(midi, a4Freq);
    const omega = (2 * Math.PI * freq) / sampleRate;
    const coeff = 2 * Math.cos(omega);

    let q0 = 0;
    let q1 = 0;
    let q2 = 0;
    // Step by 2 samples for speed while keeping full frequency selectivity < 1000 Hz
    for (let i = 0; i < N; i++) {
      // Hann-weighted sample reduces spectral leakage between adjacent semitones
      const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (N - 1)));
      q0 = coeff * q1 - q2 + buffer[i] * w;
      q2 = q1;
      q1 = q0;
    }

    const power = q1 * q1 + q2 * q2 - q1 * q2 * coeff;
    const pc = ((midi % 12) + 12) % 12;
    // Slight low-end bass weight bonus for root clarity
    const bassBoost = midi <= 55 ? 1.25 : 1.0;
    chroma[pc] += Math.sqrt(Math.max(0, power)) * bassBoost;
  }

  return chroma;
}

export class PostPluckPitchEngine {
  private prevRms = 0;
  private lastActiveTime = 0;
  private pluckStartTime = 0;
  private phase: AveragerPhase = 'idle';
  private samples: TimestampedSample[] = [];
  private smoothedChroma = new Float32Array(12);
  private lastAveragedFreq: number | null = null;
  private lastAveragedNote: DetectedNoteInfo | null = null;
  private lastRawNote: DetectedNoteInfo | null = null;
  private lastLockedTargetId: string | null = null;

  public reset(): void {
    this.prevRms = 0;
    this.lastActiveTime = 0;
    this.pluckStartTime = 0;
    this.phase = 'idle';
    this.samples = [];
    this.smoothedChroma.fill(0);
    this.lastAveragedFreq = null;
    this.lastAveragedNote = null;
    this.lastRawNote = null;
    this.lastLockedTargetId = null;
  }

  public processFrame(
    buffer: Float32Array,
    sampleRate: number,
    nowMs: number,
    config: AnalyzerConfig,
  ): PitchTelemetry {
    // 1. RMS Energy
    let sumSq = 0;
    for (let i = 0; i < buffer.length; i++) {
      sumSq += buffer[i] * buffer[i];
    }
    const rms = Math.sqrt(sumSq / buffer.length);

    // Downsample waveform for visualizers (64 points)
    const waveform: number[] = [];
    const stride = Math.max(1, Math.floor(buffer.length / 64));
    for (let i = 0; i < 64; i++) {
      waveform.push(buffer[i * stride] ?? 0);
    }

    // 2. Chromagram & Chord Match (even when polyphonic)
    const frameChroma = computeGuitarChromagram(buffer, sampleRate, config.a4Freq);
    let maxChroma = 1e-6;
    for (let i = 0; i < 12; i++) {
      this.smoothedChroma[i] = this.smoothedChroma[i] * 0.72 + frameChroma[i] * 0.28;
      if (this.smoothedChroma[i] > maxChroma) maxChroma = this.smoothedChroma[i];
    }
    const normalizedChroma = Array.from(this.smoothedChroma, (v) =>
      rms > config.noiseGateRms ? Math.min(1, v / maxChroma) : 0,
    );
    const detectedChord =
      rms > config.noiseGateRms * 1.3 ? matchChromagramChord(this.smoothedChroma) : null;

    // 3. Pluck Onset Detection
    const cameFromSilence = nowMs - this.lastActiveTime > 150 && rms > config.noiseGateRms * 1.15;
    const suddenEnergySpike =
      rms > config.noiseGateRms * 1.4 &&
      this.prevRms > 0.0005 &&
      rms > this.prevRms * 2.05 &&
      nowMs - this.pluckStartTime > 180;

    if (cameFromSilence || suddenEnergySpike) {
      this.pluckStartTime = nowMs;
      this.samples = [];
      this.phase = 'transient';
      this.lastAveragedFreq = null;
      this.lastAveragedNote = null;
    }

    this.prevRms = this.prevRms * 0.65 + rms * 0.35;

    // Check silence gate
    if (rms < config.noiseGateRms) {
      if (nowMs - this.lastActiveTime > 380) {
        this.phase = 'idle';
        this.samples = [];
      }
      return {
        active: false,
        rms,
        clarity: 0,
        phase: this.phase,
        settleProgress: 0,
        averagingProgress: 0,
        sampleCount: this.samples.length,
        rawNote: this.phase === 'idle' ? null : this.lastRawNote,
        averagedNote: this.phase === 'idle' ? null : this.lastAveragedNote,
        rawCents: this.lastRawNote?.cents ?? 0,
        averagedCents: this.lastAveragedNote?.cents ?? 0,
        targetString: config.guidedString,
        chroma: normalizedChroma,
        detectedChord,
        waveform,
      };
    }

    this.lastActiveTime = nowMs;

    // 4. Pitch Detection (YIN)
    const guidedTargetFreq = config.guidedString
      ? midiToFreq(config.guidedString.midi, config.a4Freq)
      : undefined;

    const yinResult = detectPitchYIN(buffer, sampleRate, 62, 980, guidedTargetFreq);
    if (!yinResult || yinResult.clarity < 0.66) {
      return {
        active: true,
        rms,
        clarity: yinResult?.clarity ?? 0,
        phase: this.phase,
        settleProgress: Math.min(1, (nowMs - this.pluckStartTime) / Math.max(1, config.settleDelayMs)),
        averagingProgress: Math.min(
          1,
          Math.max(0, nowMs - this.pluckStartTime - config.settleDelayMs) /
            Math.max(1, config.averagingWindowMs),
        ),
        sampleCount: this.samples.length,
        rawNote: this.lastRawNote,
        averagedNote: this.lastAveragedNote,
        rawCents: this.lastRawNote?.cents ?? 0,
        averagedCents: this.lastAveragedNote?.cents ?? 0,
        targetString: config.guidedString,
        chroma: normalizedChroma,
        detectedChord,
        waveform,
      };
    }

    // 5. Resolve nearest string in current instrument (for 6-string or 12-string display)
    let activeTargetString: GuitarStringSpec | null = config.guidedString;
    if (!activeTargetString && config.allStrings.length > 0) {
      let bestDist = Infinity;
      for (const s of config.allStrings) {
        const sFreq = midiToFreq(s.midi, config.a4Freq);
        const absCents = Math.abs(centsBetween(yinResult.frequency, sFreq));
        if (absCents < bestDist && absCents < 180) {
          bestDist = absCents;
          activeTargetString = s;
        }
      }
    }

    // Compute raw note relative to nearest semitone OR guided string
    const rawNote = freqToNoteInfo(yinResult.frequency, config.a4Freq);
    const rawCentsRelative = activeTargetString
      ? centsBetween(yinResult.frequency, midiToFreq(activeTargetString.midi, config.a4Freq))
      : rawNote.cents;

    const rawNoteAdjusted: DetectedNoteInfo = activeTargetString
      ? {
          ...rawNote,
          noteName: activeTargetString.noteName,
          octave: activeTargetString.octave,
          fullName: `${activeTargetString.noteName}${activeTargetString.octave}`,
          targetFrequency: midiToFreq(activeTargetString.midi, config.a4Freq),
          cents: Math.max(-50, Math.min(50, rawCentsRelative)),
        }
      : rawNote;

    this.lastRawNote = rawNoteAdjusted;

    // If user switched to a totally different string (e.g. > 200 cents jump), trigger a fresh settle window
    const targetId = activeTargetString?.id ?? `${rawNote.nearestMidi}`;
    if (this.lastLockedTargetId && this.lastLockedTargetId !== targetId && this.samples.length > 0) {
      this.pluckStartTime = nowMs;
      this.samples = [];
      this.phase = 'transient';
      this.lastAveragedFreq = null;
      this.lastAveragedNote = null;
    }
    this.lastLockedTargetId = targetId;

    // 6. Post-Pluck Settling & Time-Averaging State Machine
    const elapsedSincePluck = nowMs - this.pluckStartTime;
    const settleProgress = Math.min(1, elapsedSincePluck / Math.max(1, config.settleDelayMs));

    if (elapsedSincePluck < config.settleDelayMs) {
      this.phase = 'transient';
    } else {
      // Collect settled samples inside rolling post-pluck averaging window
      this.samples.push({
        t: nowMs,
        freq: yinResult.frequency,
        cents: rawNoteAdjusted.cents,
        clarity: yinResult.clarity,
      });

      const cutoff = nowMs - config.averagingWindowMs;
      this.samples = this.samples.filter((s) => s.t >= cutoff);

      if (this.samples.length >= 2) {
        // Outlier-trimmed weighted average around median cents
        const sortedCents = [...this.samples].map((s) => s.cents).sort((a, b) => a - b);
        const medianCents = sortedCents[Math.floor(sortedCents.length / 2)];

        let wSum = 0;
        let freqSum = 0;
        let centSum = 0;
        let madAccum = 0;
        let validCount = 0;

        for (const s of this.samples) {
          if (Math.abs(s.cents - medianCents) <= 14) {
            const weight = s.clarity;
            freqSum += s.freq * weight;
            centSum += s.cents * weight;
            wSum += weight;
            madAccum += Math.abs(s.cents - medianCents);
            validCount++;
          }
        }

        if (wSum > 0 && validCount > 0) {
          const avgFreq = freqSum / wSum;
          const avgCents = Math.max(-50, Math.min(50, centSum / wSum));
          const mad = madAccum / validCount;

          this.lastAveragedFreq = avgFreq;
          this.lastAveragedNote = {
            ...rawNoteAdjusted,
            frequency: avgFreq,
            cents: avgCents,
          };

          const avgWindowElapsed = elapsedSincePluck - config.settleDelayMs;
          if (
            avgWindowElapsed >= config.averagingWindowMs * 0.65 &&
            validCount >= 5 &&
            mad < 2.8 &&
            Math.abs(avgCents) <= 3.5
          ) {
            this.phase = 'locked';
          } else {
            this.phase = 'averaging';
          }
        }
      } else {
        this.phase = 'averaging';
      }
    }

    const averagingProgress = Math.min(
      1,
      Math.max(0, elapsedSincePluck - config.settleDelayMs) /
        Math.max(1, config.averagingWindowMs),
    );

    return {
      active: true,
      rms,
      clarity: yinResult.clarity,
      phase: this.phase,
      settleProgress,
      averagingProgress,
      sampleCount: this.samples.length,
      rawNote: this.lastRawNote,
      averagedNote: this.lastAveragedNote ?? this.lastRawNote,
      rawCents: this.lastRawNote?.cents ?? 0,
      averagedCents: (this.lastAveragedNote ?? this.lastRawNote)?.cents ?? 0,
      targetString: activeTargetString,
      chroma: normalizedChroma,
      detectedChord,
      waveform,
    };
  }

  public getLastAveragedFrequency(): number | null {
    return this.lastAveragedFreq;
  }
}
