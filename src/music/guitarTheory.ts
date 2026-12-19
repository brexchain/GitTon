export type InstrumentMode = '6-string' | '12-string';

export interface GuitarStringSpec {
  id: string;
  course: number; // 6 (low E) down to 1 (high e)
  subIndex: 0 | 1; // 0 = main/octave companion in 12-string, 1 = fundamental/unison
  role: 'single' | 'octave' | 'fundamental' | 'unison';
  label: string; // e.g. "E2", "E3*"
  noteName: string; // e.g. "E"
  octave: number;
  midi: number;
  pitchClass: number; // 0 = C .. 11 = B
  gaugePx: number; // visual string thickness
  wound: boolean;
}

export interface TuningPreset {
  id: string;
  name: string;
  instrument: InstrumentMode;
  description: string;
  strings: GuitarStringSpec[];
}

export interface QuintenSector {
  index: number; // 0..11 clockwise from top (C)
  major: string;
  minor: string;
  diminished: string;
  pitchClass: number; // 0..11
  minorPitchClass: number;
  accidentals: string;
}

export interface DetectedNoteInfo {
  frequency: number;
  midiFloat: number;
  nearestMidi: number;
  pitchClass: number;
  noteName: string;
  octave: number;
  fullName: string;
  targetFrequency: number;
  cents: number; // -50 .. +50 relative to nearest semitone
}

export interface ChordMatch {
  rootPitchClass: number;
  rootName: string;
  quality: 'maj' | 'min' | '7' | 'maj7' | 'min7' | 'sus2' | 'sus4' | 'dim';
  label: string;
  confidence: number;
  notes: string[];
}

export interface ChordDiagram {
  label: string;
  frets: [number, number, number, number, number, number]; // course 6 to course 1 (-1 = mute, 0 = open)
  fingers: [number, number, number, number, number, number];
  baseFret: number;
  notes: string[];
}

export const CHROMATIC_NOTES = [
  'C',
  'C#',
  'D',
  'Eb',
  'E',
  'F',
  'F#',
  'G',
  'Ab',
  'A',
  'Bb',
  'B',
] as const;

export const COURSE_ACCENTS: Record<number, { hex: string; name: string }> = {
  6: { hex: '#F43F5E', name: 'Ruby' },
  5: { hex: '#F97316', name: 'Tangerine' },
  4: { hex: '#F59E0B', name: 'Sunburst Gold' },
  3: { hex: '#10B981', name: 'Emerald' },
  2: { hex: '#0EA5E9', name: 'Sky' },
  1: { hex: '#A855F7', name: 'Orchid' },
};

export const QUINTENZIRKEL_SECTORS: QuintenSector[] = [
  { index: 0, major: 'C', minor: 'Am', diminished: 'B°', pitchClass: 0, minorPitchClass: 9, accidentals: '0' },
  { index: 1, major: 'G', minor: 'Em', diminished: 'F#°', pitchClass: 7, minorPitchClass: 4, accidentals: '1#' },
  { index: 2, major: 'D', minor: 'Bm', diminished: 'C#°', pitchClass: 2, minorPitchClass: 11, accidentals: '2#' },
  { index: 3, major: 'A', minor: 'F#m', diminished: 'G#°', pitchClass: 9, minorPitchClass: 6, accidentals: '3#' },
  { index: 4, major: 'E', minor: 'C#m', diminished: 'D#°', pitchClass: 4, minorPitchClass: 1, accidentals: '4#' },
  { index: 5, major: 'B', minor: 'G#m', diminished: 'A#°', pitchClass: 11, minorPitchClass: 8, accidentals: '5#' },
  { index: 6, major: 'F#', minor: 'Ebm', diminished: 'F°', pitchClass: 6, minorPitchClass: 3, accidentals: '6#' },
  { index: 7, major: 'Db', minor: 'Bbm', diminished: 'C°', pitchClass: 1, minorPitchClass: 10, accidentals: '5b' },
  { index: 8, major: 'Ab', minor: 'Fm', diminished: 'G°', pitchClass: 8, minorPitchClass: 5, accidentals: '4b' },
  { index: 9, major: 'Eb', minor: 'Cm', diminished: 'D°', pitchClass: 3, minorPitchClass: 0, accidentals: '3b' },
  { index: 10, major: 'Bb', minor: 'Gm', diminished: 'A°', pitchClass: 10, minorPitchClass: 7, accidentals: '2b' },
  { index: 11, major: 'F', minor: 'Dm', diminished: 'E°', pitchClass: 5, minorPitchClass: 2, accidentals: '1b' },
];

