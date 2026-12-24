// Dizzys Diner sound effects. All cues work offline.

import type { PlaySfxOptions, SoundEffectId } from '../types/audio';
import { orderBellFor } from './orderBell';

export const EPSILON_GAIN = 0.0001;
export const MIN_FREQ_HZ = 20;
export const MAX_FREQ_HZ = 20000;
export const MIN_LFO_RATE_HZ = 0.1;
export const MAX_LFO_RATE_HZ = 40;
export const MIN_SAMPLE_RATE_HZ = 3000;
export const MAX_SAMPLE_RATE_HZ = 192000;
export const MAX_COMBO_STEP = 8;

export const ALL_SOUND_EFFECT_IDS: readonly SoundEffectId[] = [
  'door_chime',
  'seat_pop',
  'order_scribble',
  'order_wheel_ding',
  'kitchen_sizzle',
  'cook_ready_bell',
  'dish_serve_clink',
  'eat_happy_chime',
  'cash_register',
  'bus_tub_clatter',
  'combo_fanfare',
  'color_chain_pop',
  'coffee_pour',
  'podium_soothe',
  'jukebox_riff',
  'angry_steam_buzz',
  'walkout_trombone',
  'star_unlock',
] as const;

/** Per-cue cooldown gates in milliseconds (prevents rush-hour audio saturation). */
export const SFX_COOLDOWNS_MS: Readonly<Record<SoundEffectId, number>> = {
  door_chime: 150,
  seat_pop: 50,
  order_scribble: 60,
  order_wheel_ding: 60,
  kitchen_sizzle: 120,
  // Keep a pair of strikes (187 ms apart) distinct from the next order.
  cook_ready_bell: 650,
  dish_serve_clink: 50,
  eat_happy_chime: 100,
  cash_register: 70,
  bus_tub_clatter: 70,
  combo_fanfare: 50,
  color_chain_pop: 60,
  coffee_pour: 80,
  podium_soothe: 120,
  jukebox_riff: 400,
  angry_steam_buzz: 150,
  walkout_trombone: 250,
  star_unlock: 100,
} as const;

const noiseBufferCache = new WeakMap<AudioContext, AudioBuffer>();

export function isContextClosed(ctx: AudioContext | null): boolean {
  if (!ctx) {
    return true;
  }
  try {
    return ctx.state === 'closed';
  } catch {
    return true;
  }
}

export function safeCurrentTime(ctx: AudioContext): number {
  try {
    const t = ctx.currentTime;
    return typeof t === 'number' && Number.isFinite(t) && t >= 0 ? t : 0;
  } catch {
    return 0;
  }
}

export function clampFreq(hz: number): number {
  if (typeof hz !== 'number' || !Number.isFinite(hz)) {
    return 440;
  }
  return Math.min(MAX_FREQ_HZ, Math.max(MIN_FREQ_HZ, hz));
}

export function clampLfoRate(hz: number): number {
  if (typeof hz !== 'number' || !Number.isFinite(hz)) {
    return 5.0;
  }
  return Math.min(MAX_LFO_RATE_HZ, Math.max(MIN_LFO_RATE_HZ, hz));
}

export function clampGain(gain: number): number {
  if (typeof gain !== 'number' || !Number.isFinite(gain)) {
    return EPSILON_GAIN;
  }
  return Math.min(1.0, Math.max(EPSILON_GAIN, gain));
}

export function sanitizeComboStep(comboStep?: number): number {
  if (typeof comboStep !== 'number' || !Number.isFinite(comboStep)) {
    return 1;
  }
  return Math.min(MAX_COMBO_STEP, Math.max(1, Math.floor(comboStep)));
}

export function sanitizeVolumeScale(volumeScale?: number): number {
  if (volumeScale === undefined || typeof volumeScale !== 'number' || !Number.isFinite(volumeScale)) {
    return 1.0;
  }
  return Math.min(1.0, Math.max(0, volumeScale));
}

export function semitoneMultiplier(semitones: number): number {
  return Math.pow(2, semitones / 12);
}

/**
 * Lazily creates and caches a 1-second deterministic white-noise AudioBuffer per AudioContext.
 * Using WeakMap prevents both GC churn across SFX triggers and cross-context leaks.
 */
