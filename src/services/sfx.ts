import { Rarity } from '../types/card';

type AudioContextConstructor = new () => AudioContext;

interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: AudioContextConstructor;
}

let audioCtx: AudioContext | null = null;
let cachedNoiseBuffer: AudioBuffer | null = null;
let globalMuted = false;
let lastTearTickAt = 0;

function getAudioContext(): AudioContext | null {
  if (globalMuted || typeof window === 'undefined') {
    return null;
  }

  try {
    if (!audioCtx) {
      const win = window as WindowWithWebkitAudio;
      const Ctor = window.AudioContext ?? win.webkitAudioContext;
      if (!Ctor) return null;
      audioCtx = new Ctor();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {
        // 浏览器自动播放策略拦截时静默降级
      });
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (cachedNoiseBuffer && cachedNoiseBuffer.sampleRate === ctx.sampleRate) {
    return cachedNoiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.35);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  cachedNoiseBuffer = buffer;
  return buffer;
}

function scheduleTone(
  ctx: AudioContext,
  opts: {
    type: OscillatorType;
    startFreq: number;
    endFreq?: number;
    duration: number;
    gain: number;
    delay?: number;
  },
): void {
  const startTime = ctx.currentTime + (opts.delay ?? 0);
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();

  osc.type = opts.type;
  osc.frequency.setValueAtTime(opts.startFreq, startTime);
  if (opts.endFreq && opts.endFreq !== opts.startFreq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endFreq), startTime + opts.duration);
  }

  amp.gain.setValueAtTime(0.0001, startTime);
  amp.gain.linearRampToValueAtTime(opts.gain, startTime + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, startTime + opts.duration);

  osc.connect(amp);
  amp.connect(ctx.destination);

  osc.start(startTime);
  osc.stop(startTime + opts.duration + 0.02);
}

export function setSfxMuted(muted: boolean): void {
  globalMuted = muted;
}

export function isSfxMuted(): boolean {
  return globalMuted;
}

export function playPackSelect(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  scheduleTone(ctx, { type: 'triangle', startFreq: 560, endFreq: 780, duration: 0.07, gain: 0.06 });
}

export function playFoilPinch(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const source = ctx.createBufferSource();
  source.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.setValueAtTime(2400, ctx.currentTime);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.055, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  source.start();
  source.stop(ctx.currentTime + 0.09);

  scheduleTone(ctx, { type: 'triangle', startFreq: 920, endFreq: 1180, duration: 0.06, gain: 0.035 });
}

export function playTearProgress(ratio: number): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const nowMs = Date.now();
  if (nowMs - lastTearTickAt < 48) return;
  lastTearTickAt = nowMs;

  const clamped = Math.min(1, Math.max(0, ratio));
  const source = ctx.createBufferSource();
  source.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(1400 + clamped * 2200, ctx.currentTime);
  filter.Q.setValueAtTime(2.6, ctx.currentTime);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.045 + clamped * 0.04, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.045);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  source.start();
  source.stop(ctx.currentTime + 0.05);
}

export function playTearRip(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const source = ctx.createBufferSource();
  source.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(1100, ctx.currentTime);
  filter.frequency.exponentialRampToValueAtTime(3400, ctx.currentTime + 0.16);
  filter.Q.setValueAtTime(1.8, ctx.currentTime);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.14, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  source.start();
  source.stop(ctx.currentTime + 0.21);

  scheduleTone(ctx, { type: 'sine', startFreq: 880, endFreq: 1420, duration: 0.14, gain: 0.08, delay: 0.05 });
}