export function midiToFreq(midi: number, a4Freq = 440): number {
  return a4Freq * Math.pow(2, (midi - 69) / 12);
}

export function freqToMidiFloat(freq: number, a4Freq = 440): number {
  return 69 + 12 * Math.log2(freq / a4Freq);
}

export function centsBetween(freq: number, targetFreq: number): number {
  if (freq <= 0 || targetFreq <= 0) return 0;
  return 1200 * Math.log2(freq / targetFreq);
}

export function freqToNoteInfo(freq: number, a4Freq = 440): DetectedNoteInfo {
  const midiFloat = freqToMidiFloat(freq, a4Freq);
  const nearestMidi = Math.round(midiFloat);
  const pitchClass = ((nearestMidi % 12) + 12) % 12;
  const octave = Math.floor(nearestMidi / 12) - 1;
  const noteName = CHROMATIC_NOTES[pitchClass];
  const targetFrequency = midiToFreq(nearestMidi, a4Freq);
  const cents = (midiFloat - nearestMidi) * 100;

  return {
    frequency: freq,
    midiFloat,
    nearestMidi,
    pitchClass,
    noteName,
    octave,
    fullName: `${noteName}${octave}`,
    targetFrequency,
    cents,
  };
}

function make6StringCourseSet(
  idPrefix: string,
  midis: [number, number, number, number, number, number],
): GuitarStringSpec[] {
  const gauges = [3.2, 2.6, 2.1, 1.65, 1.3, 1.0];
  const woundFlags = [true, true, true, true, false, false];
  return midis.map((midi, idx) => {
    const course = 6 - idx;
    const pc = ((midi % 12) + 12) % 12;
    const octave = Math.floor(midi / 12) - 1;
    const noteName = CHROMATIC_NOTES[pc];
    return {
      id: `${idPrefix}-c${course}-s0`,
      course,
      subIndex: 0,
      role: 'single',
      label: `${noteName}${octave}`,
      noteName,
      octave,
      midi,
      pitchClass: pc,
      gaugePx: gauges[idx],
      wound: woundFlags[idx],
    };
  });
}

function make12StringCourseSet(
  idPrefix: string,
  fundamentalMidis: [number, number, number, number, number, number],
): GuitarStringSpec[] {
  // Courses 6, 5, 4, 3: paired octave (upper string +12 semitones) + fundamental
  // Courses 2, 1: paired unison (both same MIDI)
  const fundamentalGauges = [3.1, 2.5, 2.0, 1.6, 1.25, 0.95];
  const companionGauges = [1.45, 1.25, 1.05, 0.9, 1.25, 0.95];
  const woundFund = [true, true, true, true, false, false];
  const woundComp = [false, false, false, false, false, false];

  const result: GuitarStringSpec[] = [];
  fundamentalMidis.forEach((fundMidi, idx) => {
    const course = 6 - idx;
    const hasOctave = course >= 3;
    const compMidi = hasOctave ? fundMidi + 12 : fundMidi;

    const compPc = ((compMidi % 12) + 12) % 12;
    const compOct = Math.floor(compMidi / 12) - 1;
    const compName = CHROMATIC_NOTES[compPc];

    const fundPc = ((fundMidi % 12) + 12) % 12;
    const fundOct = Math.floor(fundMidi / 12) - 1;
    const fundName = CHROMATIC_NOTES[fundPc];

    // Companion string (top string in each course pair when holding guitar)
    result.push({
      id: `${idPrefix}-c${course}-s0`,
      course,
      subIndex: 0,
      role: hasOctave ? 'octave' : 'unison',
      label: `${compName}${compOct}`,
      noteName: compName,
      octave: compOct,
      midi: compMidi,
      pitchClass: compPc,
      gaugePx: companionGauges[idx],
      wound: woundComp[idx],
    });

    // Fundamental string
    result.push({
      id: `${idPrefix}-c${course}-s1`,
      course,
      subIndex: 1,
      role: hasOctave ? 'fundamental' : 'unison',
      label: `${fundName}${fundOct}`,
      noteName: fundName,
      octave: fundOct,
      midi: fundMidi,
      pitchClass: fundPc,
      gaugePx: fundamentalGauges[idx],
      wound: woundFund[idx],
    });
  });

  return result;
}

