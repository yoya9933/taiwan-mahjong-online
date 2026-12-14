import type { Seat } from '../../engine';

const SFX_STORAGE_KEY = 'twmj_sfx_enabled';
const VOICE_STORAGE_KEY = 'twmj_voice_enabled';

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;

function readBoolPref(key: string, fallback: boolean): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : raw === 'true';
  } catch {
    return fallback;
  }
}

function writeBoolPref(key: string, val: boolean): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, String(val));
    }
  } catch {
    // Ignore storage quota / privacy errors
  }
}

let sfxEnabled = readBoolPref(SFX_STORAGE_KEY, true);
let voiceEnabled = readBoolPref(VOICE_STORAGE_KEY, true);

function getContext(): AudioContext | null {
  try {
    if (typeof window === 'undefined') return null;
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!audioCtx) {
      audioCtx = new Ctor();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const len = Math.floor(ctx.sampleRate * 0.14);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buf;
  return buf;
}

interface SeatAcoustics {
  pan: number;
  gainScale: number;
  pitchScale: number;
}

function getSeatAcoustics(seat: Seat): SeatAcoustics {
  switch (seat) {
    case 1: // Right opponent
      return { pan: 0.52, gainScale: 0.92, pitchScale: 0.96 };
    case 2: // Top / across opponent
      return { pan: 0, gainScale: 0.85, pitchScale: 1.04 };
    case 3: // Left opponent
      return { pan: -0.52, gainScale: 0.92, pitchScale: 0.93 };
    default: // Self (Seat 0)
      return { pan: 0, gainScale: 1.0, pitchScale: 1.0 };
  }
}

function connectWithPan(ctx: AudioContext, node: AudioNode, pan: number): void {
  if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), ctx.currentTime);
    node.connect(panner);
    panner.connect(ctx.destination);
  } else {
    node.connect(ctx.destination);
  }
}

function playTone(
  freq: number,
  durationSec: number,
  options?: {
    type?: OscillatorType;
    gain?: number;
    endFreq?: number;
    delaySec?: number;
    pan?: number;
  },
): void {
  if (!sfxEnabled) return;
  const ctx = getContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime + (options?.delaySec ?? 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = options?.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, now);
    if (options?.endFreq) {
      osc.frequency.exponentialRampToValueAtTime(options.endFreq, now + durationSec);
    }

    const peak = options?.gain ?? 0.12;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    connectWithPan(ctx, gain, options?.pan ?? 0);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  } catch {
    // Ignore autoplay restrictions
  }
}

