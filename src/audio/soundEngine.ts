import type { VenueId } from '../types';
// Procedural Web Audio API SoundEngine implementing the frozen AudioController contract.
// Zero external audio assets; lazy AudioContext initialization; safe headless fallback.

import type { AudioController, BgmPhase, PlaySfxOptions, SoundEffectId } from '../types/audio';
import type { GameEvent } from '../types/game';
import { SwingBgmSequencer, isValidBgmPhase } from './music';
import {
  floorContact,
  SFX_COOLDOWNS_MS,
  isContextClosed,
  safeCurrentTime,
  sanitizeComboStep,
  sanitizeVolumeScale,
  synthesizeSfx,
} from './sfx';

export const DEFAULT_AUDIO_SFX_VOLUME = 0.85;
export const DEFAULT_AUDIO_BGM_VOLUME = 0.55;

export interface SoundEngineOptions {
  /** Optional custom AudioContext factory (primarily for deterministic unit testing). */
  createContext?: () => AudioContext;
  /** Optional monotonic wall-clock supplier in ms (defaults to Date.now). */
  nowMs?: () => number;
}

type AudioContextCtor = new () => AudioContext;

function resolveAudioContextCtor(): AudioContextCtor | null {
  const scope = globalThis as typeof globalThis & {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  if (typeof scope.AudioContext === 'function') {
    return scope.AudioContext;
  }
  if (typeof scope.webkitAudioContext === 'function') {
    return scope.webkitAudioContext;
  }
  return null;
}

function swallowPromise(maybePromise: unknown): void {
  if (
    maybePromise &&
    typeof maybePromise === 'object' &&
    typeof (maybePromise as Promise<unknown>).catch === 'function'
  ) {
    (maybePromise as Promise<unknown>).catch(() => {
      // Intentionally swallow browser autoplay / lifecycle rejections
    });
  }
}

function safeDisconnect(node: AudioNode | null): void {
  if (!node) {
    return;
  }
  try {
    node.disconnect();
  } catch {
    // Already disconnected
  }
}

export class SoundEngine implements AudioController {
  private readonly createContextFn?: () => AudioContext;
  private readonly nowMs: () => number;

  private ctx: AudioContext | null = null;
  private sfxBus: GainNode | null = null;
  private bgmBus: GainNode | null = null;
  private bgmDuckGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private bgmSequencer: SwingBgmSequencer | null = null;

  private unlocked = false;
  private unavailable = false;
  private suspended = false;
  private disposed = false;

  private sfxMuted = false;
  private bgmMuted = false;
  private sfxVolume = DEFAULT_AUDIO_SFX_VOLUME;
  private bgmVolume = DEFAULT_AUDIO_BGM_VOLUME;
  private venueId: VenueId = 'hustle_hash';
  private bgmContext: BgmPhase = 'menu';

  private prevWallMs: number | null = null;
  private prevCtxMs: number | null = null;
  private lastClockMs = 0;
  private readonly lastPlayedMs = new Map<SoundEffectId, number>();

  constructor(options?: SoundEngineOptions) {
    this.createContextFn = options?.createContext;
    this.nowMs = options?.nowMs ?? (() => Date.now());
  }

  public unlock(): void {
    if (this.disposed || this.unavailable) {
      return;
    }

    this.unlocked = true;

    if (this.ctx === null) {
      if (!this.initializeAudioGraph()) {
        return;
      }
    }

    this.applySfxBusGain();
    this.applyBgmBusGain();

    if (this.ctx && !this.suspended && !isContextClosed(this.ctx)) {
      try {
        if (this.ctx.state === 'suspended') {
          swallowPromise(this.ctx.resume());
        }
      } catch {
        // Ignore synchronous autoplay rejection
      }
    }

    this.syncBgmPlayback();
  }

  public playSfx(cue: SoundEffectId, opts?: PlaySfxOptions): void {
    if (
      this.disposed ||
      this.unavailable ||
      !this.unlocked ||
      this.suspended ||
      this.sfxMuted ||
      !this.ctx ||
      !this.sfxBus ||
      isContextClosed(this.ctx)
    ) {
      return;
    }

    if (typeof cue !== 'string' || !Object.hasOwn(SFX_COOLDOWNS_MS, cue)) {
      return;
    }

    const scale = sanitizeVolumeScale(opts?.volumeScale);
    if (scale <= 0) {
      return;
    }

    const cooldownMs = SFX_COOLDOWNS_MS[cue];
    const clockMs = this.getCooldownClockMs();
    const prevPlayed = this.lastPlayedMs.get(cue);
    if (prevPlayed !== undefined && clockMs - prevPlayed < cooldownMs) {
      return;
    }
    this.lastPlayedMs.set(cue, clockMs);

    try {
      synthesizeSfx(this.ctx, this.sfxBus, cue, opts);
      this.triggerFanfareDucking(cue, opts);
    } catch {
      // Never crash gameplay on transient Web Audio failure
    }
  }

  public playFootfall(right: boolean, skating: boolean): void {
    if (!this.unlocked || this.suspended || this.sfxMuted || this.disposed ||
        !this.ctx || !this.sfxBus || isContextClosed(this.ctx)) return;
    floorContact(this.ctx, this.sfxBus, right, skating);
  }

  public setSfxMuted(muted: boolean): void {
    this.sfxMuted = Boolean(muted);
    this.applySfxBusGain();
  }

  public setBgmMuted(muted: boolean): void {
    this.bgmMuted = Boolean(muted);
    if (this.bgmMuted) this.bgmSequencer?.clearJukebox();
    this.applyBgmBusGain();
    this.syncBgmPlayback();
  }

  public setSfxVolume(volume: number): void {
    if (typeof volume !== 'number' || !Number.isFinite(volume)) {
      return;
    }
    this.sfxVolume = Math.min(1, Math.max(0, volume));
    this.applySfxBusGain();
  }

  public setBgmVolume(volume: number): void {
    if (typeof volume !== 'number' || !Number.isFinite(volume)) {
      return;
    }
    this.bgmVolume = Math.min(1, Math.max(0, volume));
    this.applyBgmBusGain();
  }

  public setVenue(venueId: VenueId): void {
    this.venueId = venueId;
    this.bgmSequencer?.setVenue(venueId);
  }

  public setBgmContext(phase: BgmPhase): void {
    if (!isValidBgmPhase(phase)) {
      return;
    }
    this.bgmContext = phase;
    this.bgmSequencer?.setPhase(phase);
    this.syncBgmPlayback();
  }

  public handleGameEvents(events: readonly GameEvent[]): void {
    if (!events || typeof events !== 'object' || typeof events[Symbol.iterator] !== 'function') {
      return;
    }
    for (const event of events) {
      this.handleSingleEvent(event);
    }
  }

  public suspend(): void {
    if (this.disposed) {
      return;
    }
    this.suspended = true;
    this.bgmSequencer?.stop();
    if (this.ctx) {
      try {
        if (this.ctx.state !== 'closed') {
          swallowPromise(this.ctx.suspend());
        }
      } catch {
        // Ignore suspend error on headless/mocked contexts
      }
    }
  }

  public resume(): void {
    if (this.disposed) {
      return;
    }
    const wasSuspended = this.suspended;
    this.suspended = false;
    if (this.ctx) {
      try {
        const state = this.ctx.state;
        if (state !== 'closed' && (wasSuspended || state === 'suspended')) {
          swallowPromise(this.ctx.resume());
        }
      } catch {
        // Ignore resume error
      }
    }
    this.syncBgmPlayback();
  }

  public isSfxMuted(): boolean {
    return this.sfxMuted;
  }

  public isBgmMuted(): boolean {
    return this.bgmMuted;
  }

  public getBgmContext(): BgmPhase {
    return this.bgmContext;
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.bgmSequencer?.dispose();
    this.bgmSequencer = null;

    safeDisconnect(this.sfxBus);
    safeDisconnect(this.bgmDuckGain);
    safeDisconnect(this.bgmBus);
    safeDisconnect(this.compressor);

    this.sfxBus = null;
    this.bgmDuckGain = null;
    this.bgmBus = null;
    this.compressor = null;

    if (this.ctx) {
      try {
        if (this.ctx.state !== 'closed') {
          swallowPromise(this.ctx.close());
        }
      } catch {
        // Ignore close error
      }
    }
    this.ctx = null;
    this.prevWallMs = null;
    this.prevCtxMs = null;
    this.lastClockMs = 0;
    this.lastPlayedMs.clear();
  }

  private initializeAudioGraph(): boolean {
    let ctx: AudioContext | null = null;
    try {
      if (this.createContextFn) {
        ctx = this.createContextFn();
      } else {
        const Ctor = resolveAudioContextCtor();
        if (!Ctor) {
          this.unavailable = true;
          return false;
        }
        ctx = new Ctor();
      }
    } catch {
      this.unavailable = true;
      this.ctx = null;
      return false;
    }

    if (!ctx) {
      this.unavailable = true;
      return false;
    }

    let sfxBus: GainNode | null = null;
    let bgmBus: GainNode | null = null;
    let bgmDuckGain: GainNode | null = null;
    let compressor: DynamicsCompressorNode | null = null;

    try {
      const now = safeCurrentTime(ctx);
      sfxBus = ctx.createGain();
      bgmBus = ctx.createGain();
      bgmDuckGain = ctx.createGain();
      bgmDuckGain.gain.setValueAtTime(1.0, now);
      bgmDuckGain.connect(bgmBus);

      if (typeof ctx.createDynamicsCompressor === 'function') {
        compressor = ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-14, now);
        compressor.knee.setValueAtTime(18, now);
        compressor.ratio.setValueAtTime(6, now);
        compressor.attack.setValueAtTime(0.003, now);
        compressor.release.setValueAtTime(0.18, now);

        sfxBus.connect(compressor);
        bgmBus.connect(compressor);
        compressor.connect(ctx.destination);
      } else {
        sfxBus.connect(ctx.destination);
        bgmBus.connect(ctx.destination);
      }

      this.ctx = ctx;
      this.sfxBus = sfxBus;
      this.bgmBus = bgmBus;
      this.bgmDuckGain = bgmDuckGain;
      this.compressor = compressor;
      this.bgmSequencer = new SwingBgmSequencer(ctx, bgmDuckGain);
      this.bgmSequencer.setVenue(this.venueId);
      this.bgmSequencer.setPhase(this.bgmContext);

      const initialWall = this.readWallClockMs();
      this.prevWallMs = initialWall;
      this.prevCtxMs = this.readContextClockMs(ctx);
      this.lastClockMs = 0;
      return true;
    } catch {
      safeDisconnect(sfxBus);
      safeDisconnect(bgmDuckGain);
      safeDisconnect(bgmBus);
      safeDisconnect(compressor);
      if (ctx) {
        try {
          if (ctx.state !== 'closed') {
            swallowPromise(ctx.close());
          }
        } catch {
          // Ignore close error during rollback
        }
      }
      this.unavailable = true;
      this.ctx = null;
      return false;
    }
  }

  private readWallClockMs(): number | null {
    try {
      const wall = this.nowMs();
      return typeof wall === 'number' && Number.isFinite(wall) ? wall : null;
    } catch {
      return null;
    }
  }

  private readContextClockMs(ctx: AudioContext): number | null {
    try {
      const sec = ctx.currentTime;
      return typeof sec === 'number' && Number.isFinite(sec) && sec >= 0 ? sec * 1000 : null;
    } catch {
      return null;
    }
  }

  private getCooldownClockMs(): number {
    if (!this.ctx) {
      return this.lastClockMs;
    }

    const rawWall = this.readWallClockMs();
    let wallDelta = 0;
    if (rawWall !== null) {
      wallDelta = this.prevWallMs === null ? 0 : Math.max(0, rawWall - this.prevWallMs);
      this.prevWallMs = rawWall;
    }

    const rawCtxMs = this.readContextClockMs(this.ctx);
    let ctxDelta = 0;
    if (rawCtxMs !== null) {
      ctxDelta = this.prevCtxMs === null ? 0 : Math.max(0, rawCtxMs - this.prevCtxMs);
      this.prevCtxMs = rawCtxMs;
    }

    const delta = Math.max(wallDelta, ctxDelta);
    if (Number.isFinite(delta) && delta > 0) {
      this.lastClockMs += delta;
    }
    return this.lastClockMs;
  }

  private applySfxBusGain(): void {
    if (!this.ctx || !this.sfxBus || this.disposed || isContextClosed(this.ctx)) {
      return;
    }
    const target = this.sfxMuted ? 0 : this.sfxVolume;
    const now = safeCurrentTime(this.ctx);
    try {
      this.sfxBus.gain.cancelScheduledValues(now);
      this.sfxBus.gain.setValueAtTime(target, now);
    } catch {
      // Ignore closed context
    }
  }

  private applyBgmBusGain(): void {
    if (!this.ctx || !this.bgmBus || this.disposed || isContextClosed(this.ctx)) {
      return;
    }
    const target = this.bgmMuted ? 0 : this.bgmVolume;
    const now = safeCurrentTime(this.ctx);
    try {
      this.bgmBus.gain.cancelScheduledValues(now);
      this.bgmBus.gain.setValueAtTime(target, now);
    } catch {
      // Ignore closed context
    }
  }

  private syncBgmPlayback(): void {
    if (!this.bgmSequencer) {
      return;
    }
    const shouldRun =
      this.unlocked &&
      !this.disposed &&
      !this.unavailable &&
      !this.suspended &&
      !this.bgmMuted &&
      this.bgmContext !== 'paused' &&
      this.ctx !== null &&
      !isContextClosed(this.ctx);

    if (shouldRun) {
      this.bgmSequencer.start();
    } else {
      this.bgmSequencer.stop();
    }
  }

  private triggerFanfareDucking(cue: SoundEffectId, opts?: PlaySfxOptions): void {
    if (!this.bgmSequencer) {
      return;
    }
    if (cue === 'cook_ready_bell') {
      this.bgmSequencer.duck(.42, .7);
    } else if (cue === 'cash_register') {
      this.bgmSequencer.duck(.145, .78);
    } else if (cue === 'star_unlock') {
      this.bgmSequencer.duck(0.62);
    } else if (cue === 'walkout_trombone') {
      this.bgmSequencer.duck(0.65);
    } else if (cue === 'combo_fanfare' && sanitizeComboStep(opts?.comboStep) >= 4) {
      this.bgmSequencer.duck(0.30);
    }
  }

  private playChainFanfareIfEligible(chainStreak: number): void {
    if (Number.isFinite(chainStreak) && chainStreak >= 2) {
      this.playSfx('combo_fanfare', { comboStep: chainStreak });
    }
  }

  private handleSingleEvent(event: GameEvent): void {
    if (!event || typeof event !== 'object' || typeof event.type !== 'string') {
      return;
    }
    switch (event.type) {
      case 'PARTY_ARRIVED': {
        this.playSfx('door_chime');
        break;
      }
      case 'PARTY_SEATED': {
        this.playSfx('seat_pop');
        if (event.matchedSeats > 0 || event.colorBonus > 0) {
          this.playSfx('color_chain_pop', { comboStep: Math.max(1, event.colorStreak) });
        }
        break;
      }
      case 'ORDER_TAKEN': {
        this.playSfx('order_scribble');
        this.playChainFanfareIfEligible(event.chainStreak);
        break;
      }
      case 'TICKETS_DROPPED': {
        this.playSfx('order_wheel_ding');
        break;
      }
      case 'COOK_STARTED': {
        this.playSfx('kitchen_sizzle');
        break;
      }
      case 'DISH_READY': {
        this.playSfx('cook_ready_bell');
        break;
      }
      case 'SLINGSHOT_LAUNCH': {
        this.playSfx('seat_pop', { volumeScale: 0.85 });
        break;
      }
      case 'DISH_SERVED': {
        this.playSfx('dish_serve_clink');
        this.playChainFanfareIfEligible(event.chainStreak);
        break;
      }
      case 'SNACK_OR_COFFEE_ORDER_SERVED': {
        this.playSfx(event.kind === 'coffee' ? 'coffee_pour' : 'dish_serve_clink');
        this.playChainFanfareIfEligible(event.chainStreak);
        break;
      }
      case 'PARTY_FINISHED_EATING': {
        if (event.nextState === 'JINX_ESCAPING') {
          this.playSfx('angry_steam_buzz', { volumeScale: 0.9 });
        } else {
          this.playSfx('eat_happy_chime');
        }
        break;
      }
      case 'CHECK_COLLECTED': {
        this.playSfx('cash_register');
        this.playChainFanfareIfEligible(event.chainStreak);
        break;
      }
      case 'DISHES_CLEARED': {
        this.playSfx('bus_tub_clatter', { volumeScale: 0.7 });
        this.playChainFanfareIfEligible(event.chainStreak);
        break;
      }
      case 'DISHES_BINNED': {
        this.playSfx('bus_tub_clatter', { volumeScale: 1.0 });
        break;
      }
      case 'SOOTHE_COFFEE': {
        this.playSfx('coffee_pour');
        break;
      }
      case 'SOOTHE_MENU': {
        this.playSfx('podium_soothe');
        break;
      }
      case 'JUKEBOX_PLAYED': {
        this.playSfx('jukebox_riff');
        this.bgmSequencer?.playJukebox();
        if (Array.isArray(event.annoyedPartyIds) && event.annoyedPartyIds.length > 0) {
          this.playSfx('angry_steam_buzz', { volumeScale: 0.75 });
        }
        break;
      }
      case 'PARTY_CRITICAL': {
        this.playSfx('angry_steam_buzz', { volumeScale: event.flamingEyes ? 1.0 : 0.7 });
        break;
      }
      case 'PARTY_WALKOUT': {
        this.playSfx('walkout_trombone');
        break;
      }
      case 'JINX_CAUGHT': {
        this.playSfx('cash_register');
        break;
      }
      case 'SPILL_SPAWNED': {
        if (event.kind === 'trash') this.playSfx('order_scribble', { volumeScale: 0.55 });
        else if (event.kind === 'food') this.playSfx('seat_pop', { volumeScale: 0.7 });
        else this.playSfx('kitchen_sizzle', { volumeScale: 0.65 });
        break;
      }
      case 'SPILL_CLEANED': {
        this.playSfx('eat_happy_chime', { volumeScale: event.byHelper ? 0.65 : 0.85 });
        break;
      }
      case 'ROOM_FEATURE': {
        if (event.phase === 'ready') break;
        if (event.phase === 'bonus') this.playSfx('star_unlock', { volumeScale: 0.7 });
        else if (event.feature === 'tide') this.playSfx('coffee_pour');
        else if (event.feature === 'piano') this.playSfx('jukebox_riff');
        else if (event.feature === 'fire') this.playSfx('kitchen_sizzle', { volumeScale: 0.8 });
        else this.playSfx('color_chain_pop', { volumeScale: 0.7 });
        break;
      }
      case 'ROCKET_WARNING': {
        this.playSfx('angry_steam_buzz', { volumeScale: 0.8 });
        break;
      }
      case 'ROCKET_SHIELDED': {
        this.playSfx('order_wheel_ding', { volumeScale: event.byHelper ? 0.65 : 0.9 });
        break;
      }
      case 'ROCKET_HIT': {
        this.playSfx('angry_steam_buzz', { volumeScale: 1.0 });
        this.playSfx('bus_tub_clatter', { volumeScale: 0.85 });
        break;
      }
      case 'PAPARAZZI_SPAWNED': {
        this.playSfx('order_scribble', { volumeScale: 0.7 });
        break;
      }
      case 'PAPARAZZI_SHOOED': {
        this.playSfx('seat_pop', { volumeScale: 0.85 });
        break;
      }
      case 'BOSS_ATTACK_SPAWNED': {
        this.playSfx('angry_steam_buzz', { volumeScale: 0.9 });
        break;
      }
      case 'BOSS_ATTACK_CANCELLED': {
        this.playSfx('eat_happy_chime', { volumeScale: 0.95 });
        break;
      }
      case 'BOSS_ATTACK_HIT': {
        this.playSfx('angry_steam_buzz', { volumeScale: 1.0 });
        break;
      }
      case 'TABLE_WRECKED': {
        this.playSfx('bus_tub_clatter', { volumeScale: 1.0 });
        this.playSfx('angry_steam_buzz', { volumeScale: 0.85 });
        break;
      }
      case 'STAR_THRESHOLD_REACHED': {
        this.playSfx('star_unlock', { comboStep: event.star });
        break;
      }
      case 'ACTION_REJECTED': {
        this.playSfx('angry_steam_buzz', { volumeScale: 0.65 });
        break;
      }
      case 'LAST_CALL_STARTED': {
        this.playSfx('door_chime', { volumeScale: 0.9 });
        break;
      }
      case 'SHIFT_ENDED': {
        if (event.won) {
          this.playSfx('star_unlock', { comboStep: Math.max(1, event.starsEarned) });
        } else {
          this.playSfx('walkout_trombone');
        }
        break;
      }
      default: {
        const _exhaustive: never = event;
        void _exhaustive;
        break;
      }
    }
  }
}

export function createAudioController(options?: SoundEngineOptions): AudioController {
  return new SoundEngine(options);
}