export const TUNING_PRESETS: TuningPreset[] = [
  // 6-String Acoustic Presets
  {
    id: 'std-6',
    name: 'Standard (E A D G B E)',
    instrument: '6-string',
    description: 'Concert acoustic standard tuning',
    strings: make6StringCourseSet('std-6', [40, 45, 50, 55, 59, 64]),
  },
  {
    id: 'dropd-6',
    name: 'Drop D (D A D G B E)',
    instrument: '6-string',
    description: 'Low 6th dropped a whole step for resonant bass',
    strings: make6StringCourseSet('dropd-6', [38, 45, 50, 55, 59, 64]),
  },
  {
    id: 'dadgad-6',
    name: 'DADGAD (Celtic / Modal)',
    instrument: '6-string',
    description: 'Acoustic fingerstyle & Celtic open-modal tuning',
    strings: make6StringCourseSet('dadgad-6', [38, 45, 50, 55, 57, 62]),
  },
  {
    id: 'openg-6',
    name: 'Open G (D G D G B D)',
    instrument: '6-string',
    description: 'Warm open G chord resonance',
    strings: make6StringCourseSet('openg-6', [38, 43, 50, 55, 59, 62]),
  },
  {
    id: 'opend-6',
    name: 'Open D (D A D F# A D)',
    instrument: '6-string',
    description: 'Rich open D acoustic & slide tuning',
    strings: make6StringCourseSet('opend-6', [38, 45, 50, 54, 57, 62]),
  },
  {
    id: 'eb-6',
    name: 'Half-Step Down (Eb Ab Db Gb Bb Eb)',
    instrument: '6-string',
    description: 'Reduced neck tension & warmer acoustic voice',
    strings: make6StringCourseSet('eb-6', [39, 44, 49, 54, 58, 63]),
  },

  // 12-String Acoustic Presets
  {
    id: 'std-12',
    name: '12-String Standard (Octave Pairs)',
    instrument: '12-string',
    description: 'E3/E2 · A3/A2 · D4/D3 · G4/G3 · B3/B3 · E4/E4',
    strings: make12StringCourseSet('std-12', [40, 45, 50, 55, 59, 64]),
  },
  {
    id: 'dstd-12',
    name: '12-String D Standard (Whole Step Down)',
    instrument: '12-string',
    description: 'Classic 12-string low-tension tuning (D3/D2 root)',
    strings: make12StringCourseSet('dstd-12', [38, 43, 48, 53, 57, 62]),
  },
  {
    id: 'dropd-12',
    name: '12-String Drop D',
    instrument: '12-string',
    description: 'D3/D2 low course with standard upper courses',
    strings: make12StringCourseSet('dropd-12', [38, 45, 50, 55, 59, 64]),
  },
  {
    id: 'dadgad-12',
    name: '12-String DADGAD',
    instrument: '12-string',
    description: 'Shimmering modal octave-paired 12-string tuning',
    strings: make12StringCourseSet('dadgad-12', [38, 45, 50, 55, 57, 62]),
  },
];