export function getCachedNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const cached = noiseBufferCache.get(ctx);
  if (cached) {
    return cached;
  }
  const sampleRate =
    typeof ctx.sampleRate === 'number' &&
    Number.isFinite(ctx.sampleRate) &&
    ctx.sampleRate >= MIN_SAMPLE_RATE_HZ &&
    ctx.sampleRate <= MAX_SAMPLE_RATE_HZ
      ? Math.round(ctx.sampleRate)
      : 44100;
  const length = Math.max(1, sampleRate);
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const channel = buffer.getChannelData(0);

  // Deterministic xorshift32 white noise in [-1, 1]
  let seed = 0x2014d1a5;
  for (let i = 0; i < channel.length; i += 1) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    channel[i] = ((seed >>> 0) / 0xffffffff) * 2 - 1;
  }

  noiseBufferCache.set(ctx, buffer);
  return buffer;
}

/**
 * Computes a guaranteed finite, non-negative, in-range buffer offset for
 * AudioBufferSourceNode.start(when, offset) even under hostile buffer.duration values.
 */
export function computeSafeBufferOffset(buffer: AudioBuffer, rawOffset?: number): number {
  if (
    rawOffset === undefined ||
    typeof rawOffset !== 'number' ||
    !Number.isFinite(rawOffset) ||
    rawOffset <= 0
  ) {
    return 0;
  }
  const rawDuration = buffer.duration;
  if (typeof rawDuration !== 'number' || !Number.isFinite(rawDuration) || rawDuration <= 0.1) {
    return 0;
  }
  const maxOffset = Math.max(0, rawDuration - 0.05);
  if (maxOffset <= 0) {
    return 0;
  }
  const offset = rawOffset % maxOffset;
  return Number.isFinite(offset) && offset >= 0 ? offset : 0;
}

/**
 * Safely disconnects every AudioNode in a list, isolating per-node exceptions.
 */
export function disconnectNodes(nodes: readonly AudioNode[]): void {
  for (const node of nodes) {
    try {
      node.disconnect();
    } catch {
      // Node may already be disconnected
    }
  }
}

/**
 * Registers strict one-shot cleanup on source.onended so every temporary AudioNode
 * in the voice graph disconnects immediately upon completion.
 */
export function bindAutoDisconnect(
  source: AudioScheduledSourceNode,
  nodes: readonly AudioNode[],
): void {
  source.onended = () => {
    source.onended = null;
    disconnectNodes(nodes);
  };
}

/**
 * Schedules a click-free attack-(hold)-exponential-decay envelope on a GainNode.
 * Never passes 0 or non-finite values to exponentialRampToValueAtTime.
 * Returns the exact source stop timestamp.
 */
export function scheduleADEnvelope(
  gainParam: AudioParam,
  tStart: number,
  attackSec: number,
  tEnd: number,
  peakGain: number,
  holdSec = 0,
): number {
  const safeStart = Math.max(0, Number.isFinite(tStart) ? tStart : 0);
  const safeAttack = Math.max(0.002, Number.isFinite(attackSec) ? attackSec : 0.005);
  const safeHold = Number.isFinite(holdSec) && holdSec > 0 ? holdSec : 0;
  const tPeak = safeStart + safeAttack;
  const tHoldEnd = tPeak + safeHold;
  const safeEnd = Math.max(tHoldEnd + 0.006, Number.isFinite(tEnd) ? tEnd : tHoldEnd + 0.05);
  const safePeak = clampGain(peakGain);

  gainParam.setValueAtTime(EPSILON_GAIN, safeStart);
  gainParam.linearRampToValueAtTime(safePeak, tPeak);
  if (safeHold > 0) {
    gainParam.setValueAtTime(safePeak, tHoldEnd);
  }
  gainParam.exponentialRampToValueAtTime(EPSILON_GAIN, safeEnd);
  gainParam.linearRampToValueAtTime(0, safeEnd + 0.004);
  return safeEnd + 0.008;
}

interface ToneVoiceParams {
  type: OscillatorType;
  freqStart: number;
  freqEnd?: number;
  freqRampEnd?: number;
  startTime: number;
  endTime: number;
  attackSec: number;
  peakGain: number;
  holdSec?: number;
  filter?: {
    type: BiquadFilterType;
    frequency: number;
    q?: number;
  };
  vibrato?: {
    rateHz: number;
    depthHz: number;
  };
}

