import type { VenueId } from '../types';
import { VenueMusic } from './venueMusic';
// 1950s Soda-Fountain Swing-Diner BGM Lookahead Sequencer (Procedural Web Audio API).
// 8-bar C6-Am7-Dm7-G7 walking upright bass, 62% swung brushed snare/ride, and vibraphone/EP comping.

import { JukeboxDeck, playRecordStep, type JukeboxSong } from './jukebox';
import type { BgmPhase } from '../types/audio';
import {
  bindAutoDisconnect,
  clampFreq,
  computeSafeBufferOffset,
  disconnectNodes,
  getCachedNoiseBuffer,
  isContextClosed,
  safeCurrentTime,
  scheduleADEnvelope,
} from './sfx';

export const BGM_NORMAL_BPM = 118;
export const BGM_RUSH_BPM = 132;
export const BGM_SWING_RATIO = 0.62;
export const BGM_LOOKAHEAD_INTERVAL_MS = 25;
export const BGM_SCHEDULE_AHEAD_SEC = 0.1;
export const BGM_INITIAL_START_OFFSET_SEC = 0.05;
export const BGM_MAX_STEPS_PER_TICK = 8;
/** Linear gain factor corresponding to -6 dB fanfare ducking (~0.5012). */
export const BGM_DUCK_GAIN = Math.pow(10, -6 / 20);

const DUCK_ATTACK_SEC = 0.025;
const DUCK_MIN_HOLD_SEC = 0.03;
const DUCK_MAX_HOLD_SEC = 10;
const DUCK_RELEASE_SEC = 0.22;

const VALID_BGM_PHASES: ReadonlySet<BgmPhase> = new Set<BgmPhase>([
  'menu',
  'playing',
  'rush',
  'paused',
]);

export function isValidBgmPhase(phase: unknown): phase is BgmPhase {
  return typeof phase === 'string' && VALID_BGM_PHASES.has(phase as BgmPhase);
}

const STEPS_PER_BAR = 8;
const TOTAL_BARS = 8;
const TOTAL_STEPS = STEPS_PER_BAR * TOTAL_BARS;

// 8-bar walking upright bass line across C6 - Am7 - Dm7 - G7 (4 quarter-note beats per bar)
const WALKING_BASS_BARS: readonly (readonly [number, number, number, number])[] = [
  [65.41, 82.41, 98.0, 110.0], // Bar 0: C6 (C2, E2, G2, A2)
  [110.0, 98.0, 82.41, 77.78], // Bar 1: Am7 (A2, G2, E2, Eb2)
  [73.42, 87.31, 110.0, 103.83], // Bar 2: Dm7 (D2, F2, A2, Ab2)
  [98.0, 87.31, 73.42, 61.74], // Bar 3: G7 (G2, F2, D2, B1)
  [65.41, 82.41, 98.0, 110.0], // Bar 4: C6
  [110.0, 98.0, 82.41, 77.78], // Bar 5: Am7
  [73.42, 87.31, 110.0, 103.83], // Bar 6: Dm7
  [98.0, 110.0, 123.47, 98.0], // Bar 7: G7 turnaround (G2, A2, B2, G2)
] as const;

// Vibraphone / electric piano comping voicings cycling C6 - Am7 - Dm7 - G7
const CHORD_VOICINGS: readonly (readonly [number, number, number, number])[] = [
  [261.63, 329.63, 392.0, 440.0], // C6: C4-E4-G4-A4
  [220.0, 261.63, 329.63, 392.0], // Am7: A3-C4-E4-G4
  [293.66, 349.23, 440.0, 523.25], // Dm7: D4-F4-A4-C5
  [196.0, 246.94, 293.66, 349.23], // G7: G3-B3-D4-F4
] as const;

const RIDE_STEPS = new Set<number>([0, 2, 3, 4, 6, 7]);
const SNARE_STEPS = new Set<number>([2, 6]);
const COMP_STEPS_FIRST_HALF = new Set<number>([0, 3, 6]);
const COMP_STEPS_SECOND_HALF = new Set<number>([0, 3, 5]);
const MENU_COMP_STEPS = new Set<number>([0, 4]);

export class SwingBgmSequencer {
  private readonly ctx: AudioContext;
  private readonly duckGain: GainNode;
  private readonly theme: VenueMusic;
  private venue: VenueId = 'hustle_hash';
  private phase: BgmPhase = 'menu';
  private timerId: ReturnType<typeof globalThis.setInterval> | null = null;
  private nextNoteTime = 0;
  private currentStep = 0;
  private readonly deck = new JukeboxDeck();
  private record: JukeboxSong | null = null;
  private recordStep = 0;
  private duckHoldUntilSec = 0;
  private duckLevel = 1;
  private rushMix = 0;
  private disposed = false;

