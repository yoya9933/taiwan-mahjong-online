/**
 * Procedural Japanese-style pentatonic ambient BGM synthesizer (Web Audio API).
 * Zero external audio assets; warm plucked koto + soft pad chords + gentle wind chime.
 */

const STORAGE_BGM_KEY = 'twmj_bgm_enabled';

// D Yo / Hirajoshi-inspired peaceful pentatonic frequencies (Hz)
// D4, E4, G4, A4, B4, D5, E5, G5, A5
const KOTO_SCALE = [293.66, 329.63, 392.0, 440.0, 493.88, 587.33, 659.25, 783.99, 880.0] as const;

// Calm 4-bar chord progression (root + fifth + ninth pads)
const PAD_CHORDS: ReadonlyArray<readonly number[]> = [
  [146.83, 220.0, 329.63], // Dsus2 (D3, A3, E4)
  [123.47, 196.0, 293.66], // Bm7/G-ish (B2, G3, D4)
  [130.81, 196.0, 293.66], // Cadd9 (C3, G3, D4)
  [110.0, 164.81, 246.94], // Asus2 (A2, E3, B3)
];

// Serene 16-beat melodic motif (index into KOTO_SCALE, or -1 for rest)
const MELODY_PATTERN: ReadonlyArray<number> = [
  5, -1, 4, 3,
  2, -1, 3, 4,
  5, 6, 5, 3,
  4, -1, 2, -1,
  3, -1, 5, 6,
  7, -1, 6, 5,
  4, 3, 2, 3,
  0, -1, -1, -1,
];

class BgmEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private enabled = true;
  private isPlaying = false;
  private timerId: number | null = null;
  private step = 0;

  constructor() {
    try {
      const saved = window.localStorage.getItem(STORAGE_BGM_KEY);
      if (saved !== null) {
        this.enabled = saved === '1';
      }
    } catch {
      // Ignore storage errors
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(next: boolean): void {
    this.enabled = next;
    try {
      window.localStorage.setItem(STORAGE_BGM_KEY, next ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
    if (next) {
      this.start();
    } else {
      this.stop();
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.0001;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  start(): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
    this.masterGain.gain.linearRampToValueAtTime(0.14, now + 0.9);

    if (this.isPlaying) return;
    this.isPlaying = true;

    const tick = () => {
      if (!this.isPlaying || !this.enabled) return;
      this.playStep(this.step);
      this.step = (this.step + 1) % MELODY_PATTERN.length;
    };

    tick();
    // ~72 BPM eighth-note pulse (~415ms per step)
    this.timerId = window.setInterval(tick, 415);
  }

  stop(): void {
    this.isPlaying = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
      this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.35);
    }
  }

  private playStep(stepIdx: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // 1. Warm ambient pad chord every 8 steps (1 bar)
    if (stepIdx % 8 === 0) {
      const chordIdx = Math.floor(stepIdx / 8) % PAD_CHORDS.length;
      const chord = PAD_CHORDS[chordIdx];
      for (const freq of chord) {
        this.playPadNote(freq, now, 3.4);
      }
    }

    // 2. Plucked koto melody note
    const noteIdx = MELODY_PATTERN[stepIdx];
    if (noteIdx >= 0) {
      const freq = KOTO_SCALE[noteIdx];
      this.playKotoPluck(freq, now, 0.24, (stepIdx % 4 === 0 ? -0.22 : 0.22));
    }

    // 3. Soft accompaniment pluck on off-beats
    if (stepIdx % 4 === 2 && noteIdx < 0) {
      const chordIdx = Math.floor(stepIdx / 8) % PAD_CHORDS.length;
      const rootFreq = PAD_CHORDS[chordIdx][1] * 2;
      this.playKotoPluck(rootFreq, now, 0.12, 0.15);
    }

    // 4. Delicate wind-chime harmonic once every 16 steps
    if (stepIdx === 0 || stepIdx === 16) {
      this.playChime(stepIdx === 0 ? 1174.66 : 1318.51, now + 0.08);
    }
  }

  private playKotoPluck(freq: number, startTime: number, volume: number, panVal: number): void {
    if (!this.ctx || !this.masterGain) return;

    const osc = this.ctx.createOscillator();
    const overtone = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    const pan = this.ctx.createStereoPanner();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, startTime);

    overtone.type = 'sine';
    overtone.frequency.setValueAtTime(freq * 2, startTime);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, startTime);
    filter.frequency.exponentialRampToValueAtTime(480, startTime + 0.9);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 1.15);

    pan.pan.value = panVal;

    osc.connect(filter);
    overtone.connect(filter);
    filter.connect(gain);
    gain.connect(pan);
    pan.connect(this.masterGain);

    osc.start(startTime);
    overtone.start(startTime);
    osc.stop(startTime + 1.2);
    overtone.stop(startTime + 1.2);
  }

  private playPadNote(freq: number, startTime: number, duration: number): void {
    if (!this.ctx || !this.masterGain) return;

    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(620, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(0.075, startTime + 0.65);
    gain.gain.linearRampToValueAtTime(0.055, startTime + duration - 0.8);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.05);
  }

  private playChime(freq: number, startTime: number): void {
    if (!this.ctx || !this.masterGain) return;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(0.045, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 1.6);

    osc.connect(gain);
    gain.connect(this.masterGain);

    osc.start(startTime);
    osc.stop(startTime + 1.65);
  }
}

export const bgmEngine = new BgmEngine();