function playFilteredSnap(
  centerFreq: number,
  q: number,
  durationSec: number,
  gainPeak: number,
  options?: { delaySec?: number; pan?: number },
): void {
  if (!sfxEnabled) return;
  const ctx = getContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime + (options?.delaySec ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(centerFreq, now);
    filter.Q.setValueAtTime(q, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    src.connect(filter);
    filter.connect(gain);
    connectWithPan(ctx, gain, options?.pan ?? 0);
    src.start(now);
    src.stop(now + durationSec + 0.015);
  } catch {
    // Ignore audio errors
  }
}

function speakChinese(text: string, isFemale = true): void {
  if (!voiceEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'zh-TW';
    utter.rate = 1.1;
    utter.pitch = isFemale ? 1.2 : 0.86;
    utter.volume = 0.88;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speech synthesis failures
  }
}

export const soundEngine = {
  unlock(): void {
    const ctx = getContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  },

  isSfxEnabled(): boolean {
    return sfxEnabled;
  },

  setSfxEnabled(next: boolean): void {
    sfxEnabled = next;
    writeBoolPref(SFX_STORAGE_KEY, next);
    if (next) this.unlock();
  },

  isVoiceEnabled(): boolean {
    return voiceEnabled;
  },

  setVoiceEnabled(next: boolean): void {
    voiceEnabled = next;
    writeBoolPref(VOICE_STORAGE_KEY, next);
    if (!next && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
  },

  playTileHover(): void {
    playTone(1950, 0.013, { type: 'triangle', gain: 0.026, endFreq: 1450 });
  },

  playTileSelect(): void {
    playTone(1780, 0.032, { type: 'triangle', gain: 0.095, endFreq: 1180 });
    playFilteredSnap(3200, 2.2, 0.018, 0.065);
  },

  playTileDiscard(seat: Seat = 0, delaySec = 0): void {
    const { pan, gainScale, pitchScale } = getSeatAcoustics(seat);
    // 1. Deep mahogany table thump
    playTone(210 * pitchScale, 0.082, {
      type: 'triangle',
      gain: 0.27 * gainScale,
      endFreq: 68 * pitchScale,
      delaySec,
      pan,
    });
    // 2. Crisp ivory-ceramic tile body clack
    playTone(960 * pitchScale, 0.03, {
      type: 'triangle',
      gain: 0.13 * gainScale,
      endFreq: 430 * pitchScale,
      delaySec,
      pan,
    });
    // 3. Sharp velvet felt snap transient
    playFilteredSnap(2450 * pitchScale, 1.75, 0.044, 0.23 * gainScale, {
      delaySec,
      pan,
    });
  },

  playTileDraw(seat: Seat = 0, delaySec = 0): void {
    const { pan, gainScale, pitchScale } = getSeatAcoustics(seat);
    playTone(1220 * pitchScale, 0.024, {
      type: 'sine',
      gain: 0.052 * gainScale,
      endFreq: 860 * pitchScale,
      delaySec,
      pan,
    });
    playFilteredSnap(2900 * pitchScale, 2.5, 0.015, 0.038 * gainScale, {
      delaySec,
      pan,
    });
  },

  playDealBatch(batchIndex = 0): void {
    // 4 rapid ivory tile clacks simulating grabbing a 4-tile stack from the wall
    const basePitch = 1 + batchIndex * 0.04;
    for (let i = 0; i < 4; i++) {
      const delaySec = i * 0.028;
      playTone((1350 + i * 70) * basePitch, 0.022, {
        type: 'triangle',
        gain: 0.065,
        endFreq: 880 * basePitch,
        delaySec,
      });
      playFilteredSnap(2800 * basePitch, 2.1, 0.016, 0.06, { delaySec });
    }
  },

  playSortSweep(): void {
    // Smooth tile-sliding whoosh followed by crisp alignment tap
    playFilteredSnap(1650, 0.9, 0.14, 0.09, { delaySec: 0 });
    playFilteredSnap(2400, 1.4, 0.09, 0.08, { delaySec: 0.11 });
    playTone(1580, 0.036, {
      type: 'triangle',
      gain: 0.11,
      endFreq: 1020,
      delaySec: 0.22,
    });
    playFilteredSnap(3100, 2.2, 0.022, 0.1, { delaySec: 0.22 });
  },

  playFlower(seat: Seat = 0, delaySec = 0): void {
    const { pan, gainScale } = getSeatAcoustics(seat);
    playTone(1046.5, 0.14, { type: 'sine', gain: 0.085 * gainScale, delaySec, pan });
    playTone(1318.5, 0.19, {
      type: 'sine',
      gain: 0.085 * gainScale,
      delaySec: delaySec + 0.065,
      pan,
    });
  },

  playStamp(): void {
    playTone(880, 0.065, { type: 'sine', gain: 0.065 });
    playTone(1174.66, 0.1, { type: 'sine', gain: 0.055, delaySec: 0.045 });
  },

  playYourTurn(): void {
    playTone(784, 0.11, { type: 'sine', gain: 0.085 });
    playTone(1174.66, 0.18, { type: 'sine', gain: 0.095, delaySec: 0.08 });
  },

  playClaimPrompt(): void {
    playTone(659.25, 0.1, { type: 'triangle', gain: 0.1 });
    playTone(880, 0.18, { type: 'triangle', gain: 0.11, delaySec: 0.08 });
  },

  playMeldCall(
    kind: 'chow' | 'pung' | 'kong',
    seat: Seat = 0,
    isFemale = true,
  ): void {
    const { pan, gainScale } = getSeatAcoustics(seat);
    // Tile meld clack + taiko accent
    playTone(168, 0.16, { type: 'sine', gain: 0.26 * gainScale, endFreq: 52, pan });
    playFilteredSnap(2100, 1.5, 0.052, 0.2 * gainScale, { pan });
    playTone(587.33, 0.15, { type: 'triangle', gain: 0.1 * gainScale, delaySec: 0.03, pan });
    playTone(880, 0.22, { type: 'triangle', gain: 0.11 * gainScale, delaySec: 0.09, pan });

    const spoken = kind === 'chow' ? '吃' : kind === 'pung' ? '碰' : '槓';
    speakChinese(spoken, isFemale);
  },

  playWinFanfare(label: string, isFemale = true): void {
    const notes = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
    notes.forEach((freq, idx) => {
      playTone(freq, idx === notes.length - 1 ? 0.58 : 0.2, {
        type: 'triangle',
        gain: 0.13,
        delaySec: idx * 0.075,
      });
    });
    speakChinese(label.replace(/[！!]/g, ''), isFemale);
  },

  playExhaustiveDraw(): void {
    playTone(392, 0.2, { type: 'sine', gain: 0.09 });
    playTone(329.63, 0.22, { type: 'sine', gain: 0.08, delaySec: 0.14 });
    playTone(293.66, 0.35, { type: 'sine', gain: 0.08, delaySec: 0.28 });
  },
};