  constructor(ctx: AudioContext, duckGain: GainNode) {
    this.ctx = ctx;
    this.duckGain = duckGain;
    this.theme = new VenueMusic(ctx, duckGain);
  }

  public setVenue(venue: VenueId): void {
    this.venue = venue;
    this.syncTheme();
  }

  private syncTheme(): void {
    if (this.phase === 'menu') this.theme.reset();
    else if (this.isRunning() && this.phase !== 'paused' && !this.record) this.theme.play(this.venue);
    else this.theme.pause();
  }

  public setPhase(phase: BgmPhase): void {
    if (!isValidBgmPhase(phase)) {
      return;
    }
    this.phase = phase;
    if (phase === 'menu') this.clearJukebox();
    if (phase === 'paused') {
      this.stop();
    }
    this.syncTheme();
  }

  public clearJukebox(): void {
    this.record = null;
  }

  public playJukebox(): void {
    if (!this.isRunning() || this.phase === 'menu') return;
    this.record = this.deck.next();
    this.theme.pause();
    this.recordStep = 0;
    // Give the coin time to land, then start on a fresh downbeat. Only one
    // record can be active, even at 1.5x speed with the shortest cooldown.
    this.nextNoteTime = safeCurrentTime(this.ctx) + .13;
    this.currentStep = 0;
  }

  public getPhase(): BgmPhase {
    return this.phase;
  }

  public getCurrentBpm(): number {
    return this.phase === 'rush' ? BGM_RUSH_BPM : BGM_NORMAL_BPM;
  }

  public isRunning(): boolean {
    return this.timerId !== null;
  }

  public start(): void {
    if (this.disposed || this.phase === 'paused' || isContextClosed(this.ctx)) {
      this.stop();
      return;
    }
    if (this.timerId !== null) {
      return;
    }
    this.nextNoteTime = safeCurrentTime(this.ctx) + BGM_INITIAL_START_OFFSET_SEC;
    this.timerId = globalThis.setInterval(() => {
      this.tick();
    }, BGM_LOOKAHEAD_INTERVAL_MS);
    this.syncTheme();
  }