// Standard Acoustic Guitar Chord Voicings (courses 6..1)
export const CHORD_VOICINGS: Record<string, ChordDiagram> = {
  C: { label: 'C', frets: [-1, 3, 2, 0, 1, 0], fingers: [0, 3, 2, 0, 1, 0], baseFret: 1, notes: ['C', 'E', 'G'] },
  G: { label: 'G', frets: [3, 2, 0, 0, 0, 3], fingers: [2, 1, 0, 0, 0, 3], baseFret: 1, notes: ['G', 'B', 'D'] },
  D: { label: 'D', frets: [-1, -1, 0, 2, 3, 2], fingers: [0, 0, 0, 1, 3, 2], baseFret: 1, notes: ['D', 'F#', 'A'] },
  A: { label: 'A', frets: [-1, 0, 2, 2, 2, 0], fingers: [0, 0, 1, 2, 3, 0], baseFret: 1, notes: ['A', 'C#', 'E'] },
  E: { label: 'E', frets: [0, 2, 2, 1, 0, 0], fingers: [0, 2, 3, 1, 0, 0], baseFret: 1, notes: ['E', 'G#', 'B'] },
  B: { label: 'B', frets: [-1, 2, 4, 4, 4, 2], fingers: [0, 1, 2, 3, 4, 1], baseFret: 2, notes: ['B', 'D#', 'F#'] },
  'F#': { label: 'F#', frets: [2, 4, 4, 3, 2, 2], fingers: [1, 3, 4, 2, 1, 1], baseFret: 2, notes: ['F#', 'A#', 'C#'] },
  Db: { label: 'Db', frets: [-1, 4, 6, 6, 6, 4], fingers: [0, 1, 2, 3, 4, 1], baseFret: 4, notes: ['Db', 'F', 'Ab'] },
  Ab: { label: 'Ab', frets: [4, 6, 6, 5, 4, 4], fingers: [1, 3, 4, 2, 1, 1], baseFret: 4, notes: ['Ab', 'C', 'Eb'] },
  Eb: { label: 'Eb', frets: [-1, 6, 5, 3, 4, 3], fingers: [0, 4, 3, 1, 2, 1], baseFret: 3, notes: ['Eb', 'G', 'Bb'] },
  Bb: { label: 'Bb', frets: [-1, 1, 3, 3, 3, 1], fingers: [0, 1, 2, 3, 4, 1], baseFret: 1, notes: ['Bb', 'D', 'F'] },
  F: { label: 'F', frets: [1, 3, 3, 2, 1, 1], fingers: [1, 3, 4, 2, 1, 1], baseFret: 1, notes: ['F', 'A', 'C'] },

  // Relative Minors
  Am: { label: 'Am', frets: [-1, 0, 2, 2, 1, 0], fingers: [0, 0, 2, 3, 1, 0], baseFret: 1, notes: ['A', 'C', 'E'] },
  Em: { label: 'Em', frets: [0, 2, 2, 0, 0, 0], fingers: [0, 2, 3, 0, 0, 0], baseFret: 1, notes: ['E', 'G', 'B'] },
  Bm: { label: 'Bm', frets: [-1, 2, 4, 4, 3, 2], fingers: [0, 1, 3, 4, 2, 1], baseFret: 2, notes: ['B', 'D', 'F#'] },
  'F#m': { label: 'F#m', frets: [2, 4, 4, 2, 2, 2], fingers: [1, 3, 4, 1, 1, 1], baseFret: 2, notes: ['F#', 'A', 'C#'] },
  'C#m': { label: 'C#m', frets: [-1, 4, 6, 6, 5, 4], fingers: [0, 1, 3, 4, 2, 1], baseFret: 4, notes: ['C#', 'E', 'G#'] },
  'G#m': { label: 'G#m', frets: [4, 6, 6, 4, 4, 4], fingers: [1, 3, 4, 1, 1, 1], baseFret: 4, notes: ['G#', 'B', 'D#'] },
  Ebm: { label: 'Ebm', frets: [-1, -1, 1, 3, 4, 2], fingers: [0, 0, 1, 3, 4, 2], baseFret: 1, notes: ['Eb', 'Gb', 'Bb'] },
  Bbm: { label: 'Bbm', frets: [-1, 1, 3, 3, 2, 1], fingers: [0, 1, 3, 4, 2, 1], baseFret: 1, notes: ['Bb', 'Db', 'F'] },
  Fm: { label: 'Fm', frets: [1, 3, 3, 1, 1, 1], fingers: [1, 3, 4, 1, 1, 1], baseFret: 1, notes: ['F', 'Ab', 'C'] },
  Cm: { label: 'Cm', frets: [-1, 3, 5, 5, 4, 3], fingers: [0, 1, 3, 4, 2, 1], baseFret: 3, notes: ['C', 'Eb', 'G'] },
  Gm: { label: 'Gm', frets: [3, 5, 5, 3, 3, 3], fingers: [1, 3, 4, 1, 1, 1], baseFret: 3, notes: ['G', 'Bb', 'D'] },
  Dm: { label: 'Dm', frets: [-1, -1, 0, 2, 3, 1], fingers: [0, 0, 0, 2, 3, 1], baseFret: 1, notes: ['D', 'F', 'A'] },
};

