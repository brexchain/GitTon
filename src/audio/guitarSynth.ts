import { GuitarStringSpec, midiToFreq } from '../music/guitarTheory';

/**
 * Generates an acoustic plucked string buffer using Karplus-Strong synthesis
 * with optional initial pluck pitch-sharpness drift (realistic acoustic transient)
 * so both reference tones and simulated tuning plucks behave authentically.
 */
export function synthesizeAcousticPluckBuffer(
  ctx: BaseAudioContext,
  frequency: number,
  durationSec = 2.4,
  pluckSharpDriftCents = 0,
  brightness = 0.55,
): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * durationSec);
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  // Initial delay line length
  const period = Math.max(4, Math.round(sampleRate / frequency));
  const ring = new Float32Array(period);

  // Pick excitation burst (filtered noise for acoustic warmth)
  let lp = 0;
  for (let i = 0; i < period; i++) {
    const white = Math.random() * 2 - 1;
    lp = lp * (1 - brightness) + white * brightness;
    ring[i] = lp;
  }

  const damping = 0.9968;
  let idx = 0;
  let prev = 0;

  // Optional subtle pitch-drop simulation during first 120ms to test post-pluck averager
  for (let i = 0; i < length; i++) {
    const cur = ring[idx];
    const next = 0.5 * (cur + prev) * damping;
    ring[idx] = next;
    prev = cur;

    // Gentle acoustic envelope
    const attack = i < 120 ? i / 120 : 1;
    const tail = Math.exp(-i / (sampleRate * 1.45));
    data[i] = cur * attack * tail * 0.85;

    idx = (idx + 1) % period;
  }

  // If simulating an out-of-tune pluck with realistic initial sharp transient,
  // slightly warp playback or apply tiny phase chirp during first 120ms via oscillator blend
  if (Math.abs(pluckSharpDriftCents) > 0.5) {
    const driftLen = Math.min(length, Math.floor(sampleRate * 0.13));
    let phase = 0;
    for (let i = 0; i < driftLen; i++) {
      const env = 1 - i / driftLen;
      const transientFreq = frequency * Math.pow(2, (pluckSharpDriftCents * env) / 1200);
      phase += (2 * Math.PI * transientFreq) / sampleRate;
      data[i] = data[i] * 0.65 + Math.sin(phase) * 0.35 * env;
    }
  }

  return buffer;
}

export class AcousticSynthEngine {
  private ctx: AudioContext | null = null;

  private getContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public playStringTone(
    spec: GuitarStringSpec,
    a4Freq: number,
    destinationNode?: AudioNode,
    detuneCents = 0,
  ): void {
    const ctx = this.getContext();
    const targetFreq = midiToFreq(spec.midi, a4Freq) * Math.pow(2, detuneCents / 1200);
    const buf = synthesizeAcousticPluckBuffer(
      ctx,
      targetFreq,
      2.6,
      detuneCents !== 0 ? 16 : 0,
      spec.wound ? 0.42 : 0.65,
    );

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const bodyFilter = ctx.createBiquadFilter();
    bodyFilter.type = 'lowpass';
    bodyFilter.frequency.value = spec.wound ? 2400 : 4200;
    bodyFilter.Q.value = 0.85;

    const gain = ctx.createGain();
    gain.gain.value = 0.55;

    src.connect(bodyFilter);
    bodyFilter.connect(gain);
    gain.connect(ctx.destination);
    if (destinationNode) {
      gain.connect(destinationNode);
    }

    src.start();
  }

  public playChord(
    frets: [number, number, number, number, number, number],
    strings: GuitarStringSpec[],
    a4Freq: number,
    is12String: boolean,
    destinationNode?: AudioNode,
  ): void {
    const ctx = this.getContext();
    const now = ctx.currentTime;

    // Group strings by course 6..1
    for (let courseIdx = 0; courseIdx < 6; courseIdx++) {
      const courseNum = 6 - courseIdx;
      const fret = frets[courseIdx];
      if (fret < 0) continue;

      const courseStrings = strings.filter((s) => s.course === courseNum);
      courseStrings.forEach((s, subIdx) => {
        const midi = s.midi + fret;
        const freq = midiToFreq(midi, a4Freq);
        const buf = synthesizeAcousticPluckBuffer(ctx, freq, 2.2, 0, s.wound ? 0.42 : 0.62);
        const src = ctx.createBufferSource();
        src.buffer = buf;

        const gain = ctx.createGain();
        gain.gain.value = is12String ? 0.2 : 0.3;

        src.connect(gain);
        gain.connect(ctx.destination);
        if (destinationNode) {
          gain.connect(destinationNode);
        }

        const strumDelay = courseIdx * 0.032 + subIdx * 0.011;
        src.start(now + strumDelay);
      });
    }
  }

  public getAudioContext(): AudioContext {
    return this.getContext();
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
