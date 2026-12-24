import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JUKEBOX_SONGS, JukeboxDeck } from '../../src/audio/jukebox';
import type { AudioController, BgmPhase, GameEvent, SoundEffectId } from '../../src/types';
import {
  ALL_SOUND_EFFECT_IDS,
  BGM_DUCK_GAIN,
  BGM_NORMAL_BPM,
  BGM_RUSH_BPM,
  BGM_SWING_RATIO,
  DEFAULT_AUDIO_BGM_VOLUME,
  DEFAULT_AUDIO_SFX_VOLUME,
  SFX_COOLDOWNS_MS,
  SwingBgmSequencer,
  clampLfoRate,
  createAudioController,
  getCachedNoiseBuffer,
  synthesizeSfx,
} from '../../src/audio';

// ============================================================================
// Self-Contained Strict-TS Mock Web Audio API Harness (Vitest Node Env)
// ============================================================================

interface ParamEvent {
  kind:
    | 'setValueAtTime'
    | 'linearRampToValueAtTime'
    | 'exponentialRampToValueAtTime'
    | 'setTargetAtTime'
    | 'cancelScheduledValues';
  value?: number;
  time: number;
  timeConstant?: number;
}

class MockAudioParam {
  value: number;
  readonly events: ParamEvent[] = [];

  constructor(initialValue: number) {
    this.value = initialValue;
  }

  private assertFinite(n: number, label: string): void {
    if (!Number.isFinite(n)) {
      throw new TypeError(`MockAudioParam non-finite ${label}: ${n}`);
    }
  }

  setValueAtTime(value: number, startTime: number): this {
    this.assertFinite(value, 'value');
    this.assertFinite(startTime, 'startTime');
    this.events.push({ kind: 'setValueAtTime', value, time: startTime });
    this.value = value;
    return this;
  }

  linearRampToValueAtTime(value: number, endTime: number): this {
    this.assertFinite(value, 'value');
    this.assertFinite(endTime, 'endTime');
    this.events.push({ kind: 'linearRampToValueAtTime', value, time: endTime });
    this.value = value;
    return this;
  }

  exponentialRampToValueAtTime(value: number, endTime: number): this {
    this.assertFinite(value, 'value');
    this.assertFinite(endTime, 'endTime');
    if (value <= 0) {
      throw new RangeError(`exponentialRampToValueAtTime value must be > 0, got ${value}`);
    }
    this.events.push({ kind: 'exponentialRampToValueAtTime', value, time: endTime });
    this.value = value;
    return this;
  }

  setTargetAtTime(target: number, startTime: number, timeConstant: number): this {
    this.assertFinite(target, 'target');
    this.assertFinite(startTime, 'startTime');
    this.assertFinite(timeConstant, 'timeConstant');
    this.events.push({ kind: 'setTargetAtTime', value: target, time: startTime, timeConstant });
    this.value = target;
    return this;
  }

  cancelScheduledValues(cancelTime: number): this {
    this.assertFinite(cancelTime, 'cancelTime');
    this.events.push({ kind: 'cancelScheduledValues', time: cancelTime });
    return this;
  }

  getInitialValue(): number {
    const first = this.events.find((e) => e.value !== undefined);
    return first?.value ?? this.value;
  }
}

class MockAudioNode {
  readonly id: number;
  readonly nodeType: string;
  readonly connections = new Set<MockAudioNode | MockAudioParam>();
  connectCount = 0;
  disconnectCount = 0;

  constructor(
    protected readonly ctx: MockAudioContext,
    nodeType: string,
  ) {
    this.id = ctx.registerNode(this);
    this.nodeType = nodeType;
  }

  connect<T extends MockAudioNode | MockAudioParam>(destination: T): T {
    this.connections.add(destination);
    this.connectCount += 1;
    this.ctx.markConnected(this);
    return destination;
  }

  disconnect(destination?: MockAudioNode | MockAudioParam): void {
    if (destination) {
      this.connections.delete(destination);
    } else {
      this.connections.clear();
    }
    this.disconnectCount += 1;
    if (this.connections.size === 0) {
      this.ctx.markDisconnected(this);
    }
  }

  get isConnected(): boolean {
    return this.connections.size > 0;
  }
}

class MockGainNode extends MockAudioNode {
  readonly gain = new MockAudioParam(1);

  constructor(ctx: MockAudioContext) {
    super(ctx, 'gain');
  }
}

class MockOscillatorNode extends MockAudioNode {
  type: OscillatorType = 'sine';
  readonly frequency = new MockAudioParam(440);
  readonly detune = new MockAudioParam(0);
  onended: ((ev: Event) => void) | null = null;
  startedAt: number | null = null;
  stoppedAt: number | null = null;
  ended = false;

  constructor(ctx: MockAudioContext) {
    super(ctx, 'oscillator');
  }

  start(when = this.ctx.currentTime): void {
    if (!Number.isFinite(when)) {
      throw new TypeError(`Invalid start time: ${when}`);
    }
    if (this.startedAt !== null) {
      throw new Error('Oscillator already started');
    }
    this.startedAt = when;
  }

  stop(when = this.ctx.currentTime): void {
    if (!Number.isFinite(when)) {
      throw new TypeError(`Invalid stop time: ${when}`);
    }
    if (this.startedAt !== null && when < this.startedAt) {
      throw new RangeError(`stop(${when}) < start(${this.startedAt})`);
    }
    this.stoppedAt = when;
  }

  triggerEnded(): void {
    if (!this.ended) {
      this.ended = true;
      this.onended?.({} as Event);
    }
  }
}

class MockAudioBuffer {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  readonly duration: number;
  private readonly channels: Float32Array[];

  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    this.numberOfChannels = numberOfChannels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.duration = length / sampleRate;
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }

  getChannelData(channel: number): Float32Array {
    return this.channels[channel];
  }
}

class MockAudioBufferSourceNode extends MockAudioNode {
  buffer: MockAudioBuffer | null = null;
  loop = false;
  readonly playbackRate = new MockAudioParam(1);
  onended: ((ev: Event) => void) | null = null;
  startedAt: number | null = null;
  startedOffset: number | undefined = undefined;
  stoppedAt: number | null = null;
  ended = false;

  constructor(ctx: MockAudioContext) {
    super(ctx, 'bufferSource');
  }

  start(when = this.ctx.currentTime, offset?: number, duration?: number): void {
    if (!Number.isFinite(when)) {
      throw new TypeError(`Invalid start time: ${when}`);
    }
    if (offset !== undefined) {
      if (!Number.isFinite(offset) || offset < 0) {
        throw new RangeError(`Invalid buffer offset: ${offset}`);
      }
      if (
        this.buffer &&
        Number.isFinite(this.buffer.duration) &&
        this.buffer.duration > 0 &&
        offset >= this.buffer.duration
      ) {
        throw new RangeError(`Buffer offset ${offset} >= duration ${this.buffer.duration}`);
      }
    }
    if (this.startedAt !== null) {
      throw new Error('BufferSource already started');
    }
    this.startedAt = when;
    this.startedOffset = offset;
    if (duration !== undefined) {
      this.stoppedAt = when + duration;
    }
  }

  stop(when = this.ctx.currentTime): void {
    if (!Number.isFinite(when)) {
      throw new TypeError(`Invalid stop time: ${when}`);
    }
    if (this.startedAt !== null && when < this.startedAt) {
      throw new RangeError(`stop(${when}) < start(${this.startedAt})`);
    }
    this.stoppedAt = when;
  }

  triggerEnded(): void {
    if (!this.ended) {
      this.ended = true;
      this.onended?.({} as Event);
    }
  }
}

class MockBiquadFilterNode extends MockAudioNode {
  type: BiquadFilterType = 'lowpass';
  readonly frequency = new MockAudioParam(350);
  readonly Q = new MockAudioParam(1);
  readonly gain = new MockAudioParam(0);
  readonly detune = new MockAudioParam(0);

  constructor(ctx: MockAudioContext) {
    super(ctx, 'biquadFilter');
  }
}

class MockDynamicsCompressorNode extends MockAudioNode {
  readonly threshold = new MockAudioParam(-24);
  readonly knee = new MockAudioParam(30);
  readonly ratio = new MockAudioParam(12);
  readonly attack = new MockAudioParam(0.003);
  readonly release = new MockAudioParam(0.25);

  constructor(ctx: MockAudioContext) {
    super(ctx, 'dynamicsCompressor');
  }
}

class MockAudioContext {
  state: AudioContextState = 'suspended';
  currentTime = 0;
  sampleRate = 44100;
  readonly destination: MockAudioNode;

  private nextNodeId = 1;
  readonly allNodes: MockAudioNode[] = [];
  readonly activeConnectedNodes = new Set<MockAudioNode>();
  private persistentNodes = new Set<MockAudioNode>();

  readonly oscillators: MockOscillatorNode[] = [];
  readonly bufferSources: MockAudioBufferSourceNode[] = [];
  readonly gains: MockGainNode[] = [];
  readonly filters: MockBiquadFilterNode[] = [];
  readonly compressors: MockDynamicsCompressorNode[] = [];
  readonly buffers: MockAudioBuffer[] = [];

  resumeCalls = 0;
  suspendCalls = 0;
  closeCalls = 0;
  rejectResume = false;
  rejectSuspend = false;
  rejectClose = false;

  constructor() {
    this.destination = new MockAudioNode(this, 'destination');
  }

  registerNode(node: MockAudioNode): number {
    const id = this.nextNodeId;
    this.nextNodeId += 1;
    this.allNodes.push(node);
    return id;
  }

  markConnected(node: MockAudioNode): void {
    this.activeConnectedNodes.add(node);
  }

  markDisconnected(node: MockAudioNode): void {
    this.activeConnectedNodes.delete(node);
  }

  createGain(): MockGainNode {
    const node = new MockGainNode(this);
    this.gains.push(node);
    return node;
  }

  createOscillator(): MockOscillatorNode {
    const node = new MockOscillatorNode(this);
    this.oscillators.push(node);
    return node;
  }

  createBuffer(channels: number, length: number, sampleRate: number): MockAudioBuffer {
    if (!Number.isFinite(sampleRate) || sampleRate < 3000 || sampleRate > 192000) {
      throw new RangeError(`Invalid sampleRate: ${sampleRate}`);
    }
    if (!Number.isFinite(length) || length < 1) {
      throw new RangeError(`Invalid buffer length: ${length}`);
    }
    const buffer = new MockAudioBuffer(channels, length, sampleRate);
    this.buffers.push(buffer);
    return buffer;
  }