export function scheduleToneVoice(
  ctx: AudioContext,
  destination: AudioNode,
  params: ToneVoiceParams,
): void {
  const allocatedNodes: AudioNode[] = [];
  let osc: OscillatorNode | null = null;
  let lfo: OscillatorNode | null = null;
  let oscStarted = false;
  let lfoStarted = false;

  try {
    osc = ctx.createOscillator();
    allocatedNodes.push(osc);
    const gain = ctx.createGain();
    allocatedNodes.push(gain);
    const voiceNodes: AudioNode[] = [osc, gain];

    osc.type = params.type;
    const fStart = clampFreq(params.freqStart);
    osc.frequency.setValueAtTime(fStart, params.startTime);

    if (params.freqEnd !== undefined) {
      const fEnd = clampFreq(params.freqEnd);
      const rawRampEnd = params.freqRampEnd ?? params.endTime;
      const rampEnd = Math.max(
        params.startTime + 0.005,
        Number.isFinite(rawRampEnd) ? rawRampEnd : params.startTime + 0.05,
      );
      osc.frequency.exponentialRampToValueAtTime(fEnd, rampEnd);
    }

    if (params.filter) {
      const filter = ctx.createBiquadFilter();
      allocatedNodes.push(filter);
      voiceNodes.push(filter);
      filter.type = params.filter.type;
      filter.frequency.setValueAtTime(clampFreq(params.filter.frequency), params.startTime);
      if (params.filter.q !== undefined && Number.isFinite(params.filter.q)) {
        filter.Q.setValueAtTime(Math.max(0.001, params.filter.q), params.startTime);
      }
      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }

    gain.connect(destination);

    const stopTime = scheduleADEnvelope(
      gain.gain,
      params.startTime,
      params.attackSec,
      params.endTime,
      params.peakGain,
      params.holdSec,
    );

    if (params.vibrato) {
      lfo = ctx.createOscillator();
      allocatedNodes.push(lfo);
      const lfoGain = ctx.createGain();
      allocatedNodes.push(lfoGain);
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(clampLfoRate(params.vibrato.rateHz), params.startTime);
      const safeDepth =
        typeof params.vibrato.depthHz === 'number' && Number.isFinite(params.vibrato.depthHz)
          ? Math.max(0, params.vibrato.depthHz)
          : 0;
      lfoGain.gain.setValueAtTime(safeDepth, params.startTime);
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);
      bindAutoDisconnect(lfo, [lfo, lfoGain]);
      lfo.start(params.startTime);
      lfoStarted = true;
      lfo.stop(stopTime);
    }

    bindAutoDisconnect(osc, voiceNodes);
    osc.start(params.startTime);
    oscStarted = true;
    osc.stop(stopTime);
  } catch {
    if (lfo) {
      lfo.onended = null;
      if (lfoStarted) {
        try {
          lfo.stop(params.startTime);
        } catch {
          // Ignore stop error during rollback
        }
      }
    }
    if (osc) {
      osc.onended = null;
      if (oscStarted) {
        try {
          osc.stop(params.startTime);
        } catch {
          // Ignore stop error during rollback
        }
      }
    }
    disconnectNodes(allocatedNodes);
  }
}

interface NoiseBurstParams {
  startTime: number;
  endTime: number;
  attackSec: number;
  peakGain: number;
  holdSec?: number;
  filterType: BiquadFilterType;
  freqStart: number;
  freqEnd?: number;
  freqRampEnd?: number;
  q?: number;
  bufferOffsetSec?: number;
}

export function scheduleNoiseBurst(
  ctx: AudioContext,
  destination: AudioNode,
  params: NoiseBurstParams,
): void {
  const allocatedNodes: AudioNode[] = [];
  let src: AudioBufferSourceNode | null = null;
  let srcStarted = false;

  try {
    const buffer = getCachedNoiseBuffer(ctx);
    src = ctx.createBufferSource();
    allocatedNodes.push(src);
    const filter = ctx.createBiquadFilter();
    allocatedNodes.push(filter);
    const gain = ctx.createGain();
    allocatedNodes.push(gain);

    src.buffer = buffer;
    src.loop = true;

    filter.type = params.filterType;
    filter.frequency.setValueAtTime(clampFreq(params.freqStart), params.startTime);
    if (params.freqEnd !== undefined) {
      const rawRampEnd = params.freqRampEnd ?? params.endTime;
      const rampEnd = Math.max(
        params.startTime + 0.005,
        Number.isFinite(rawRampEnd) ? rawRampEnd : params.startTime + 0.05,
      );
      filter.frequency.exponentialRampToValueAtTime(clampFreq(params.freqEnd), rampEnd);
    }
    if (params.q !== undefined && Number.isFinite(params.q)) {
      filter.Q.setValueAtTime(Math.max(0.001, params.q), params.startTime);
    }

    src.connect(filter);
    filter.connect(gain);
    gain.connect(destination);

    const stopTime = scheduleADEnvelope(
      gain.gain,
      params.startTime,
      params.attackSec,
      params.endTime,
      params.peakGain,
      params.holdSec,
    );

    bindAutoDisconnect(src, allocatedNodes);
    const offset = computeSafeBufferOffset(buffer, params.bufferOffsetSec);
    src.start(params.startTime, offset);
    srcStarted = true;
    src.stop(stopTime);
  } catch {
    if (src) {
      src.onended = null;
      if (srcStarted) {
        try {
          src.stop(params.startTime);
        } catch {
          // Ignore stop error during rollback
        }
      }
    }
    disconnectNodes(allocatedNodes);
  }
}