const CHORD_TEMPLATES: Array<{
  quality: ChordMatch['quality'];
  suffix: string;
  intervals: number[];
}> = [
  { quality: 'maj', suffix: '', intervals: [0, 4, 7] },
  { quality: 'min', suffix: 'm', intervals: [0, 3, 7] },
  { quality: '7', suffix: '7', intervals: [0, 4, 7, 10] },
  { quality: 'maj7', suffix: 'maj7', intervals: [0, 4, 7, 11] },
  { quality: 'min7', suffix: 'm7', intervals: [0, 3, 7, 10] },
  { quality: 'sus2', suffix: 'sus2', intervals: [0, 2, 7] },
  { quality: 'sus4', suffix: 'sus4', intervals: [0, 5, 7] },
  { quality: 'dim', suffix: 'dim', intervals: [0, 3, 6] },
];

export function matchChromagramChord(chroma: Float32Array): ChordMatch | null {
  let totalEnergy = 0;
  for (let i = 0; i < 12; i++) totalEnergy += chroma[i];
  if (totalEnergy < 0.001) return null;

  const norm = new Float32Array(12);
  for (let i = 0; i < 12; i++) norm[i] = chroma[i] / totalEnergy;

  let bestScore = -1;
  let bestMatch: ChordMatch | null = null;

  for (let root = 0; root < 12; root++) {
    for (const tpl of CHORD_TEMPLATES) {
      let inChordEnergy = 0;
      let outChordEnergy = 0;
      const chordSet = new Set(tpl.intervals.map((iv) => (root + iv) % 12));

      for (let pc = 0; pc < 12; pc++) {
        if (chordSet.has(pc)) {
          inChordEnergy += norm[pc];
        } else {
          outChordEnergy += norm[pc];
        }
      }

      // Root emphasis bonus + penalty for non-chord tones + slight simplicity prior for triads
      const rootWeight = norm[root] * 0.35;
      const complexityPenalty = (tpl.intervals.length - 3) * 0.04;
      const score = inChordEnergy - outChordEnergy * 0.9 + rootWeight - complexityPenalty;

      if (score > bestScore) {
        bestScore = score;
        const rootName = CHROMATIC_NOTES[root];
        bestMatch = {
          rootPitchClass: root,
          rootName,
          quality: tpl.quality,
          label: `${rootName}${tpl.suffix}`,
          confidence: Math.max(0, Math.min(1, score)),
          notes: tpl.intervals.map((iv) => CHROMATIC_NOTES[(root + iv) % 12]),
        };
      }
    }
  }

  if (!bestMatch || bestMatch.confidence < 0.42) return null;
  return bestMatch;
}