export function playCardFlip(rarity: Rarity): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  switch (rarity) {
    case 'D':
      scheduleTone(ctx, { type: 'triangle', startFreq: 392, endFreq: 440, duration: 0.11, gain: 0.055 });
      break;
    case 'C':
      scheduleTone(ctx, { type: 'triangle', startFreq: 523.25, endFreq: 659.25, duration: 0.15, gain: 0.07 });
      break;
    case 'B':
      scheduleTone(ctx, { type: 'sine', startFreq: 587.33, endFreq: 783.99, duration: 0.2, gain: 0.08 });
      scheduleTone(ctx, { type: 'triangle', startFreq: 880, duration: 0.18, gain: 0.05, delay: 0.04 });
      break;
    case 'A':
      scheduleTone(ctx, { type: 'sine', startFreq: 659.25, duration: 0.24, gain: 0.085 });
      scheduleTone(ctx, { type: 'triangle', startFreq: 987.77, duration: 0.26, gain: 0.06, delay: 0.05 });
      scheduleTone(ctx, { type: 'sine', startFreq: 1318.51, duration: 0.28, gain: 0.05, delay: 0.1 });
      break;
    case 'F':
      scheduleTone(ctx, { type: 'sawtooth', startFreq: 196, endFreq: 98, duration: 0.28, gain: 0.065 });
      break;
    case 'S':
      scheduleTone(ctx, { type: 'sine', startFreq: 523.25, duration: 0.25, gain: 0.08 });
      scheduleTone(ctx, { type: 'sine', startFreq: 783.99, duration: 0.28, gain: 0.075, delay: 0.06 });
      break;
  }
}

export function playLegendaryBuildUp(rarity: 'S' | 'F'): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  if (rarity === 'S') {
    scheduleTone(ctx, { type: 'sine', startFreq: 261.63, endFreq: 523.25, duration: 0.55, gain: 0.08 });
    scheduleTone(ctx, { type: 'triangle', startFreq: 392.0, endFreq: 783.99, duration: 0.55, gain: 0.05, delay: 0.04 });
  } else {
    scheduleTone(ctx, { type: 'sawtooth', startFreq: 146.83, endFreq: 73.42, duration: 0.55, gain: 0.055 });
    scheduleTone(ctx, { type: 'sine', startFreq: 110, endFreq: 55, duration: 0.6, gain: 0.09 });
  }
}

export function playLegendaryStep(stepIndex: number, rarity: 'S' | 'F'): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  if (rarity === 'S') {
    const sScale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const freq = sScale[Math.min(sScale.length - 1, Math.max(0, stepIndex))] ?? 523.25;
    scheduleTone(ctx, { type: 'sine', startFreq: freq, endFreq: freq * 1.02, duration: 0.22, gain: 0.075 });
    scheduleTone(ctx, { type: 'triangle', startFreq: freq * 2, duration: 0.16, gain: 0.03, delay: 0.02 });
  } else {
    const fScale = [329.63, 311.13, 293.66, 277.18, 261.63, 220.0];
    const freq = fScale[Math.min(fScale.length - 1, Math.max(0, stepIndex))] ?? 261.63;
    scheduleTone(ctx, { type: 'triangle', startFreq: freq, endFreq: freq * 0.94, duration: 0.22, gain: 0.07 });
  }
}

export function playLegendaryBurst(rarity: 'S' | 'F'): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  if (rarity === 'S') {
    const chord = [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.51];
    chord.forEach((freq, idx) => {
      scheduleTone(ctx, {
        type: idx % 2 === 0 ? 'sine' : 'triangle',
        startFreq: freq,
        duration: 0.65,
        gain: 0.055,
        delay: idx * 0.025,
      });
    });
  } else {
    scheduleTone(ctx, { type: 'sawtooth', startFreq: 164.81, endFreq: 55, duration: 0.55, gain: 0.08 });
    scheduleTone(ctx, { type: 'sine', startFreq: 82.41, endFreq: 41.2, duration: 0.65, gain: 0.12 });
    scheduleTone(ctx, { type: 'square', startFreq: 880, endFreq: 220, duration: 0.18, gain: 0.035 });
  }
}

export function playLevelUp(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((freq, idx) => {
    scheduleTone(ctx, {
      type: 'triangle',
      startFreq: freq,
      duration: 0.22,
      gain: 0.065,
      delay: idx * 0.07,
    });
  });
}

export function playSellCoin(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  scheduleTone(ctx, { type: 'sine', startFreq: 1046.5, duration: 0.09, gain: 0.07 });
  scheduleTone(ctx, { type: 'sine', startFreq: 1567.98, duration: 0.16, gain: 0.07, delay: 0.055 });
}