  createBufferSource(): MockAudioBufferSourceNode {
    const node = new MockAudioBufferSourceNode(this);
    this.bufferSources.push(node);
    return node;
  }

  createBiquadFilter(): MockBiquadFilterNode {
    const node = new MockBiquadFilterNode(this);
    this.filters.push(node);
    return node;
  }

  createDynamicsCompressor(): MockDynamicsCompressorNode {
    const node = new MockDynamicsCompressorNode(this);
    this.compressors.push(node);
    return node;
  }

  resume(): Promise<void> {
    this.resumeCalls += 1;
    if (this.rejectResume) {
      return Promise.reject(new Error('Autoplay policy blocked'));
    }
    this.state = 'running';
    return Promise.resolve();
  }

  suspend(): Promise<void> {
    this.suspendCalls += 1;
    if (this.rejectSuspend) {
      return Promise.reject(new Error('Suspend failed'));
    }
    this.state = 'suspended';
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.closeCalls += 1;
    if (this.rejectClose) {
      return Promise.reject(new Error('Close failed'));
    }
    this.state = 'closed';
    return Promise.resolve();
  }

  advanceTime(deltaSec: number): void {
    this.currentTime += deltaSec;
    for (const osc of this.oscillators) {
      if (osc.stoppedAt !== null && !osc.ended && osc.stoppedAt <= this.currentTime) {
        osc.triggerEnded();
      }
    }
    for (const src of this.bufferSources) {
      if (src.stoppedAt !== null && !src.ended && src.stoppedAt <= this.currentTime) {
        src.triggerEnded();
      }
    }
  }

  snapshotPersistentNodes(): void {
    this.persistentNodes = new Set(this.activeConnectedNodes);
  }

  getLeakedTransientNodes(): MockAudioNode[] {
    return Array.from(this.activeConnectedNodes).filter((node) => !this.persistentNodes.has(node));
  }

  hasPathToDestination(start: MockAudioNode): boolean {
    const visited = new Set<MockAudioNode>();
    const queue: MockAudioNode[] = [start];
    while (queue.length > 0) {
      const current = queue.shift()!;
      if (current === this.destination) {
        return true;
      }
      if (visited.has(current)) {
        continue;
      }
      visited.add(current);
      for (const target of current.connections) {
        if (target instanceof MockAudioNode) {
          queue.push(target);
        }
      }
    }
    return false;
  }
}

function stepAudioAndTimers(ctx: MockAudioContext, totalMs: number, stepMs = 25): void {
  let remaining = totalMs;
  while (remaining > 0) {
    const chunk = Math.min(stepMs, remaining);
    ctx.advanceTime(chunk / 1000);
    vi.advanceTimersByTime(chunk);
    remaining -= chunk;
  }
}

// ============================================================================
// Test Harness State & Cleanup
// ============================================================================

const createdContexts: MockAudioContext[] = [];
const activeControllers: AudioController[] = [];

function registerController(controller: AudioController): AudioController {
  activeControllers.push(controller);
  return controller;
}

function installGlobalMockAudioContext(globalName: 'AudioContext' | 'webkitAudioContext' = 'AudioContext'): void {
  class TrackedMockAudioContext extends MockAudioContext {
    constructor() {
      super();
      createdContexts.push(this);
    }
  }
  vi.stubGlobal(globalName, TrackedMockAudioContext);
}

beforeEach(() => {
  createdContexts.length = 0;
  activeControllers.length = 0;
});