/**
 * Synthesizes one of the 18 canonical Dizzys Diner retro SFX cues directly into destination.
 */
export function synthesizeSfx(
  ctx: AudioContext,
  destination: AudioNode,
  cue: SoundEffectId,
  opts?: PlaySfxOptions,
): void {
  const scale = sanitizeVolumeScale(opts?.volumeScale);
  if (scale <= 0) {
    return;
  }

  const comboStep = sanitizeComboStep(opts?.comboStep);
  const t0 = safeCurrentTime(ctx);
  const g = (base: number): number => clampGain(base * scale);

  switch (cue) {
    case 'door_chime': {
      // 1. 2-tone shop entrance bell (E6 -> C6) with harmonic shimmer (420ms)
      scheduleToneVoice(ctx, destination, {
        type: 'sine',
        freqStart: 1318.51,
        startTime: t0,
        endTime: t0 + 0.185,
        attackSec: 0.005,
        peakGain: g(0.28),
      });
      scheduleToneVoice(ctx, destination, {
        type: 'triangle',
        freqStart: 1318.51,
        startTime: t0,
        endTime: t0 + 0.175,
        attackSec: 0.005,
        peakGain: g(0.10),
      });
      scheduleToneVoice(ctx, destination, {
        type: 'sine',
        freqStart: 2637.02,
        startTime: t0,
        endTime: t0 + 0.145,
        attackSec: 0.004,
        peakGain: g(0.09),
      });

      const tSecond = t0 + 0.110;
      scheduleToneVoice(ctx, destination, {
        type: 'sine',
        freqStart: 1046.5,
        startTime: tSecond,
        endTime: t0 + 0.420,
        attackSec: 0.005,
        peakGain: g(0.30),
      });
      scheduleToneVoice(ctx, destination, {
        type: 'triangle',
        freqStart: 1046.5,
        startTime: tSecond,
        endTime: t0 + 0.400,
        attackSec: 0.005,
        peakGain: g(0.10),
      });
      scheduleToneVoice(ctx, destination, {
        type: 'sine',
        freqStart: 2093.0,
        startTime: tSecond,
        endTime: t0 + 0.340,
        attackSec: 0.004,
        peakGain: g(0.08),
      });
      break;
    }

    case 'seat_pop': {
      // 2. Bouncy booth cushion pop + warm thump (120ms)
      scheduleToneVoice(ctx, destination, {
        type: 'triangle',
        freqStart: 220,
        freqEnd: 480,
        freqRampEnd: t0 + 0.095,
        startTime: t0,
        endTime: t0 + 0.120,
        attackSec: 0.004,
        peakGain: g(0.34),
      });
      scheduleToneVoice(ctx, destination, {
        type: 'sine',
        freqStart: 110,
        freqEnd: 65,
        freqRampEnd: t0 + 0.080,
        startTime: t0,
        endTime: t0 + 0.085,
        attackSec: 0.004,
        peakGain: g(0.26),
        filter: { type: 'lowpass', frequency: 260, q: 1.0 },
      });
      break;
    }

    case 'order_scribble': {
      // 3. 3 crisp pencil-on-pad scribble bursts (160ms)
      const strokes: ReadonlyArray<{ offset: number; dur: number; freq: number; bufOff: number }> = [
        { offset: 0.0, dur: 0.042, freq: 2200, bufOff: 0.02 },
        { offset: 0.045, dur: 0.042, freq: 2400, bufOff: 0.21 },
        { offset: 0.090, dur: 0.062, freq: 2650, bufOff: 0.47 },
      ];
      for (const stroke of strokes) {
        scheduleNoiseBurst(ctx, destination, {
          startTime: t0 + stroke.offset,
          endTime: t0 + stroke.offset + stroke.dur,
          attackSec: 0.004,
          peakGain: g(0.30),
          filterType: 'bandpass',
          freqStart: stroke.freq,
          q: 4.0,
          bufferOffsetSec: stroke.bufOff,
        });
      }
      break;
    }

    case 'order_wheel_ding': {
      // 4. Metallic carousel spin rattle + crisp G6 ping (180ms)
      scheduleNoiseBurst(ctx, destination, {
        startTime: t0,
        endTime: t0 + 0.045,
        attackSec: 0.003,
        peakGain: g(0.22),
        filterType: 'bandpass',
        freqStart: 3600,
        q: 3.0,
        bufferOffsetSec: 0.11,
      });
      scheduleToneVoice(ctx, destination, {
        type: 'sine',
        freqStart: 1567.98,
        startTime: t0 + 0.025,
        endTime: t0 + 0.180,
        attackSec: 0.003,
        peakGain: g(0.28),
      });
      scheduleToneVoice(ctx, destination, {
        type: 'sine',
        freqStart: 3141.2,
        startTime: t0 + 0.025,
        endTime: t0 + 0.145,
        attackSec: 0.003,
        peakGain: g(0.08),
      });
      break;
    }

    case 'kitchen_sizzle': {
      for (const delay of [.006,.074,.102,.192]) {
        scheduleNoiseBurst(ctx, destination, {
          startTime:t0+delay, endTime:t0+delay+.017, attackSec:.002,
          peakGain:g(.105), filterType:'bandpass', freqStart:1900+delay*15000,
          q:2.5, bufferOffsetSec:.11+delay,
        });
      }
      // 5. High-passed grill sizzle envelope (260ms)
      scheduleNoiseBurst(ctx, destination, {
        startTime: t0,
        endTime: t0 + 0.260,
        attackSec: 0.025,
        holdSec: 0.055,
        peakGain: g(0.24),
        filterType: 'highpass',
        freqStart: 3200,
        q: 0.9,
        bufferOffsetSec: 0.31,
      });
      break;
    }

    case 'cook_ready_bell': {
      const bell = orderBellFor(ctx);
      if (bell) {
        const source = ctx.createBufferSource();
        const gain = ctx.createGain();
        try {
          source.buffer = bell;
          gain.gain.setValueAtTime(g(1), t0);
          source.connect(gain);
          gain.connect(destination);
          bindAutoDisconnect(source, [source, gain]);
          source.start(t0);
          source.stop(t0 + bell.duration);
        } catch {
          disconnectNodes([source, gain]);
        }
        break;
      }

      // Fall back immediately if the clip hasn't decoded. Never ring late
      // or replay a previous order when the decoder finishes.
      const modes = [
        // Hz, peak, decay seconds
        [493, .185, 1.85], [497, .076, 1.55],
        [988, .205, 2.15], [1476, .103, 1.29],
        [2084, .094, .86], [2716, .068, .58], [3970, .043, .32],
      ] as const;
      for (const [delay, strength] of [[0, 1], [.202, .68]] as const) {
        const strike = t0 + delay;
        scheduleNoiseBurst(ctx, destination, {
          startTime: strike, endTime: strike + .036, attackSec: .002,
          peakGain: g(.16 * strength), filterType: 'bandpass',
          freqStart: 2240, q: 1.8, bufferOffsetSec: .15 + delay,
        });
        for (const [freq, level, decay] of modes) {
          scheduleToneVoice(ctx, destination, {
            type: 'sine', freqStart: freq,
            startTime: strike, endTime: strike + decay,
            attackSec: .003, holdSec: .012, peakGain: g(level * strength),
          });
        }
      }
      break;
    }

    case 'dish_serve_clink': {
      for (const hz of [2220, 3080]) {
        scheduleToneVoice(ctx, destination, {
          type:'sine', freqStart:hz, startTime:t0+.029, endTime:t0+.125,
          attackSec:.002, peakGain:g(.073),
        });
      }
      // 7. Ceramic plate click + wooden booth knock + confirmation blip (140ms)
      scheduleNoiseBurst(ctx, destination, {
        startTime: t0,
        endTime: t0 + 0.028,
        attackSec: 0.003,
        peakGain: g(0.26),
        filterType: 'bandpass',
        freqStart: 1800,
        q: 5.0,
        bufferOffsetSec: 0.08,
      });
      scheduleToneVoice(ctx, destination, {
        type: 'triangle',
        freqStart: 320,
        freqEnd: 180,
        freqRampEnd: t0 + 0.045,
        startTime: t0,
        endTime: t0 + 0.048,
        attackSec: 0.003,
        peakGain: g(0.24),
      });
      scheduleToneVoice(ctx, destination, {
        type: 'sine',
        freqStart: 880,
        startTime: t0 + 0.020,
        endTime: t0 + 0.140,
        attackSec: 0.004,
        peakGain: g(0.22),
      });
      break;
    }

    case 'eat_happy_chime': {
      // 8. Warm glockenspiel major 3rd C6 -> E6 (180ms)
      scheduleToneVoice(ctx, destination, {
        type: 'triangle',
        freqStart: 1046.5,
        startTime: t0,
        endTime: t0 + 0.095,
        attackSec: 0.004,
        peakGain: g(0.24),
      });
      scheduleToneVoice(ctx, destination, {
        type: 'triangle',
        freqStart: 1318.51,
        startTime: t0 + 0.065,
        endTime: t0 + 0.180,
        attackSec: 0.004,
        peakGain: g(0.28),
      });
      break;
    }

    case 'cash_register': {
      // 9. Metallic ratchet drawer + brass bell triad B5/E6/B6 (450ms)
      scheduleNoiseBurst(ctx, destination, {
        startTime: t0,
        endTime: t0 + 0.040,
        attackSec: 0.003,
        peakGain: g(0.30),
        filterType: 'bandpass',
        freqStart: 4200,
        q: 3.5,
        bufferOffsetSec: 0.19,
      });
      scheduleToneVoice(ctx, destination, {
        type: 'triangle',
        freqStart: 260,
        startTime: t0,
        endTime: t0 + 0.036,
        attackSec: 0.003,
        peakGain: g(0.20),
      });
      scheduleNoiseBurst(ctx, destination, {
        startTime:t0+.063, endTime:t0+.123, attackSec:.006,
        peakGain:g(.16), filterType:'bandpass', freqStart:930, q:1.6, bufferOffsetSec:.41,
      });
      const bellStart = t0 + 0.045;
      const bellNotes: ReadonlyArray<{ freq: number; gain: number }> = [
        { freq: 987.77, gain: 0.24 },
        { freq: 1318.51, gain: 0.26 },
        { freq: 1975.53, gain: 0.16 },
      ];
      for (const note of bellNotes) {
        scheduleToneVoice(ctx, destination, {
          type: 'sine',
          freqStart: note.freq,
          startTime: bellStart + (note.freq > 1400 ? .039 : .0),
          endTime: t0 + 0.450,
          attackSec: 0.004,
          peakGain: g(note.gain),
        });
      }
      break;
    }

    case 'bus_tub_clatter': {
      // 10. 3 staggered ceramic clinks + muffled plastic tub thud (240ms)
      const clinks: ReadonlyArray<{ offset: number; freq: number; bufOff: number }> = [
        { offset: 0.0, freq: 1400, bufOff: 0.05 },
        { offset: 0.045, freq: 1950, bufOff: 0.37 },
        { offset: 0.095, freq: 1150, bufOff: 0.63 },
      ];
      for (const c of clinks) {
        scheduleNoiseBurst(ctx, destination, {
          startTime: t0 + c.offset,
          endTime: t0 + c.offset + 0.038,
          attackSec: 0.003,
          peakGain: g(0.24),
          filterType: 'bandpass',
          freqStart: c.freq,
          q: 8.0,
          bufferOffsetSec: c.bufOff,
        });
        scheduleToneVoice(ctx, destination, {
          type: 'sine',
          freqStart: c.freq,
          startTime: t0 + c.offset,
          endTime: t0 + c.offset + 0.048,
          attackSec: 0.003,
          peakGain: g(0.18),
        });
      }
      scheduleToneVoice(ctx, destination, {
        type: 'triangle',
        freqStart: 180,
        freqEnd: 90,
        freqRampEnd: t0 + 0.135,
        startTime: t0 + 0.015,
        endTime: t0 + 0.240,
        attackSec: 0.005,
        peakGain: g(0.30),
        filter: { type: 'lowpass', frequency: 380, q: 1.0 },
      });
      break;
    }

    case 'combo_fanfare': {
      // 11. Ascending 3-note major triad arpeggio (+2 semitones per comboStep, 280ms)
      const rootHz = 466.16 * semitoneMultiplier((comboStep - 1) * 2);
      const intervals = [0, 4, 7] as const;
      const offsets = [0.0, 0.055, 0.110] as const;
      const ends = [0.215, 0.245, 0.280] as const;

      for (let i = 0; i < intervals.length; i += 1) {
        const freq = clampFreq(rootHz * semitoneMultiplier(intervals[i]));
        const start = t0 + offsets[i];
        const end = t0 + ends[i];
        scheduleToneVoice(ctx, destination, {
          type: 'sine',
          freqStart: freq * 2,
          startTime: start,
          endTime: end,
          attackSec: 0.004,
          peakGain: g(0.09),
          filter: { type: 'lowpass', frequency: 3200, q: 0.9 },
        });
        scheduleToneVoice(ctx, destination, {
          type: 'triangle',
          freqStart: freq,
          startTime: start,
          endTime: end,
          attackSec: 0.004,
          peakGain: g(0.22),
        });
      }
      break;
    }

    case 'color_chain_pop': {
      // 12. 4-note shimmering rolled chord transposed +2 semitones per streak step (340ms)
      const transpose = semitoneMultiplier((comboStep - 1) * 2);
      const baseChord = [523.25, 659.25, 783.99, 1046.5] as const;
      for (let i = 0; i < baseChord.length; i += 1) {
        const freq = clampFreq(baseChord[i] * transpose);
        const start = t0 + i * 0.030;
        scheduleToneVoice(ctx, destination, {
          type: 'sine',
          freqStart: freq,
          startTime: start,
          endTime: t0 + 0.340,
          attackSec: 0.005,
          peakGain: g(0.22),
        });
        scheduleToneVoice(ctx, destination, {
          type: 'triangle',
          freqStart: freq,
          startTime: start,
          endTime: t0 + 0.320,
          attackSec: 0.005,
          peakGain: g(0.12),
        });
      }
      break;
    }

    case 'coffee_pour': {
      // 13. Resonant rising liquid pour noise + warm sip blip G5 -> C6 (260ms)
      scheduleNoiseBurst(ctx, destination, {
        startTime: t0,
        endTime: t0 + 0.195,
        attackSec: 0.015,
        peakGain: g(0.26),
        filterType: 'bandpass',
        freqStart: 600,
        freqEnd: 1400,
        freqRampEnd: t0 + 0.180,
        q: 3.5,
        bufferOffsetSec: 0.14,
      });
      scheduleToneVoice(ctx, destination, {
        type: 'triangle',
        freqStart: 783.99,
        startTime: t0 + 0.145,
        endTime: t0 + 0.200,
        attackSec: 0.004,
        peakGain: g(0.22),
      });
      scheduleToneVoice(ctx, destination, {
        type: 'triangle',
        freqStart: 1046.5,
        startTime: t0 + 0.190,
        endTime: t0 + 0.260,
        attackSec: 0.004,
        peakGain: g(0.25),
      });
      break;
    }

    case 'podium_soothe': {
      // 14. Welcoming 4-note harp glissando G5-B5-D6-G6 (300ms)
      const notes = [783.99, 987.77, 1174.66, 1567.98] as const;
      for (let i = 0; i < notes.length; i += 1) {
        const start = t0 + i * 0.045;
        scheduleToneVoice(ctx, destination, {
          type: 'sine',
          freqStart: notes[i],
          startTime: start,
          endTime: t0 + 0.300,
          attackSec: 0.006,
          peakGain: g(0.18),
        });
        scheduleToneVoice(ctx, destination, {
          type: 'triangle',
          freqStart: notes[i],
          startTime: start,
          endTime: t0 + 0.285,
          attackSec: 0.006,
          peakGain: g(0.10),
        });
      }
      break;
    }

    case 'jukebox_riff': {
      // Coin drop and a soft needle click. The music sequencer plays the record.
      for (const [offset, pitch] of [[0, 1760], [.046, 2349]] as const) {
        scheduleToneVoice(ctx, destination, {
          type: 'sine', freqStart: pitch, startTime: t0 + offset, endTime: t0 + offset + .10,
          attackSec: .002, peakGain: g(.073),
        });
      }
      scheduleNoiseBurst(ctx, destination, {
        startTime: t0 + .08, endTime: t0 + .217, attackSec: .003, peakGain: g(.121),
        filterType: 'bandpass', freqStart: 1650, freqEnd: 460, q: .8,
      });
      break;
    }

    case 'angry_steam_buzz': {
      // 16. Sawtooth warning buzz + steam-ear noise hiss (220ms)
      scheduleToneVoice(ctx, destination, {
        type: 'sawtooth',
        freqStart: 160,
        freqEnd: 130,
        freqRampEnd: t0 + 0.190,
        startTime: t0,
        endTime: t0 + 0.210,
        attackSec: 0.006,
        peakGain: g(0.28),
        filter: { type: 'lowpass', frequency: 650, q: 1.2 },
      });
      scheduleNoiseBurst(ctx, destination, {
        startTime: t0,
        endTime: t0 + 0.220,
        attackSec: 0.018,
        peakGain: g(0.22),
        filterType: 'bandpass',
        freqStart: 2800,
        q: 2.0,
        bufferOffsetSec: 0.42,
      });
      break;
    }

    case 'walkout_trombone': {
      // 17. Sad descending slide trombone Bb3 -> A3 -> Ab3 -> G3..F#3 with vibrato (650ms)
      const steps: ReadonlyArray<{
        freqStart: number;
        freqEnd?: number;
        offset: number;
        dur: number;
        vibrato?: { rateHz: number; depthHz: number };
      }> = [
        { freqStart: 233.08, offset: 0.0, dur: 0.140 },
        { freqStart: 220.0, offset: 0.150, dur: 0.140 },
        { freqStart: 207.65, offset: 0.300, dur: 0.140 },
        {
          freqStart: 196.0,
          freqEnd: 185.0,
          offset: 0.450,
          dur: 0.200,
          vibrato: { rateHz: 5.5, depthHz: 4.0 },
        },
      ];
      for (const s of steps) {
        const start = t0 + s.offset;
        const end = start + s.dur;
        scheduleToneVoice(ctx, destination, {
          type: 'sawtooth',
          freqStart: s.freqStart,
          freqEnd: s.freqEnd,
          freqRampEnd: end,
          startTime: start,
          endTime: end,
          attackSec: 0.008,
          peakGain: g(0.22),
          filter: { type: 'lowpass', frequency: 900, q: 1.8 },
          vibrato: s.vibrato,
        });
        scheduleToneVoice(ctx, destination, {
          type: 'triangle',
          freqStart: s.freqStart,
          freqEnd: s.freqEnd,
          freqRampEnd: end,
          startTime: start,
          endTime: end,
          attackSec: 0.008,
          peakGain: g(0.16),
          filter: { type: 'lowpass', frequency: 900, q: 1.8 },
        });
      }
      break;
    }

    case 'star_unlock': {
      // 18. 5-note bright major-7th celebration fanfare rising across 1★/2★/3★ (620ms)
      const starTier = Math.min(3, comboStep);
      const transpose = semitoneMultiplier((starTier - 1) * 2);
      const notes = [523.25, 659.25, 783.99, 987.77, 1046.5] as const;
      const offsets = [0.0, 0.080, 0.160, 0.240, 0.320] as const;
      const durs = [0.140, 0.140, 0.140, 0.140, 0.300] as const;

      for (let i = 0; i < notes.length; i += 1) {
        const freq = clampFreq(notes[i] * transpose);
        const start = t0 + offsets[i];
        const end = start + durs[i];
        scheduleToneVoice(ctx, destination, {
          type: 'triangle',
          freqStart: freq,
          startTime: start,
          endTime: end,
          attackSec: 0.005,
          peakGain: g(0.24),
        });
        scheduleToneVoice(ctx, destination, {
          type: 'sine',
          freqStart: clampFreq(freq * 2),
          startTime: start,
          endTime: end,
          attackSec: 0.005,
          peakGain: g(0.12),
        });
      }
      break;
    }

    default: {
      const _exhaustive: never = cue;
      void _exhaustive;
      break;
    }
  }
}

// Very short, low-level floor contact synced to the planted foot. The
// roller upgrade replaces the heel with a longer glide over the tiles.
export function floorContact(ctx: AudioContext, bus: AudioNode, right: boolean, skating: boolean) {
  const now = safeCurrentTime(ctx) + .005;
  scheduleNoiseBurst(ctx, bus, {
    startTime: now, endTime: now + (skating ? .135 : .044), attackSec: .004,
    peakGain: skating ? .019 : .035, filterType: 'bandpass',
    freqStart: skating ? 3100 : right ? 1170 : 1320, freqEnd: skating ? 1250 : 580,
    freqRampEnd: now + (skating ? .106 : .036), q: .86, bufferOffsetSec: right ? .27 : .61,
  });
  if (!skating) scheduleToneVoice(ctx, bus, {
    type: 'sine', startTime: now, endTime: now + .052, attackSec: .004,
    freqStart: right ? 245 : 217, freqEnd: 102, freqRampEnd: now + .04,
    peakGain: right ? .039 : .032,
  });
}