  public stop(): void {
    this.theme.pause();
    if (this.timerId !== null) {
      globalThis.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  /**
   * Smoothly ducks the BGM bus branch by -6 dB during major fanfares without
   * altering the user's bgmBus volume or mute state.
   */
  public duck(holdSec: number, level = BGM_DUCK_GAIN): void {
    if (this.disposed || isContextClosed(this.ctx)) {
      return;
    }
    try {
      const now = safeCurrentTime(this.ctx);
      // A little order bell must never lift a deeper fanfare duck.
      if (now < this.duckHoldUntilSec && level > this.duckLevel) return;
      this.duckLevel = level;
      const safeHold =
        typeof holdSec === 'number' && Number.isFinite(holdSec) && holdSec > 0
          ? Math.min(DUCK_MAX_HOLD_SEC, Math.max(DUCK_MIN_HOLD_SEC, holdSec))
          : 0.3;
      const attackEnd = now + DUCK_ATTACK_SEC;
      const uncappedHoldEnd = Math.max(this.duckHoldUntilSec, attackEnd + 0.005, now + safeHold);
      const holdEnd = Math.min(now + DUCK_MAX_HOLD_SEC, uncappedHoldEnd);
      const param = this.duckGain.gain;
      const currentVal =
        typeof param.value === 'number' && Number.isFinite(param.value)
          ? Math.min(1.0, Math.max(BGM_DUCK_GAIN, param.value))
          : 1.0;

      param.cancelScheduledValues(now);
      param.setValueAtTime(currentVal, now);
      param.linearRampToValueAtTime(level, attackEnd);
      param.setValueAtTime(level, holdEnd);
      param.linearRampToValueAtTime(1.0, holdEnd + DUCK_RELEASE_SEC);
      this.duckHoldUntilSec = holdEnd;
    } catch {
      // Never throw on closed or hostile AudioContext
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.stop();
    this.theme.reset();
    this.duckHoldUntilSec = 0;
  }

  private tick(): void {
    if (this.disposed || this.phase === 'paused' || this.timerId === null) {
      return;
    }
    if (isContextClosed(this.ctx)) {
      this.stop();
      return;
    }

    try {
      const now = safeCurrentTime(this.ctx);
      // Layer 3 anti-burst guard: if browser throttled timers while backgrounded,
      // resync cleanly instead of bursting missed steps.
      if (!Number.isFinite(this.nextNoteTime) || this.nextNoteTime < now - 0.15) {
        this.nextNoteTime = now + 0.02;
      }

      let stepsScheduled = 0;
      const horizon = now + BGM_SCHEDULE_AHEAD_SEC;

      while (this.nextNoteTime < horizon && stepsScheduled < BGM_MAX_STEPS_PER_TICK) {
        const record = this.record;
        if (!record && this.phase !== 'menu') {
          // Return from the jukebox on its last beat. No second beat track
          // under a recording, including during rush hour or async decode.
          if (!this.theme.replacesScore) this.syncTheme();
          if (this.theme.replacesScore) return;
        }
        const beatSec = 60 / (record?.bpm ?? this.getCurrentBpm());
        const stepTime = Math.max(now, this.nextNoteTime);
        const step = record ? this.recordStep : this.currentStep;
        const swing = record?.swing ?? BGM_SWING_RATIO;
        this.nextNoteTime += beatSec * (step % 2 ? 1 - swing : swing);
        stepsScheduled += 1;

        if (record) {
          if (++this.recordStep === record.melody.length) this.record = null;
          playRecordStep(this.ctx, this.duckGain, record, step, stepTime);
        } else {
          this.currentStep = (step + 1) % TOTAL_STEPS;
          this.scheduleStep(step, stepTime, beatSec);
        }
      }
    } catch {
      // Never allow transient Web Audio errors to escape setInterval
    }
  }

  private scheduleStep(stepIndex: number, time: number, beatSec: number): void {
    const barIndex = Math.floor(stepIndex / STEPS_PER_BAR);
    const barStep = stepIndex % STEPS_PER_BAR;
    const tiki = this.venue === 'lagoon_luau';
    const space = this.venue === 'moonbase_malt';
    const rush = this.phase === 'rush';
    const isMenu = this.phase === 'menu';
    // Keep the bass and swing clock intact. Bring in the stronger ride,
    // answering notes and brush accents over a bar, then ease them out.
    this.rushMix = isMenu ? 0 : Math.min(1, Math.max(0, this.rushMix + (rush ? .125 : -.125)));
    const energy = this.rushMix;

    // 1. Walking upright bass on every quarter-note beat (even eighth-note steps)
    if (barStep % 2 === 0) {
      const beatInBar = barStep / 2;
      const bassFreq = WALKING_BASS_BARS[barIndex][beatInBar];
      this.scheduleBassNote(bassFreq, time, beatSec * 0.8);
    }

    // 2. Classic jazz swung ride cymbal ("spang-a-lang")
    if (RIDE_STEPS.has(barStep)) {
      const isEven = barStep % 2 === 0;
      this.schedulePercussionHit(
        time,
        tiki && !isMenu ? 5100 : space && !isMenu ? 7900 : 7200,
        isEven ? 0.045 : 0.030,
        isMenu ? .028 : .041 + energy * .011,
        (stepIndex * 0.07) % 0.85,
      );
    }

    // 3. Brushed snare backbeat on beats 2 & 4 (gentle lounge omits snare in 'menu')
    if (!isMenu && SNARE_STEPS.has(barStep)) {
      this.schedulePercussionHit(time, 2400, 0.070, .064 + .011 * energy, (stepIndex * 0.13) % 0.85);
    }

    // 4. Vibraphone / electric piano comping chords (C6 - Am7 - Dm7 - G7)
    const chord = CHORD_VOICINGS[barIndex % CHORD_VOICINGS.length];
    if (isMenu) {
      if (MENU_COMP_STEPS.has(barStep)) {
        // Softer lounge triad (root, 3rd, 6th/7th)
        const loungeNotes = [chord[0], chord[1], chord[3]] as const;
        for (const freq of loungeNotes) {
          this.scheduleCompTone(freq, time, 0.24, 0.042);
        }
      }
    } else {
      // Small answering phrases share the walking bass changes and swing clock.
      // Tiki uses a double mallet attack, space lets arpeggios ring into each other.
      const spur = this.venue === 'rusty_spur';
      const alpine = this.venue === 'frostbite';
      const studio = this.venue === 'hollywood';
      const tones = spur ? [0,-1,2,1,-1,2,3,-1]
        : alpine ? [3,-1,-1,2,1,-1,0,-1]
        : studio ? [-1,1,3,-1,2,1,-1,0]
        : tiki ? [2,-1,-1,1,3,-1,-1,2]
        : space ? [0,2,1,3,2,1,3,2] : [-1,2,-1,3,-1,-1,1,-1];
      const note = tones[barStep];
      const answer = spur || alpine || studio || space || barIndex % 2 === 1 || tiki ? 1 : energy;
      if (note !== -1 && answer > 0) {
        const hz = chord[note] * (space && barStep % 2 === 0 ? 1 : 2);
        if (spur) this.scheduleCompTone(hz / 2, time, .16, .054, 'triangle');
        else if (alpine) this.scheduleCompTone(hz, time, .56, .041, 'sine');
        else if (studio) this.scheduleCompTone(hz / 2, time, .38, .052, 'triangle');
        else this.scheduleCompTone(hz, time, space ? .49 : tiki ? .17 : .29, (space ? .037 : .059) * answer, 'sine');
        if (tiki) this.scheduleCompTone(hz * 2.97, time + .008, .061, .019, 'sine');
        if (space && barStep % 2) this.scheduleCompTone(hz / 2, time + beatSec * .62, .34, .019, 'sine');
      }
      if (energy && (barStep === 3 || barStep === 7)) {
        this.schedulePercussionHit(time, 1250, .047, .043 * energy, .26);
      }
      const compPattern = barIndex < 4 ? COMP_STEPS_FIRST_HALF : COMP_STEPS_SECOND_HALF;
      if (compPattern.has(barStep)) {
        for (const [i,freq] of chord.entries()) {
          this.scheduleCompTone(freq, time + i * (tiki ? .013 : .004), tiki ? .18 : .32, .041);
        }
      }
    }
  }

  private scheduleBassNote(freqHz: number, startTime: number, durationSec: number): void {
    const nodes: AudioNode[] = [];
    let osc: OscillatorNode | null = null;
    let oscStarted = false;

    try {
      osc = this.ctx.createOscillator();
      nodes.push(osc);
      const filter = this.ctx.createBiquadFilter();
      nodes.push(filter);
      const gain = this.ctx.createGain();
      nodes.push(gain);

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(clampFreq(freqHz), startTime);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(400, startTime);
      filter.Q.setValueAtTime(1.2, startTime);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.duckGain);

      const stopTime = scheduleADEnvelope(
        gain.gain,
        startTime,
        0.008,
        startTime + Math.max(0.06, durationSec),
        0.22,
      );

      bindAutoDisconnect(osc, nodes);
      osc.start(startTime);
      oscStarted = true;
      osc.stop(stopTime);
    } catch {
      if (osc) {
        osc.onended = null;
        if (oscStarted) {
          try {
            osc.stop(startTime);
          } catch {
            // Ignore stop error during rollback
          }
        }
      }
      disconnectNodes(nodes);
    }
  }

  private schedulePercussionHit(
    startTime: number,
    hpfFreqHz: number,
    durationSec: number,
    peakGain: number,
    bufferOffsetSec: number,
  ): void {
    const nodes: AudioNode[] = [];
    let src: AudioBufferSourceNode | null = null;
    let srcStarted = false;

    try {
      const buffer = getCachedNoiseBuffer(this.ctx);
      src = this.ctx.createBufferSource();
      nodes.push(src);
      const filter = this.ctx.createBiquadFilter();
      nodes.push(filter);
      const gain = this.ctx.createGain();
      nodes.push(gain);

      src.buffer = buffer;
      src.loop = true;

      filter.type = 'highpass';
      filter.frequency.setValueAtTime(clampFreq(hpfFreqHz), startTime);
      filter.Q.setValueAtTime(0.8, startTime);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.duckGain);

      const stopTime = scheduleADEnvelope(
        gain.gain,
        startTime,
        0.003,
        startTime + durationSec,
        peakGain,
      );

      bindAutoDisconnect(src, nodes);
      const safeOffset = computeSafeBufferOffset(buffer, bufferOffsetSec);
      src.start(startTime, safeOffset);
      srcStarted = true;
      src.stop(stopTime);
    } catch {
      if (src) {
        src.onended = null;
        if (srcStarted) {
          try {
            src.stop(startTime);
          } catch {
            // Ignore stop error during rollback
          }
        }
      }
      disconnectNodes(nodes);
    }
  }

  private scheduleCompTone(
    freqHz: number,
    startTime: number,
    durationSec: number,
    peakGain: number,
    wave: OscillatorType = 'triangle',
  ): void {
    const nodes: AudioNode[] = [];
    let osc: OscillatorNode | null = null;
    let oscStarted = false;

    try {
      osc = this.ctx.createOscillator();
      nodes.push(osc);
      const filter = this.ctx.createBiquadFilter();
      nodes.push(filter);
      const gain = this.ctx.createGain();
      nodes.push(gain);

      osc.type = wave;
      osc.frequency.setValueAtTime(clampFreq(freqHz), startTime);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2200, startTime);
      filter.Q.setValueAtTime(0.7, startTime);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.duckGain);

      const stopTime = scheduleADEnvelope(
        gain.gain,
        startTime,
        0.010,
        startTime + durationSec,
        peakGain,
      );

      bindAutoDisconnect(osc, nodes);
      osc.start(startTime);
      oscStarted = true;
      osc.stop(stopTime);
    } catch {
      if (osc) {
        osc.onended = null;
        if (oscStarted) {
          try {
            osc.stop(startTime);
          } catch {
            // Ignore stop error during rollback
          }
        }
      }
      disconnectNodes(nodes);
    }
  }
}