afterEach(() => {
  for (const controller of activeControllers) {
    controller.dispose();
  }
  activeControllers.length = 0;
  createdContexts.length = 0;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ============================================================================
// Suite 1: Signal Graph, Lazy Init & Lifecycle
// ============================================================================

describe('1. Signal graph, lazy initialization & lifecycle', () => {
  it('defers AudioContext creation until unlock() and applies pre-unlock settings', () => {
    installGlobalMockAudioContext();
    const audio = registerController(createAudioController());

    // Strictly lazy before unlock
    expect(createdContexts).toHaveLength(0);
    expect(audio.isSfxMuted()).toBe(false);
    expect(audio.isBgmMuted()).toBe(false);
    expect(audio.getBgmContext()).toBe('menu');

    // Configure state prior to unlock
    audio.setSfxVolume(0.42);
    audio.setBgmVolume(0.31);
    audio.setBgmContext('playing');
    audio.playSfx('door_chime'); // safe no-op before unlock
    expect(createdContexts).toHaveLength(0);

    // Unlock initializes AudioContext & graph
    audio.unlock();
    expect(createdContexts).toHaveLength(1);
    const ctx = createdContexts[0];
    expect(ctx.resumeCalls).toBe(1);
    expect(ctx.compressors).toHaveLength(1);
    expect(ctx.gains).toHaveLength(3); // sfxBus, bgmBus, bgmDuckGain

    const [sfxBus, bgmBus, bgmDuckGain] = ctx.gains;
    const compressor = ctx.compressors[0];

    // Signal graph topology: sfxBus -> compressor -> destination; bgmDuckGain -> bgmBus -> compressor -> destination
    expect(sfxBus.connections.has(compressor)).toBe(true);
    expect(bgmDuckGain.connections.has(bgmBus)).toBe(true);
    expect(bgmBus.connections.has(compressor)).toBe(true);
    expect(compressor.connections.has(ctx.destination)).toBe(true);

    // Pre-unlock volumes applied immediately
    expect(sfxBus.gain.value).toBeCloseTo(0.42, 4);
    expect(bgmBus.gain.value).toBeCloseTo(0.31, 4);
    expect(bgmDuckGain.gain.value).toBeCloseTo(1.0, 4);
  });

  it('applies default UserSettings volumes (0.85 SFX / 0.55 BGM) when unlocked fresh', () => {
    installGlobalMockAudioContext();
    const audio = registerController(createAudioController());
    audio.unlock();

    const ctx = createdContexts[0];
    const [sfxBus, bgmBus] = ctx.gains;
    expect(sfxBus.gain.value).toBeCloseTo(DEFAULT_AUDIO_SFX_VOLUME, 4);
    expect(bgmBus.gain.value).toBeCloseTo(DEFAULT_AUDIO_BGM_VOLUME, 4);
  });

  it('falls back cleanly to webkitAudioContext when AudioContext is undefined', () => {
    installGlobalMockAudioContext('webkitAudioContext');
    const audio = registerController(createAudioController());
    audio.unlock();

    expect(createdContexts).toHaveLength(1);
    const ctx = createdContexts[0];
    expect(ctx.resumeCalls).toBe(1);
    audio.playSfx('seat_pop');
    expect(ctx.oscillators.length).toBeGreaterThan(0);
  });

  it('handles missing createDynamicsCompressor by connecting buses directly to destination', () => {
    const ctx = new MockAudioContext();
    (ctx as unknown as { createDynamicsCompressor?: unknown }).createDynamicsCompressor = undefined;
    const audio = registerController(
      createAudioController({ createContext: () => ctx as unknown as AudioContext }),
    );
    audio.unlock();

    const [sfxBus, bgmBus, bgmDuckGain] = ctx.gains;
    expect(sfxBus.connections.has(ctx.destination)).toBe(true);
    expect(bgmBus.connections.has(ctx.destination)).toBe(true);
    expect(bgmDuckGain.connections.has(bgmBus)).toBe(true);
  });

  it('supports idempotent suspend/resume and complete cleanup on dispose()', () => {
    installGlobalMockAudioContext();
    const audio = registerController(createAudioController());
    audio.unlock();
    const ctx = createdContexts[0];

    audio.suspend();
    audio.suspend();
    expect(ctx.state).toBe('suspended');
    expect(ctx.suspendCalls).toBeGreaterThanOrEqual(1);

    audio.resume();
    audio.resume();
    expect(ctx.state).toBe('running');

    audio.dispose();
    expect(ctx.closeCalls).toBe(1);
    expect(ctx.activeConnectedNodes.size).toBe(0);

    // Post-dispose calls are safe no-ops
    const oscBefore = ctx.oscillators.length;
    audio.unlock();
    audio.playSfx('door_chime');
    audio.suspend();
    audio.resume();
    audio.dispose();
    expect(ctx.oscillators.length).toBe(oscBefore);
    expect(ctx.closeCalls).toBe(1);
  });
});

// ============================================================================
// Suite 2: All 18 SFX Cues, Valid Schedules, Cached Noise Buffer & Zero Leaks
// ============================================================================

describe('2. All 18 SFX cues, valid envelopes, cached noise buffer & zero leaks', () => {
  it('decodes Bram’s bundled bell once and rings it only for unmuted, distinct order alerts', async () => {
    const ctx = new MockAudioContext();
    const clip = ctx.createBuffer(1, 100906, 48000);
    const decode = vi.fn(async (_data: ArrayBuffer) => clip);
    Object.assign(ctx, { decodeAudioData: decode });
    const audio = registerController(createAudioController({ createContext: () => ctx as unknown as AudioContext }));
    audio.setBgmMuted(true);
    audio.unlock();
    audio.unlock();
    await Promise.resolve();
    expect(decode).toHaveBeenCalledTimes(1);
    expect(decode.mock.calls[0][0].byteLength).toBeGreaterThan(1000);
    ctx.snapshotPersistentNodes();

    const ready: GameEvent = {
      type: 'DISH_READY', slotIndex: 0, dishId: 'gs_burger', tableId: 'table_1',
      tableNumber: 1, pos: { x: 430, y: 174 },
    };
    audio.setSfxMuted(true);
    audio.handleGameEvents([ready]);
    expect(ctx.bufferSources).toHaveLength(0);
    audio.setSfxMuted(false);
    audio.handleGameEvents([ready, ready]);
    expect(ctx.bufferSources).toHaveLength(1);
    expect(ctx.bufferSources[0].buffer).toBe(clip);
    expect(ctx.hasPathToDestination(ctx.bufferSources[0])).toBe(true);
    expect(ctx.oscillators).toHaveLength(0);
    // A plate landing just after the second strike shares this alert.
    ctx.advanceTime(.36);
    audio.handleGameEvents([{ ...ready, slotIndex: 1 }]);
    expect(ctx.bufferSources).toHaveLength(1);
    ctx.advanceTime(.32);
    audio.handleGameEvents([ready]);
    expect(ctx.bufferSources[1].buffer).toBe(clip);
    ctx.advanceTime(clip.duration + .1);
    expect(ctx.getLeakedTransientNodes()).toEqual([]);
  });

  it('synthesizes every one of the 18 SoundEffectId cues cleanly with zero leaked AudioNodes', () => {
    expect(ALL_SOUND_EFFECT_IDS).toHaveLength(18);
    installGlobalMockAudioContext();
    const audio = registerController(createAudioController());
    audio.setBgmMuted(true); // isolate SFX node accounting
    audio.unlock();

    const ctx = createdContexts[0];
    ctx.snapshotPersistentNodes();

    // First cue at t=0 must NOT be swallowed by cooldown
    const firstCue: SoundEffectId = ALL_SOUND_EFFECT_IDS[0];
    audio.playSfx(firstCue);
    expect(ctx.oscillators.length + ctx.bufferSources.length).toBeGreaterThan(0);
    ctx.advanceTime(1.0);
    expect(ctx.getLeakedTransientNodes()).toEqual([]);

    // Exercise all 18 cues thoroughly
    for (const cue of ALL_SOUND_EFFECT_IDS) {
      ctx.advanceTime(1.0); // clear all cooldowns
      const oscBefore = ctx.oscillators.length;
      const bufBefore = ctx.bufferSources.length;

      audio.playSfx(cue, { comboStep: 3 });

      const newOscs = ctx.oscillators.slice(oscBefore);
      const newBufs = ctx.bufferSources.slice(bufBefore);
      const totalSources = newOscs.length + newBufs.length;

      expect(totalSources, `Cue '${cue}' must create >= 1 audio source`).toBeGreaterThan(0);

      for (const osc of newOscs) {
        expect(osc.startedAt, `Cue '${cue}' osc startedAt`).not.toBeNull();
        expect(osc.stoppedAt, `Cue '${cue}' osc stoppedAt`).not.toBeNull();
        expect(osc.stoppedAt!, `Cue '${cue}' osc stoppedAt > startedAt`).toBeGreaterThan(
          osc.startedAt!,
        );
        // LFO connects to an AudioParam; primary tone oscillators reach destination
        const reachesParam = Array.from(osc.connections).some(
          (c) =>
            c instanceof MockAudioNode &&
            Array.from(c.connections).some((t) => t instanceof MockAudioParam),
        );
        if (!reachesParam) {
          expect(
            ctx.hasPathToDestination(osc),
            `Cue '${cue}' osc must connect to destination`,
          ).toBe(true);
        }
      }

      for (const src of newBufs) {
        expect(src.buffer, `Cue '${cue}' bufferSource must have buffer`).not.toBeNull();
        expect(src.startedAt, `Cue '${cue}' src startedAt`).not.toBeNull();
        expect(src.stoppedAt, `Cue '${cue}' src stoppedAt`).not.toBeNull();
        expect(src.stoppedAt!, `Cue '${cue}' src stoppedAt > startedAt`).toBeGreaterThan(
          src.startedAt!,
        );
        expect(
          ctx.hasPathToDestination(src),
          `Cue '${cue}' bufferSource must connect to destination`,
        ).toBe(true);
      }

      // The dinner bell has a second strike and a longer decay.
      if (cue === 'cook_ready_bell') {
        expect(newBufs).toHaveLength(2);
        expect(newBufs[1].startedAt! - newBufs[0].startedAt!).toBeCloseTo(.202);
        expect(Math.max(...newOscs.map(o => o.stoppedAt! - o.startedAt!))).toBeGreaterThan(1.5);
      }
      ctx.advanceTime(cue === 'cook_ready_bell' ? 2.4 : 1.0);
      expect(
        ctx.getLeakedTransientNodes(),
        `Cue '${cue}' must disconnect 100% of temporary nodes on onended`,
      ).toEqual([]);
    }
  });

  it('caches a single procedural white-noise AudioBuffer per AudioContext across noise cues', () => {
    installGlobalMockAudioContext();
    const audio = registerController(createAudioController());
    audio.setBgmMuted(true);
    audio.unlock();

    const ctx = createdContexts[0];
    const noiseCues: SoundEffectId[] = [
      'order_scribble',
      'order_wheel_ding',
      'kitchen_sizzle',
      'dish_serve_clink',
      'cash_register',
      'bus_tub_clatter',
      'coffee_pour',
      'angry_steam_buzz',
    ];

    for (const cue of noiseCues) {
      ctx.advanceTime(1.0);
      audio.playSfx(cue);
    }

    expect(ctx.buffers).toHaveLength(1);
    const channel = ctx.buffers[0].getChannelData(0);
    // Confirm deterministic white noise actually populated samples in [-1, 1]
    let minVal = Infinity;
    let maxVal = -Infinity;
    for (let i = 0; i < Math.min(2000, channel.length); i += 1) {
      if (channel[i] < minVal) minVal = channel[i];
      if (channel[i] > maxVal) maxVal = channel[i];
    }
    expect(minVal).toBeGreaterThanOrEqual(-1);
    expect(maxVal).toBeLessThanOrEqual(1);
    expect(maxVal - minVal).toBeGreaterThan(1.5);
  });
});

// ============================================================================
// Suite 3: Monotonic Combo Pitch Scaling & Option Sanitization
// ============================================================================

describe('3. Monotonic pitch transposition & option sanitization', () => {
  it('transposes combo_fanfare root pitch strictly upward across comboStep 1..5', () => {
    installGlobalMockAudioContext();
    const audio = registerController(createAudioController());
    audio.setBgmMuted(true);
    audio.unlock();
    const ctx = createdContexts[0];

    const rootFreqs: number[] = [];
    for (let step = 1; step <= 5; step += 1) {
      ctx.advanceTime(0.5);
      const before = ctx.oscillators.length;
      audio.playSfx('combo_fanfare', { comboStep: step });
      const created = ctx.oscillators.slice(before);
      expect(created.length).toBeGreaterThanOrEqual(3);
      const minFreq = Math.min(...created.map((o) => o.frequency.getInitialValue()));
      rootFreqs.push(minFreq);
    }

    for (let i = 1; i < rootFreqs.length; i += 1) {
      expect(rootFreqs[i]).toBeGreaterThan(rootFreqs[i - 1]);
      // +2 semitones per step => ratio = 2^(2/12) ≈ 1.12246
      expect(rootFreqs[i] / rootFreqs[i - 1]).toBeCloseTo(Math.pow(2, 2 / 12), 3);
    }
  });

  it('transposes color_chain_pop and star_unlock strictly upward with step', () => {
    installGlobalMockAudioContext();
    const audio = registerController(createAudioController());
    audio.setBgmMuted(true);
    audio.unlock();
    const ctx = createdContexts[0];

    const colorRoots: number[] = [];
    for (let step = 1; step <= 5; step += 1) {
      ctx.advanceTime(0.5);
      const before = ctx.oscillators.length;
      audio.playSfx('color_chain_pop', { comboStep: step });
      const created = ctx.oscillators.slice(before);
      colorRoots.push(Math.min(...created.map((o) => o.frequency.getInitialValue())));
    }
    for (let i = 1; i < colorRoots.length; i += 1) {
      expect(colorRoots[i]).toBeGreaterThan(colorRoots[i - 1]);
    }

    const starRoots: number[] = [];
    for (let star = 1; star <= 3; star += 1) {
      ctx.advanceTime(0.5);
      const before = ctx.oscillators.length;
      audio.playSfx('star_unlock', { comboStep: star });
      const created = ctx.oscillators.slice(before);
      starRoots.push(Math.min(...created.map((o) => o.frequency.getInitialValue())));
    }
    expect(starRoots[1]).toBeGreaterThan(starRoots[0]);
    expect(starRoots[2]).toBeGreaterThan(starRoots[1]);
  });

  it('safely clamps extreme/invalid comboStep and volumeScale without errors', () => {
    installGlobalMockAudioContext();
    const audio = registerController(createAudioController());
    audio.setBgmMuted(true);
    audio.unlock();
    const ctx = createdContexts[0];

    // Zero / negative volumeScale short-circuits without allocating nodes
    const beforeZero = ctx.oscillators.length + ctx.bufferSources.length;
    audio.playSfx('seat_pop', { volumeScale: 0 });
    audio.playSfx('seat_pop', { volumeScale: -0.5 });
    expect(ctx.oscillators.length + ctx.bufferSources.length).toBe(beforeZero);

    // Invalid comboStep & extreme volumeScale still synthesize safely within finite bounds
    const weirdSteps = [-10, 0, Number.NaN, Number.POSITIVE_INFINITY, 999];
    for (const step of weirdSteps) {
      ctx.advanceTime(0.5);
      const before = ctx.oscillators.length;
      audio.playSfx('combo_fanfare', { comboStep: step, volumeScale: 5 });
      const created = ctx.oscillators.slice(before);
      expect(created.length).toBeGreaterThan(0);
      for (const osc of created) {
        const f = osc.frequency.getInitialValue();
        expect(Number.isFinite(f)).toBe(true);
        expect(f).toBeGreaterThanOrEqual(20);
        expect(f).toBeLessThanOrEqual(20000);
      }
    }
  });
});

// ============================================================================
// Suite 4: Per-Cue Cooldown Throttling
// ============================================================================

describe('4. Per-cue cooldown throttling (AudioContext time & fake timers)', () => {
  it('blocks rapid bursts within per-cue cooldown while allowing distinct cues simultaneously', () => {
    installGlobalMockAudioContext();
    const audio = registerController(createAudioController());
    audio.setBgmMuted(true);
    audio.unlock();
    const ctx = createdContexts[0];

    const cuesToVerify: SoundEffectId[] = [
      'seat_pop',
      'order_wheel_ding',
      'cook_ready_bell',
      'kitchen_sizzle',
      'door_chime',
      'walkout_trombone',
      'jukebox_riff',
    ];

    for (const cue of cuesToVerify) {
      ctx.advanceTime(1.0);
      const cooldownMs = SFX_COOLDOWNS_MS[cue];

      // 1. Trigger succeeds
      const count0 = ctx.oscillators.length + ctx.bufferSources.length;
      audio.playSfx(cue);
      const count1 = ctx.oscillators.length + ctx.bufferSources.length;
      expect(count1, `Initial play of ${cue}`).toBeGreaterThan(count0);

      // 2. Re-trigger inside cooldown is throttled
      ctx.advanceTime((cooldownMs - 10) / 1000);
      audio.playSfx(cue);
      const count2 = ctx.oscillators.length + ctx.bufferSources.length;
      expect(count2, `Throttled play of ${cue} inside ${cooldownMs}ms`).toBe(count1);

      // 3. A different cue still plays immediately (per-cue, NOT global)
      const otherCue: SoundEffectId = cue === 'eat_happy_chime' ? 'podium_soothe' : 'eat_happy_chime';
      audio.playSfx(otherCue);
      const count3 = ctx.oscillators.length + ctx.bufferSources.length;
      expect(count3, `Distinct cue ${otherCue} must not be blocked by ${cue}`).toBeGreaterThan(
        count2,
      );

      // 4. Advancing past cooldown allows the original cue to play again
      ctx.advanceTime(0.02);
      audio.playSfx(cue);
      const count4 = ctx.oscillators.length + ctx.bufferSources.length;
      expect(count4, `Replay of ${cue} after ${cooldownMs}ms cooldown`).toBeGreaterThan(count3);
    }
  });

  it('also respects cooldown progression driven purely by vi.useFakeTimers() at system time 0', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    installGlobalMockAudioContext();

    const audio = registerController(createAudioController());
    audio.setBgmMuted(true);
    audio.unlock();
    const ctx = createdContexts[0];

    // First play at t=0 must play
    audio.playSfx('seat_pop');
    const afterFirst = ctx.oscillators.length;
    expect(afterFirst).toBeGreaterThan(0);

    // 30ms < 50ms cooldown -> blocked
    vi.advanceTimersByTime(30);
    audio.playSfx('seat_pop');
    expect(ctx.oscillators.length).toBe(afterFirst);

    // +25ms => 55ms >= 50ms -> plays
    vi.advanceTimersByTime(25);
    audio.playSfx('seat_pop');
    expect(ctx.oscillators.length).toBeGreaterThan(afterFirst);
  });
});

// ============================================================================
// Suite 5: Independent SFX/BGM Mute, Volume Clamping & -6dB Ducking
// ============================================================================

describe('5. Independent SFX/BGM mute, volume clamping & -6 dB fanfare ducking', () => {
  it('mutes SFX and BGM independently and restores stored volumes on unmute', () => {
    vi.useFakeTimers();
    installGlobalMockAudioContext();

    const audio = registerController(createAudioController());
    audio.setBgmContext('playing');
    audio.unlock();
    const ctx = createdContexts[0];
    const [sfxBus, bgmBus] = ctx.gains;

    // Set custom volumes
    audio.setSfxVolume(0.4);
    audio.setBgmVolume(0.25);
    expect(sfxBus.gain.value).toBeCloseTo(0.4, 4);
    expect(bgmBus.gain.value).toBeCloseTo(0.25, 4);

    // Mute SFX only: SFX short-circuits with 0 transient nodes, BGM still schedules
    audio.setSfxMuted(true);
    expect(audio.isSfxMuted()).toBe(true);
    expect(audio.isBgmMuted()).toBe(false);
    expect(sfxBus.gain.value).toBe(0);
    expect(bgmBus.gain.value).toBeCloseTo(0.25, 4);

    const beforeMutedSfx = ctx.oscillators.length + ctx.bufferSources.length;
    audio.playSfx('cash_register');
    expect(ctx.oscillators.length + ctx.bufferSources.length).toBe(beforeMutedSfx);

    stepAudioAndTimers(ctx, 250);
    expect(ctx.oscillators.length).toBeGreaterThan(beforeMutedSfx);

    // Updating SFX volume while muted stores new volume without unmuting bus
    audio.setSfxVolume(0.6);
    expect(sfxBus.gain.value).toBe(0);
    audio.setSfxMuted(false);
    expect(sfxBus.gain.value).toBeCloseTo(0.6, 4);

    // Mute BGM only: stops BGM scheduler & zeroes bgmBus while SFX works normally
    audio.setBgmMuted(true);
    expect(audio.isBgmMuted()).toBe(true);
    expect(bgmBus.gain.value).toBe(0);

    const countBeforeBgmWait = ctx.oscillators.length + ctx.bufferSources.length;
    stepAudioAndTimers(ctx, 600);
    expect(ctx.oscillators.length + ctx.bufferSources.length).toBe(countBeforeBgmWait);

    audio.playSfx('door_chime');
    expect(ctx.oscillators.length).toBeGreaterThan(countBeforeBgmWait);

    // Unmuting BGM restores 0.25 (NOT hardcoded 1.0)
    audio.setBgmMuted(false);
    expect(bgmBus.gain.value).toBeCloseTo(0.25, 4);

    // Clamping & NaN/Infinity resilience
    audio.setSfxVolume(-5);
    expect(sfxBus.gain.value).toBe(0);
    audio.setSfxVolume(2.5);
    expect(sfxBus.gain.value).toBe(1);
    audio.setSfxVolume(Number.NaN);
    audio.setSfxVolume(Number.POSITIVE_INFINITY);
    expect(sfxBus.gain.value).toBe(1);

    audio.setBgmVolume(-0.2);
    expect(bgmBus.gain.value).toBe(0);
    audio.setBgmVolume(9.9);
    expect(bgmBus.gain.value).toBe(1);
    audio.setBgmVolume(Number.NaN);
    expect(bgmBus.gain.value).toBe(1);
  });

  it('ducks bgmDuckGain by -6 dB on star_unlock, walkout_trombone, and combo_fanfare >= 4 without touching bgmBus', () => {
    installGlobalMockAudioContext();
    const audio = registerController(createAudioController());
    audio.setBgmVolume(0.35);
    audio.setBgmContext('playing');
    audio.unlock();
    const ctx = createdContexts[0];
    const [, bgmBus, bgmDuckGain] = ctx.gains;

    // Low combo_fanfare (step 2) should NOT duck BGM
    const eventsBeforeLow = bgmDuckGain.gain.events.length;
    audio.playSfx('combo_fanfare', { comboStep: 2 });
    expect(bgmDuckGain.gain.events.length).toBe(eventsBeforeLow);

    // High combo_fanfare (step 4) SHOULD duck to ~0.5012 (-6dB) and ramp back to 1.0
    ctx.advanceTime(0.5);
    audio.playSfx('combo_fanfare', { comboStep: 4 });
    const duckRamps = bgmDuckGain.gain.events.filter(
      (e) => e.kind === 'linearRampToValueAtTime' && e.value !== undefined,
    );
    expect(duckRamps.some((e) => Math.abs(e.value! - BGM_DUCK_GAIN) < 0.01)).toBe(true);
    expect(duckRamps.some((e) => Math.abs(e.value! - 1.0) < 0.001)).toBe(true);
    expect(bgmBus.gain.value).toBeCloseTo(0.35, 4);

    // star_unlock ducks cleanly
    ctx.advanceTime(1.0);
    const lenBeforeStar = bgmDuckGain.gain.events.length;
    audio.playSfx('star_unlock', { comboStep: 2 });
    const starEvents = bgmDuckGain.gain.events.slice(lenBeforeStar);
    expect(starEvents.some((e) => e.value !== undefined && Math.abs(e.value - BGM_DUCK_GAIN) < 0.01)).toBe(true);
    expect(starEvents[starEvents.length - 1]?.value).toBeCloseTo(1.0, 4);

    // walkout_trombone ducks even while BGM is muted WITHOUT unmuting bgmBus!
    audio.setBgmMuted(true);
    expect(bgmBus.gain.value).toBe(0);
    ctx.advanceTime(1.0);
    const lenBeforeWalkout = bgmDuckGain.gain.events.length;
    audio.playSfx('walkout_trombone');
    const walkoutEvents = bgmDuckGain.gain.events.slice(lenBeforeWalkout);
    expect(walkoutEvents.some((e) => e.value !== undefined && Math.abs(e.value - BGM_DUCK_GAIN) < 0.01)).toBe(true);
    expect(audio.isBgmMuted()).toBe(true);
    expect(bgmBus.gain.value).toBe(0);
  });
});

// ============================================================================
// Suite 6: Exhaustive handleGameEvents Coverage (All 34 Variants -> All 18 SFX)
// ============================================================================

describe('6. Exhaustive handleGameEvents coverage (34 GameEvent variants -> 18 SFX)', () => {
  it('routes all 34 GameEvent variants and reaches every one of the 18 SoundEffectId cues', () => {
    installGlobalMockAudioContext();
    const audio = registerController(createAudioController());
    audio.setBgmMuted(true);
    audio.unlock();
    const ctx = createdContexts[0];
    ctx.snapshotPersistentNodes();

    const playSpy = vi.spyOn(audio, 'playSfx');
    const pos = { x: 640, y: 360 };

    const allEvents: GameEvent[] = [
      { type: 'PARTY_ARRIVED', partyId: 'p1', archetype: 'poppy', pos },
      {
        type: 'PARTY_SEATED',
        partyId: 'p1',
        tableId: 't1',
        pos,
        matchedSeats: 0,
        colorStreak: 0,
        colorBonus: 0,
        color: 'red',
      },
      {
        type: 'PARTY_SEATED',
        partyId: 'p2',
        tableId: 't1',
        pos,
        matchedSeats: 2,
        colorStreak: 3,
        colorBonus: 600,
        color: 'red',
      },
      {
        type: 'ORDER_TAKEN',
        partyId: 'p1',
        tableId: 't1',
        dishId: 'gs_burger',
        pos,
        points: 40,
        chainStreak: 2,
      },
      { type: 'TICKETS_DROPPED', count: 2, pos },
      { type: 'COOK_STARTED', slotIndex: 0, dishId: 'gs_burger', tableId: 't1', pos },
      {
        type: 'DISH_READY',
        slotIndex: 0,
        dishId: 'gs_burger',
        tableId: 't1',
        tableNumber: 1,
        pos,
      },
      { type: 'SLINGSHOT_LAUNCH', dishId: 'gs_burger', tableId: 't1', fromPos: pos, toPos: pos },
      {
        type: 'DISH_SERVED',
        partyId: 'p1',
        tableId: 't1',
        dishId: 'gs_burger',
        pos,
        points: 100,
        chainStreak: 2,
      },
      {
        type: 'SNACK_OR_COFFEE_ORDER_SERVED',
        partyId: 'p3',
        tableId: 't2',
        kind: 'coffee',
        pos,
        points: 100,
        chainStreak: 1,
      },
      {
        type: 'SNACK_OR_COFFEE_ORDER_SERVED',
        partyId: 'p4',
        tableId: 't3',
        kind: 'snack',
        pos,
        points: 200,
        chainStreak: 3,
      },
      {
        type: 'PARTY_FINISHED_EATING',
        partyId: 'p1',
        tableId: 't1',
        pos,
        nextState: 'READY_FOR_CHECK',
      },
      {
        type: 'PARTY_FINISHED_EATING',
        partyId: 'p5',
        tableId: 't4',
        pos,
        nextState: 'JINX_ESCAPING',
      },
      {
        type: 'CHECK_COLLECTED',
        partyId: 'p1',
        tableId: 't1',
        pos,
        points: 150,
        tipCoins: 10,
        chainStreak: 4,
      },
      { type: 'DISHES_CLEARED', tableId: 't1', pos, points: 60, chainStreak: 2 },
      { type: 'DISHES_BINNED', count: 2, pos },
      { type: 'SOOTHE_COFFEE', partyId: 'p1', tableId: 't1', pos, heartsRestored: 1 },
      { type: 'SOOTHE_MENU', partyId: 'p6', pos, curedMopsy: true, heartsRestored: 2 },
      { type: 'JUKEBOX_PLAYED', pos, calmedPartyIds: ['p1'], annoyedPartyIds: ['p7'] },
      { type: 'PARTY_CRITICAL', partyId: 'p2', pos, flamingEyes: true },
      {
        type: 'PARTY_WALKOUT',
        partyId: 'p2',
        archetype: 'tilly',
        reason: 'angry',
        pos,
        penalty: 300,
        walkoutCount: 1,
      },
      { type: 'JINX_CAUGHT', partyId: 'p5', pos, points: 100, tipCoins: 8 },
      { type: 'SPILL_SPAWNED', spillId: 'sp1', pos },
      { type: 'SPILL_CLEANED', spillId: 'sp1', pos, byHelper: false, points: 50 },
      { type: 'ROCKET_WARNING', rocketId: 'rk1', tableId: 't1', pos },
      { type: 'ROCKET_SHIELDED', rocketId: 'rk1', tableId: 't1', pos, byHelper: true, points: 50 },
      { type: 'ROCKET_HIT', rocketId: 'rk2', tableId: 't2', pos },
      { type: 'PAPARAZZI_SPAWNED', paparazziId: 'pap1', tableId: 't1', partyId: 'vip1', pos },
      { type: 'PAPARAZZI_SHOOED', paparazziId: 'pap1', pos, points: 50 },
      { type: 'BOSS_ATTACK_SPAWNED', attackId: 'ba1', kind: 'broken_heart', pos },
      { type: 'BOSS_ATTACK_CANCELLED', attackId: 'ba1', kind: 'broken_heart', pos, points: 50 },
      { type: 'BOSS_ATTACK_HIT', attackId: 'ba2', kind: 'station_bomb', targetId: 'coffee', pos },
      { type: 'TABLE_WRECKED', tableId: 't1', partyId: 'vip3', pos, durationSec: 8 },
      { type: 'STAR_THRESHOLD_REACHED', star: 2, score: 3500 },
      { type: 'ACTION_REJECTED', reason: 'hands_full', pos, message: 'Hands full!' },
      { type: 'LAST_CALL_STARTED' },
      { type: 'SHIFT_ENDED', won: true, starsEarned: 3, failReason: null },
      { type: 'SHIFT_ENDED', won: false, starsEarned: 0, failReason: 'too_many_walkouts' },
    ];

    const distinctTypes = new Set(allEvents.map((e) => e.type));
    expect(distinctTypes.size).toBe(34);

    // Feed each event after advancing past cooldowns so every SFX synthesizes cleanly
    for (const evt of allEvents) {
      ctx.advanceTime(0.6);
      audio.handleGameEvents([evt]);
    }

    // Verify all 18 SoundEffectId cues were invoked
    const triggeredCues = new Set(playSpy.mock.calls.map((call) => call[0]));
    expect(triggeredCues.size).toBe(18);
    expect(triggeredCues).toEqual(new Set(ALL_SOUND_EFFECT_IDS));

    // Verify key semantic mappings (including PARTY_FINISHED_EATING -> eat_happy_chime & combo steps)
    expect(playSpy).toHaveBeenCalledWith('eat_happy_chime');
    expect(playSpy).toHaveBeenCalledWith('color_chain_pop', { comboStep: 3 });
    expect(playSpy).toHaveBeenCalledWith('combo_fanfare', { comboStep: 4 });
    expect(playSpy).toHaveBeenCalledWith('star_unlock', { comboStep: 2 });
    expect(playSpy).toHaveBeenCalledWith('star_unlock', { comboStep: 3 });

    // Confirm zero AudioNode leaks across all 38 dispatched events
    ctx.advanceTime(1.5);
    expect(ctx.getLeakedTransientNodes()).toEqual([]);
  });
});

// ============================================================================
// Suite 7: 1950s Swing BGM Lookahead Sequencer, 118->132 BPM & Zero Burst
// ============================================================================

describe('Jukebox records', () => {
  it('shuffles distinct four-bar tunes without repeating across the shuffle boundary', () => {
    const count = JUKEBOX_SONGS.length;
    expect(count).toBeGreaterThanOrEqual(24);
    expect(new Set(JUKEBOX_SONGS.map(song => song.melody)).size).toBe(count);
    for (const song of JUKEBOX_SONGS) {
      expect(song.melody, song.title).toMatch(/^[A-Ga-g.-]{32}$/);
      expect(song.changes).toHaveLength(8);
      expect(16 * 60 / song.bpm).toBeGreaterThan(7);
      expect(16 * 60 / song.bpm).toBeLessThan(10);
    }
    const deck = new JukeboxDeck();
    const draws = Array.from({ length: count * 3 }, () => deck.next());
    for (let i = 0; i < draws.length; i += count) {
      expect(new Set(draws.slice(i, i + count))).toEqual(new Set(JUKEBOX_SONGS));
      if (i) expect(draws[i]).not.toBe(draws[i - 1]);
    }
  });

  it('plays on the music channel, pauses, then hands the beat back to the venue', () => {
    vi.useFakeTimers();
    installGlobalMockAudioContext();
    const audio = registerController(createAudioController());
    audio.setSfxMuted(true);
    audio.setBgmContext('playing');
    audio.unlock();
    const ctx = createdContexts[0];
    ctx.snapshotPersistentNodes();
    const draw = vi.spyOn(JukeboxDeck.prototype, 'next').mockReturnValue(JUKEBOX_SONGS[0]);
    try {
      const play = () => audio.handleGameEvents([{
        type: 'JUKEBOX_PLAYED', pos: { x: 10, y: 10 }, calmedPartyIds: ['p1'], annoyedPartyIds: [],
      }]);
      const kicks = () => ctx.oscillators.filter(o => o.frequency.getInitialValue() === 141);
      play();
      stepAudioAndTimers(ctx, 3100);
      expect(kicks()).toHaveLength(4);
      audio.setBgmContext('paused');
      stepAudioAndTimers(ctx, 2000);
      expect(ctx.getLeakedTransientNodes()).toEqual([]);
      audio.setBgmContext('rush');
      stepAudioAndTimers(ctx, 5500);
      expect(kicks()).toHaveLength(8);
      const count = ctx.oscillators.length;
      stepAudioAndTimers(ctx, 1500);
      expect(ctx.oscillators.length).toBeGreaterThan(count);
      expect(kicks()).toHaveLength(8);
      play();
      stepAudioAndTimers(ctx, 250);
      expect(kicks()).toHaveLength(9);
      audio.setBgmMuted(true);
      play();
      expect(draw).toHaveBeenCalledTimes(2);
      audio.setBgmMuted(false);
      stepAudioAndTimers(ctx, 1600);
      expect(kicks()).toHaveLength(9);
    } finally {
      draw.mockRestore();
    }
  });
});

describe('7. 1950s Swing BGM lookahead scheduler, 118->132 BPM rush & zero suspend/resume burst', () => {
  it('schedules walking bass, swung percussion & comping chords with zero leaks and transitions 118 -> 132 BPM', () => {
    vi.useFakeTimers();
    installGlobalMockAudioContext();

    const audio = registerController(createAudioController());
    audio.setBgmContext('playing');
    audio.unlock();
    const ctx = createdContexts[0];
    ctx.snapshotPersistentNodes();

    // Run 3.5 seconds at normal tempo (118 BPM)
    stepAudioAndTimers(ctx, 3500);
    expect(ctx.oscillators.length).toBeGreaterThan(10);
    expect(ctx.bufferSources.length).toBeGreaterThan(10);

    // Extract walking bass note onsets (triangle oscillators with freq <= 130 Hz)
    const normalBassStarts = ctx.oscillators
      .filter((o) => o.type === 'triangle' && o.frequency.getInitialValue() <= 130)
      .map((o) => o.startedAt!)
      .sort((a, b) => a - b);
    expect(normalBassStarts.length).toBeGreaterThanOrEqual(5);

    const normalIntervals: number[] = [];
    for (let i = 1; i < normalBassStarts.length; i += 1) {
      normalIntervals.push(normalBassStarts[i] - normalBassStarts[i - 1]);
    }
    const avgNormalBeat = normalIntervals.reduce((a, b) => a + b, 0) / normalIntervals.length;
    expect(avgNormalBeat).toBeCloseTo(60 / BGM_NORMAL_BPM, 2);

    // Switch to 'rush' (132 BPM) and collect fresh bass note intervals
    const oscStartIdx = ctx.oscillators.length;
    audio.setBgmContext('rush');
    expect(audio.getBgmContext()).toBe('rush');
    stepAudioAndTimers(ctx, 3500);

    const rushBassStarts = ctx.oscillators
      .slice(oscStartIdx)
      .filter((o) => o.type === 'triangle' && o.frequency.getInitialValue() <= 130)
      .map((o) => o.startedAt!)
      .sort((a, b) => a - b);
    expect(rushBassStarts.length).toBeGreaterThanOrEqual(5);

    // Jinx the very first transition interval between 118->132 and check pure rush intervals
    const rushIntervals: number[] = [];
    for (let i = 2; i < rushBassStarts.length; i += 1) {
      rushIntervals.push(rushBassStarts[i] - rushBassStarts[i - 1]);
    }
    const avgRushBeat = rushIntervals.reduce((a, b) => a + b, 0) / rushIntervals.length;
    expect(avgRushBeat).toBeLessThan(avgNormalBeat);
    expect(avgRushBeat).toBeCloseTo(60 / BGM_RUSH_BPM, 2);

    // Pausing stops all new scheduling and advancing clears every transient voice
    audio.setBgmContext('paused');
    expect(audio.getBgmContext()).toBe('paused');
    const totalAfterPause = ctx.oscillators.length + ctx.bufferSources.length;
    stepAudioAndTimers(ctx, 1000);
    expect(ctx.oscillators.length + ctx.bufferSources.length).toBe(totalAfterPause);
    expect(ctx.getLeakedTransientNodes()).toEqual([]);
  });

  it('prevents catch-up burst scheduling across long suspend() / resume() tab hides', () => {
    vi.useFakeTimers();
    installGlobalMockAudioContext();

    const audio = registerController(createAudioController());
    audio.setBgmContext('playing');
    audio.unlock();
    const ctx = createdContexts[0];

    // Run briefly
    stepAudioAndTimers(ctx, 300);
    const countBeforeSuspend = ctx.oscillators.length + ctx.bufferSources.length;
    expect(countBeforeSuspend).toBeGreaterThan(0);

    // Tab hidden for 10 full seconds
    audio.suspend();
    stepAudioAndTimers(ctx, 10_000);
    expect(ctx.oscillators.length + ctx.bufferSources.length).toBe(countBeforeSuspend);

    // Resume and tick one 25ms lookahead interval
    const oscBeforeResume = ctx.oscillators.length;
    const bufBeforeResume = ctx.bufferSources.length;
    audio.resume();
    stepAudioAndTimers(ctx, 25);

    const newlyScheduledOscs = ctx.oscillators.slice(oscBeforeResume);
    const newlyScheduledBufs = ctx.bufferSources.slice(bufBeforeResume);
    const totalNew = newlyScheduledOscs.length + newlyScheduledBufs.length;

    // Must schedule strictly 1 lookahead window (<= 8 sources), NEVER a 10-second burst!
    expect(totalNew).toBeGreaterThan(0);
    expect(totalNew).toBeLessThanOrEqual(8);

    for (const src of [...newlyScheduledOscs, ...newlyScheduledBufs]) {
      expect(src.startedAt!).toBeGreaterThanOrEqual(ctx.currentTime - 0.001);
      expect(src.startedAt!).toBeLessThanOrEqual(ctx.currentTime + 0.15);
    }
  });

  it('plays softer lounge arrangement in menu phase (omitting snare) and enables snare in playing phase', () => {
    vi.useFakeTimers();
    installGlobalMockAudioContext();

    const audio = registerController(createAudioController());
    audio.setBgmContext('menu');
    audio.unlock();
    const ctx = createdContexts[0];

    stepAudioAndTimers(ctx, 2500);
    const menuSnareFilters = ctx.filters.filter(
      (f) => f.type === 'highpass' && Math.abs(f.frequency.getInitialValue() - 2400) < 10,
    );
    const menuRideFilters = ctx.filters.filter(
      (f) => f.type === 'highpass' && Math.abs(f.frequency.getInitialValue() - 7200) < 10,
    );
    expect(menuSnareFilters).toHaveLength(0);
    expect(menuRideFilters.length).toBeGreaterThan(0);

    const filtersBeforePlaying = ctx.filters.length;
    audio.setBgmContext('playing');
    stepAudioAndTimers(ctx, 2500);
    const playingSnareFilters = ctx.filters
      .slice(filtersBeforePlaying)
      .filter((f) => f.type === 'highpass' && Math.abs(f.frequency.getInitialValue() - 2400) < 10);
    expect(playingSnareFilters.length).toBeGreaterThan(0);
  });

  it('maintains the original 62% / 38% off-beat swing ratio on ride cymbal onsets', () => {
    vi.useFakeTimers();
    installGlobalMockAudioContext();

    const audio = registerController(createAudioController());
    audio.setBgmContext('menu'); // omits snare so all BGM percussion hits are ride cymbals
    audio.unlock();
    const ctx = createdContexts[0];
    ctx.snapshotPersistentNodes();

    stepAudioAndTimers(ctx, 4000);

    // Confirm every bufferSource was a 7200 Hz ride cymbal (0 snare hits in menu phase)
    const rideFilters = ctx.filters.filter(
      (f) => f.type === 'highpass' && Math.abs(f.frequency.getInitialValue() - 7200) < 10,
    );
    const snareFilters = ctx.filters.filter(
      (f) => f.type === 'highpass' && Math.abs(f.frequency.getInitialValue() - 2400) < 10,
    );
    expect(snareFilters).toHaveLength(0);
    expect(rideFilters).toHaveLength(ctx.bufferSources.length);

    const rideStarts = ctx.bufferSources
      .map((src) => src.startedAt!)
      .sort((a, b) => a - b);

    expect(rideStarts.length).toBeGreaterThanOrEqual(10);

    const beatSec = 60 / BGM_NORMAL_BPM;
    const swungPairs: Array<{ longRatio: number; shortRatio: number }> = [];
    for (let i = 0; i + 2 < rideStarts.length; i += 1) {
      const dtLong = rideStarts[i + 1] - rideStarts[i];
      const dtShort = rideStarts[i + 2] - rideStarts[i + 1];
      // Steps 2 -> 3 -> 4 and 6 -> 7 -> 0 sum to exactly 1 quarter-note beat
      if (Math.abs(dtLong + dtShort - beatSec) < 0.015) {
        swungPairs.push({
          longRatio: dtLong / (dtLong + dtShort),
          shortRatio: dtShort / (dtLong + dtShort),
        });
      }
    }

    expect(swungPairs.length).toBeGreaterThanOrEqual(2);
    for (const pair of swungPairs) {
      expect(pair.longRatio).toBeCloseTo(BGM_SWING_RATIO, 3);
      expect(pair.shortRatio).toBeCloseTo(1 - BGM_SWING_RATIO, 3);
    }

    audio.setBgmContext('paused');
    ctx.advanceTime(1.0);
    expect(ctx.getLeakedTransientNodes()).toEqual([]);
  });
});

// ============================================================================
// Suite 8: Headless Fallback, Rejection Safety & Zero External Assets Audit
// ============================================================================

describe('8. Headless/throwing AudioContext fallback & zero external audio static audit', () => {
  it('operates as a silent exception-free no-op when AudioContext is unavailable (Node/headless)', () => {
    // Do NOT stub AudioContext in Node environment
    const audio = registerController(createAudioController());

    expect(() => {
      audio.unlock();
      audio.playSfx('door_chime');
      audio.playSfx('star_unlock', { comboStep: 3 });
      audio.setSfxMuted(true);
      audio.setBgmMuted(true);
      audio.setSfxVolume(0.5);
      audio.setBgmVolume(0.4);
      audio.setBgmContext('rush');
      audio.handleGameEvents([{ type: 'LAST_CALL_STARTED' }]);
      audio.suspend();
      audio.resume();
      audio.dispose();
    }).not.toThrow();

    expect(audio.isSfxMuted()).toBe(true);
    expect(audio.isBgmMuted()).toBe(true);
    expect(audio.getBgmContext()).toBe('rush');
  });

  it('degrades gracefully when AudioContext constructor throws or lifecycle promises reject', async () => {
    class ThrowingAudioContext {
      constructor() {
        throw new DOMException('Blocked by sandbox', 'NotAllowedError');
      }
    }
    vi.stubGlobal('AudioContext', ThrowingAudioContext);

    const throwingAudio = registerController(createAudioController());
    expect(() => {
      throwingAudio.unlock();
      throwingAudio.playSfx('cash_register');
      throwingAudio.setBgmContext('playing');
      throwingAudio.suspend();
      throwingAudio.resume();
      throwingAudio.dispose();
    }).not.toThrow();

    // Rejecting resume/suspend/close promises must NEVER cause unhandled rejections
    const rejectingCtx = new MockAudioContext();
    rejectingCtx.rejectResume = true;
    rejectingCtx.rejectSuspend = true;
    rejectingCtx.rejectClose = true;

    const rejectingAudio = registerController(
      createAudioController({ createContext: () => rejectingCtx as unknown as AudioContext }),
    );
    rejectingAudio.unlock();
    rejectingAudio.suspend();
    rejectingAudio.resume();
    rejectingAudio.dispose();

    // Flush microtask queue to prove rejections were swallowed cleanly
    await Promise.resolve();
    await Promise.resolve();
    expect(rejectingCtx.resumeCalls).toBeGreaterThanOrEqual(1);
    expect(rejectingCtx.suspendCalls).toBe(1);
    expect(rejectingCtx.closeCalls).toBe(1);
  });

  it('contains zero external audio assets, <audio> tags, new Audio(), or fetch() in src/audio/*', () => {
    const audioFiles = ['sfx.ts', 'music.ts', 'soundEngine.ts', 'index.ts'];
    for (const file of audioFiles) {
      const fullPath = resolve(process.cwd(), 'src/audio', file);
      const source = readFileSync(fullPath, 'utf8');
      expect(source, `${file} must not reference external audio extensions`).not.toMatch(
        /\.(mp3|wav|ogg|m4a|flac|aac)\b/i,
      );
      expect(source, `${file} must not use <audio> elements`).not.toMatch(/<audio\b/i);
      expect(source, `${file} must not instantiate HTMLAudioElement via new Audio()`).not.toMatch(
        /\bnew\s+Audio\s*\(/,
      );
      expect(source, `${file} must not fetch external assets`).not.toMatch(/\bfetch\s*\(/);
    }
  });
});

// ============================================================================
// Suite 9: Regression Hardening (D-01..D-09 & Reviewer Advisories)
// ============================================================================

describe('9. Adversarial regression hardening (D-01..D-09 & edge cases)', () => {
  it('D-04: runs walkout_trombone vibrato LFO at 5.5 Hz (< 20 Hz) and disconnects cleanly on onended', () => {
    expect(clampLfoRate(5.5)).toBe(5.5);
    expect(clampLfoRate(0.01)).toBe(0.1);
    expect(clampLfoRate(100)).toBe(40);
    expect(clampLfoRate(Number.NaN)).toBe(5.0);
    expect(clampLfoRate(Number.POSITIVE_INFINITY)).toBe(5.0);

    installGlobalMockAudioContext();
    const audio = registerController(createAudioController());
    audio.setBgmMuted(true);
    audio.unlock();
    const ctx = createdContexts[0];
    ctx.snapshotPersistentNodes();

    audio.playSfx('walkout_trombone');

    // Locate the vibrato LFO oscillator (connects via lfoGain to another oscillator's frequency AudioParam)
    const lfoOscs = ctx.oscillators.filter((osc) =>
      Array.from(osc.connections).some(
        (conn) =>
          conn instanceof MockGainNode &&
          Array.from(conn.connections).some((target) => target instanceof MockAudioParam),
      ),
    );
    expect(lfoOscs).toHaveLength(1);
    const lfo = lfoOscs[0];
    expect(lfo.type).toBe('sine');
    expect(lfo.frequency.getInitialValue()).toBeCloseTo(5.5, 4);
    expect(lfo.frequency.getInitialValue()).toBeLessThan(20);

    const lfoGain = Array.from(lfo.connections).find(
      (conn): conn is MockGainNode => conn instanceof MockGainNode,
    );
    expect(lfoGain).toBeDefined();
    expect(lfoGain!.gain.getInitialValue()).toBeCloseTo(4.0, 4);

    // Advance past end of trombone slide and confirm 0 leaked nodes (including LFO & lfoGain)
    ctx.advanceTime(1.5);
    expect(ctx.getLeakedTransientNodes()).toEqual([]);
  });

  it('D-09: SwingBgmSequencer.duck() enforces monotonic timestamps for tiny holdSec, caps huge holdSec, and catches closed-context throws', () => {
    const ctx = new MockAudioContext();
    ctx.currentTime = 1.0;
    const duckGain = ctx.createGain();
    const seq = new SwingBgmSequencer(
      ctx as unknown as AudioContext,
      duckGain as unknown as GainNode,
    );

    const assertNonDecreasingTimes = (events: readonly ParamEvent[]): void => {
      for (let i = 1; i < events.length; i += 1) {
        expect(events[i].time).toBeGreaterThanOrEqual(events[i - 1].time);
      }
    };

    // Tiny holdSec values (0.005, 0.01) must never invert holdEnd < now + 0.025
    for (const tinyHold of [0.005, 0.01]) {
      duckGain.gain.events.length = 0;
      seq.duck(tinyHold);
      assertNonDecreasingTimes(duckGain.gain.events);

      const attackRamp = duckGain.gain.events.find(
        (e) =>
          e.kind === 'linearRampToValueAtTime' &&
          e.value !== undefined &&
          Math.abs(e.value - BGM_DUCK_GAIN) < 0.001,
      );
      const holdAnchor = duckGain.gain.events.find(
        (e) =>
          e.kind === 'setValueAtTime' &&
          e.value !== undefined &&
          Math.abs(e.value - BGM_DUCK_GAIN) < 0.001,
      );
      const releaseRamp = duckGain.gain.events.find(
        (e) =>
          e.kind === 'linearRampToValueAtTime' &&
          e.value !== undefined &&
          Math.abs(e.value - 1.0) < 0.001,
      );
      expect(attackRamp).toBeDefined();
      expect(holdAnchor).toBeDefined();
      expect(releaseRamp).toBeDefined();
      expect(holdAnchor!.time).toBeGreaterThan(attackRamp!.time);
      expect(releaseRamp!.time).toBeGreaterThan(holdAnchor!.time);
    }

    // Extreme holdSec (1e12) must cap recovery <= now + 10.5s and must not wedge later ducks
    ctx.currentTime = 2.0;
    duckGain.gain.events.length = 0;
    seq.duck(1e12);
    assertNonDecreasingTimes(duckGain.gain.events);
    const cappedRelease = duckGain.gain.events[duckGain.gain.events.length - 1];
    expect(cappedRelease.value).toBeCloseTo(1.0, 4);
    expect(cappedRelease.time).toBeLessThanOrEqual(2.0 + 10.5);

    ctx.currentTime = 15.0;
    duckGain.gain.events.length = 0;
    seq.duck(0.3);
    assertNonDecreasingTimes(duckGain.gain.events);
    const normalRelease = duckGain.gain.events[duckGain.gain.events.length - 1];
    expect(normalRelease.time).toBeCloseTo(15.52, 2);

    // Direct call on a throwing/closed context must never throw
    vi.spyOn(duckGain.gain, 'cancelScheduledValues').mockImplementation(() => {
      throw new Error('Context closed');
    });
    expect(() => seq.duck(0.3)).not.toThrow();

    seq.dispose();
  });

  it('D-02: rolls back 100% of allocated AudioNodes on mid-voice faults in sfx.ts', () => {
    // Subcase 1: LFO createOscillator() throw on 8th oscillator in walkout_trombone
    {
      const ctx = new MockAudioContext();
      const dest = ctx.createGain();
      dest.connect(ctx.destination);
      ctx.snapshotPersistentNodes();

      let oscCalls = 0;
      const origCreateOsc = ctx.createOscillator.bind(ctx);
      ctx.createOscillator = () => {
        oscCalls += 1;
        if (oscCalls === 8) {
          throw new Error('Injected LFO createOscillator fault');
        }
        return origCreateOsc();
      };

      expect(() =>
        synthesizeSfx(
          ctx as unknown as AudioContext,
          dest as unknown as AudioNode,
          'walkout_trombone',
        ),
      ).not.toThrow();
      ctx.advanceTime(2.0);
      expect(ctx.getLeakedTransientNodes()).toEqual([]);
    }

    // Subcase 2: osc.start() throw in angry_steam_buzz
    {
      const ctx = new MockAudioContext();
      const dest = ctx.createGain();
      dest.connect(ctx.destination);
      ctx.snapshotPersistentNodes();

      let patched = false;
      const origCreateOsc = ctx.createOscillator.bind(ctx);
      ctx.createOscillator = () => {
        const osc = origCreateOsc();
        if (!patched) {
          patched = true;
          osc.start = () => {
            throw new Error('Injected osc.start() fault');
          };
        }
        return osc;
      };

      expect(() =>
        synthesizeSfx(
          ctx as unknown as AudioContext,
          dest as unknown as AudioNode,
          'angry_steam_buzz',
        ),
      ).not.toThrow();
      ctx.advanceTime(2.0);
      expect(ctx.getLeakedTransientNodes()).toEqual([]);
    }

    // Subcase 3: src.start() throw in kitchen_sizzle
    {
      const ctx = new MockAudioContext();
      const dest = ctx.createGain();
      dest.connect(ctx.destination);
      ctx.snapshotPersistentNodes();

      const origCreateSrc = ctx.createBufferSource.bind(ctx);
      ctx.createBufferSource = () => {
        const src = origCreateSrc();
        src.start = () => {
          throw new Error('Injected src.start() fault');
        };
        return src;
      };

      expect(() =>
        synthesizeSfx(
          ctx as unknown as AudioContext,
          dest as unknown as AudioNode,
          'kitchen_sizzle',
        ),
      ).not.toThrow();
      ctx.advanceTime(2.0);
      expect(ctx.getLeakedTransientNodes()).toEqual([]);
    }

    // Subcase 4: osc.stop() throw in seat_pop
    {
      const ctx = new MockAudioContext();
      const dest = ctx.createGain();
      dest.connect(ctx.destination);
      ctx.snapshotPersistentNodes();

      const origCreateOsc = ctx.createOscillator.bind(ctx);
      ctx.createOscillator = () => {
        const osc = origCreateOsc();
        osc.stop = () => {
          throw new Error('Injected osc.stop() fault');
        };
        return osc;
      };

      expect(() =>
        synthesizeSfx(ctx as unknown as AudioContext, dest as unknown as AudioNode, 'seat_pop'),
      ).not.toThrow();
      ctx.advanceTime(2.0);
      expect(ctx.getLeakedTransientNodes()).toEqual([]);
    }
  });

  it('D-01: isolates mid-tick BGM exceptions inside setInterval and rolls back partial voice nodes with zero leaks', () => {
    vi.useFakeTimers();

    // Subcase 1: createBiquadFilter() throws on calls #1 and #2
    {
      const ctx = new MockAudioContext();
      const audio = registerController(
        createAudioController({ createContext: () => ctx as unknown as AudioContext }),
      );
      audio.setBgmContext('playing');
      audio.unlock();
      ctx.snapshotPersistentNodes();

      let filterCalls = 0;
      const origCreateFilter = ctx.createBiquadFilter.bind(ctx);
      ctx.createBiquadFilter = () => {
        filterCalls += 1;
        if (filterCalls <= 2) {
          throw new Error(`Injected createBiquadFilter() fault #${filterCalls}`);
        }
        return origCreateFilter();
      };

      expect(() => stepAudioAndTimers(ctx, 400)).not.toThrow();
      expect(filterCalls).toBeGreaterThan(2);

      audio.setBgmContext('paused');
      ctx.advanceTime(2.0);
      expect(ctx.getLeakedTransientNodes()).toEqual([]);
    }

    // Subcase 2: osc.start() and src.start() throw on first scheduled voices
    {
      const ctx = new MockAudioContext();
      const audio = registerController(
        createAudioController({ createContext: () => ctx as unknown as AudioContext }),
      );
      audio.setBgmContext('playing');
      audio.unlock();
      ctx.snapshotPersistentNodes();

      let oscFaulted = false;
      const origCreateOsc = ctx.createOscillator.bind(ctx);
      ctx.createOscillator = () => {
        const osc = origCreateOsc();
        if (!oscFaulted) {
          oscFaulted = true;
          osc.start = () => {
            throw new Error('Injected BGM osc.start() fault');
          };
        }
        return osc;
      };

      let srcFaulted = false;
      const origCreateSrc = ctx.createBufferSource.bind(ctx);
      ctx.createBufferSource = () => {
        const src = origCreateSrc();
        if (!srcFaulted) {
          srcFaulted = true;
          src.start = () => {
            throw new Error('Injected BGM src.start() fault');
          };
        }
        return src;
      };

      expect(() => stepAudioAndTimers(ctx, 600)).not.toThrow();
      expect(oscFaulted).toBe(true);
      expect(srcFaulted).toBe(true);

      audio.setBgmContext('paused');
      ctx.advanceTime(2.0);
      expect(ctx.getLeakedTransientNodes()).toEqual([]);
    }
  });

  it('D-06: closes AudioContext and disconnects all partial nodes when unlock() fails mid-graph-init', () => {
    const faultStages = [
      'createGain#1',
      'createGain#2',
      'createGain#3',
      'createDynamicsCompressor',
      'connect#2',
    ] as const;

    for (const stage of faultStages) {
      const ctx = new MockAudioContext();
      let gainCount = 0;
      let totalConnects = 0;
      const origCreateGain = ctx.createGain.bind(ctx);
      ctx.createGain = () => {
        gainCount += 1;
        if (stage === `createGain#${gainCount}`) {
          throw new Error(`Injected ${stage} fault`);
        }
        const node = origCreateGain();
        if (stage === 'connect#2') {
          const origConnect = node.connect.bind(node);
          node.connect = (<T extends MockAudioNode | MockAudioParam>(dest: T): T => {
            totalConnects += 1;
            if (totalConnects === 2) {
              throw new Error('Injected connect#2 fault');
            }
            return origConnect(dest);
          }) as typeof node.connect;
        }
        return node;
      };

      if (stage === 'createDynamicsCompressor') {
        ctx.createDynamicsCompressor = () => {
          throw new Error('Injected createDynamicsCompressor fault');
        };
      }

      const audio = registerController(
        createAudioController({ createContext: () => ctx as unknown as AudioContext }),
      );
      expect(() => audio.unlock(), `stage ${stage} must not throw`).not.toThrow();
      expect(ctx.activeConnectedNodes.size, `stage ${stage} connected nodes`).toBe(0);
      expect(ctx.closeCalls, `stage ${stage} must close leaked AudioContext`).toBe(1);
    }
  });

  it('D-03, D-05, D-09: rejects prototype-chain cue keys, invalid BGM phases, and malformed GameEvent payloads cleanly', () => {
    vi.useFakeTimers();
    installGlobalMockAudioContext();
    const audio = registerController(createAudioController());
    audio.setBgmContext('playing');
    audio.unlock();
    const ctx = createdContexts[0];
    ctx.snapshotPersistentNodes();

    // D-05: Prototype-chain cue names must not bypass guard or pollute lastPlayedMs
    const protoKeys = ['toString', 'constructor', 'valueOf', '__proto__', 'hasOwnProperty'];
    for (const key of protoKeys) {
      expect(() => audio.playSfx(key as unknown as SoundEffectId)).not.toThrow();
    }
    expect(ctx.oscillators).toHaveLength(0);
    expect(ctx.bufferSources).toHaveLength(0);
    const internalCooldownMap = (audio as unknown as { lastPlayedMs: Map<string, number> })
      .lastPlayedMs;
    expect(internalCooldownMap.size).toBe(0);

    // D-09: Invalid setBgmContext phases must be ignored without corrupting phase
    audio.setBgmContext('invalid_phase' as unknown as BgmPhase);
    audio.setBgmContext('toString' as unknown as BgmPhase);
    audio.setBgmContext(null as unknown as BgmPhase);
    expect(audio.getBgmContext()).toBe('playing');

    // D-03: Malformed / non-iterable / partial GameEvent inputs must never throw
    expect(() => {
      audio.handleGameEvents(null as unknown as GameEvent[]);
      audio.handleGameEvents(undefined as unknown as GameEvent[]);
      audio.handleGameEvents(42 as unknown as GameEvent[]);
      audio.handleGameEvents('invalid' as unknown as GameEvent[]);
      audio.handleGameEvents({} as unknown as GameEvent[]);
      audio.handleGameEvents([
        null as unknown as GameEvent,
        undefined as unknown as GameEvent,
        42 as unknown as GameEvent,
        {} as unknown as GameEvent,
        { type: 'UNKNOWN_EVENT' } as unknown as GameEvent,
        { type: 'JUKEBOX_PLAYED' } as unknown as GameEvent,
        { type: 'JUKEBOX_PLAYED', annoyedPartyIds: null } as unknown as GameEvent,
        {
          type: 'PARTY_SEATED',
          matchedSeats: Number.NaN,
          colorBonus: Number.NaN,
          colorStreak: Number.NaN,
        } as unknown as GameEvent,
      ]);
    }).not.toThrow();

    // JUKEBOX_PLAYED still synthesized its riff cleanly despite missing annoyedPartyIds
    expect(ctx.oscillators.length).toBeGreaterThan(0);

    audio.setBgmContext('paused');
    ctx.advanceTime(2.0);
    expect(ctx.getLeakedTransientNodes()).toEqual([]);
  });

  it('D-07: handles hostile ctx.sampleRate and NaN/tiny buffer.duration across both SFX and BGM', () => {
    vi.useFakeTimers();

    // Hostile sampleRate values clamp safely to 44100 Hz fallback
    const hostileRates = [0.4, 100, 1e9, Number.NaN, -44100, Number.POSITIVE_INFINITY, 0];
    for (const rate of hostileRates) {
      const ctx = new MockAudioContext();
      ctx.sampleRate = rate;
      const buf = getCachedNoiseBuffer(ctx as unknown as AudioContext);
      expect(buf.sampleRate).toBe(44100);
      expect(buf.length).toBe(44100);
    }

    // Valid spec boundary sampleRates (e.g. 48000) are preserved
    const validCtx = new MockAudioContext();
    validCtx.sampleRate = 48000;
    const validBuf = getCachedNoiseBuffer(validCtx as unknown as AudioContext);
    expect(validBuf.sampleRate).toBe(48000);
    expect(validBuf.length).toBe(48000);

    // buffer.duration = NaN must pass valid finite non-negative offset in BOTH SFX and BGM
    for (const badDuration of [Number.NaN, 0.05]) {
      const ctx = new MockAudioContext();
      const audio = registerController(
        createAudioController({ createContext: () => ctx as unknown as AudioContext }),
      );
      audio.setBgmContext('playing');
      audio.unlock();
      ctx.snapshotPersistentNodes();

      const cachedBuf = getCachedNoiseBuffer(ctx as unknown as AudioContext);
      Object.defineProperty(cachedBuf, 'duration', { value: badDuration, configurable: true });

      expect(() => audio.playSfx('kitchen_sizzle')).not.toThrow();
      expect(() => stepAudioAndTimers(ctx, 400)).not.toThrow();
      expect(ctx.bufferSources.length).toBeGreaterThan(1);

      for (const src of ctx.bufferSources) {
        expect(Number.isFinite(src.startedOffset ?? 0)).toBe(true);
        expect(src.startedOffset ?? 0).toBeGreaterThanOrEqual(0);
        if (Number.isFinite(badDuration) && badDuration > 0) {
          expect(src.startedOffset ?? 0).toBeLessThan(badDuration);
        }
      }

      audio.setBgmContext('paused');
      ctx.advanceTime(2.0);
      expect(ctx.getLeakedTransientNodes()).toEqual([]);
    }
  });

  it('D-08: incremental dual cooldown clock resists nowMs() === NaN and post-suspend backward NTP skew', () => {
    // Subcase 1: nowMs() returns NaN -> ctx.currentTime still drives cooldowns without lockout
    {
      const ctx = new MockAudioContext();
      const audio = registerController(
        createAudioController({
          createContext: () => ctx as unknown as AudioContext,
          nowMs: () => Number.NaN,
        }),
      );
      audio.setBgmMuted(true);
      audio.unlock();

      audio.playSfx('seat_pop');
      const count1 = ctx.oscillators.length;
      expect(count1).toBeGreaterThan(0);

      // Inside 50ms cooldown -> blocked
      ctx.advanceTime(0.03);
      audio.playSfx('seat_pop');
      expect(ctx.oscillators.length).toBe(count1);

      // Past 50ms cooldown -> must play cleanly!
      ctx.advanceTime(0.03);
      audio.playSfx('seat_pop');
      expect(ctx.oscillators.length).toBeGreaterThan(count1);
    }

    // Subcase 2: 60s suspend + 5s backward NTP jump -> next ctx or wall tick advances immediately
    {
      const ctx = new MockAudioContext();
      let wallMs = 10_000;
      const audio = registerController(
        createAudioController({
          createContext: () => ctx as unknown as AudioContext,
          nowMs: () => wallMs,
        }),
      );
      audio.setBgmMuted(true);
      audio.unlock();

      // 60s suspend where wall clock advances while ctx.currentTime stays paused at 0
      audio.suspend();
      wallMs += 60_000;
      audio.resume();

      audio.playSfx('seat_pop');
      const count1 = ctx.oscillators.length;
      expect(count1).toBeGreaterThan(0);

      // Backward NTP jump (-5s) while ctx.currentTime advances +100ms
      wallMs -= 5_000;
      ctx.advanceTime(0.1);
      audio.playSfx('seat_pop');
      const count2 = ctx.oscillators.length;
      expect(count2).toBeGreaterThan(count1);

      // Subsequent pure wall clock advance (+60ms) after backward jump also advances immediately
      wallMs += 60;
      audio.playSfx('seat_pop');
      expect(ctx.oscillators.length).toBeGreaterThan(count2);
    }
  });

  it('handles rapid suspend() -> resume() race cleanly when browser ctx.state has not asynchronously flipped yet', () => {
    const ctx = new MockAudioContext();
    // Simulate real browser async suspend where ctx.state stays 'running' briefly
    ctx.suspend = () => {
      ctx.suspendCalls += 1;
      return Promise.resolve();
    };

    const audio = registerController(
      createAudioController({ createContext: () => ctx as unknown as AudioContext }),
    );
    audio.unlock();
    expect(ctx.state).toBe('running');
    const resumeCountAfterUnlock = ctx.resumeCalls;

    // Rapid suspend followed immediately by resume before state flips to 'suspended'
    audio.suspend();
    expect(ctx.state).toBe('running');
    audio.resume();
    expect(ctx.resumeCalls).toBe(resumeCountAfterUnlock + 1);

    // Repeating resume() while already resumed & running remains idempotent
    audio.resume();
    expect(ctx.resumeCalls).toBe(resumeCountAfterUnlock + 1);
  });

  it('halts 25ms BGM sequencer interval and allocates zero zombie nodes when AudioContext closes externally', () => {
    vi.useFakeTimers();
    const ctx = new MockAudioContext();
    const audio = registerController(
      createAudioController({ createContext: () => ctx as unknown as AudioContext }),
    );
    audio.setBgmContext('playing');
    audio.unlock();

    // Confirm active 25ms lookahead interval is running while context is open
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(50);
    ctx.advanceTime(0.05);

    // Simulate OS/browser external AudioContext teardown WITHOUT calling audio.dispose()
    ctx.state = 'closed';
    const oscBeforeClose = ctx.oscillators.length;
    const bufBeforeClose = ctx.bufferSources.length;

    // Advance timers by 100ms -> sequencer tick detects closed context and self-stops interval
    expect(() => vi.advanceTimersByTime(100)).not.toThrow();
    expect(vi.getTimerCount()).toBe(0);
    expect(ctx.oscillators.length).toBe(oscBeforeClose);
    expect(ctx.bufferSources.length).toBe(bufBeforeClose);

    // Subsequent playSfx, mute/unmute toggles, phase changes, unlock, and resume must NOT restart interval or allocate nodes
    expect(() => {
      audio.playSfx('door_chime');
      audio.playSfx('star_unlock');
      audio.setBgmMuted(true);
      audio.setBgmMuted(false);
      audio.setBgmContext('rush');
      audio.unlock();
      audio.resume();
      vi.advanceTimersByTime(100);
    }).not.toThrow();

    expect(vi.getTimerCount()).toBe(0);
    expect(ctx.oscillators.length).toBe(oscBeforeClose);
    expect(ctx.bufferSources.length).toBe(bufBeforeClose);
  });
});

