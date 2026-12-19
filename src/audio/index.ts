// Public barrel for the procedural Web Audio API engine (M4).

import type { AudioController } from '../types/audio';
import { createAudioController } from './soundEngine';

export type { AudioController, BgmPhase, PlaySfxOptions, SoundEffectId } from '../types/audio';
export type { SoundEngineOptions } from './soundEngine';

export {
  DEFAULT_AUDIO_BGM_VOLUME,
  DEFAULT_AUDIO_SFX_VOLUME,
  SoundEngine,
  createAudioController,
} from './soundEngine';

export {
  ALL_SOUND_EFFECT_IDS,
  EPSILON_GAIN,
  MAX_COMBO_STEP,
  MAX_FREQ_HZ,
  MAX_LFO_RATE_HZ,
  MAX_SAMPLE_RATE_HZ,
  MIN_FREQ_HZ,
  MIN_LFO_RATE_HZ,
  MIN_SAMPLE_RATE_HZ,
  SFX_COOLDOWNS_MS,
  bindAutoDisconnect,
  clampFreq,
  clampGain,
  clampLfoRate,
  computeSafeBufferOffset,
  disconnectNodes,
  getCachedNoiseBuffer,
  safeCurrentTime,
  sanitizeComboStep,
  sanitizeVolumeScale,
  scheduleADEnvelope,
  semitoneMultiplier,
  synthesizeSfx,
} from './sfx';

export {
  BGM_DUCK_GAIN,
  BGM_INITIAL_START_OFFSET_SEC,
  BGM_LOOKAHEAD_INTERVAL_MS,
  BGM_MAX_STEPS_PER_TICK,
  BGM_NORMAL_BPM,
  BGM_RUSH_BPM,
  BGM_SCHEDULE_AHEAD_SEC,
  BGM_SWING_RATIO,
  SwingBgmSequencer,
  isValidBgmPhase,
} from './music';

let sharedController: AudioController | null = null;

/** Lazy singleton convenience helper for UI layers (safe in headless/Node environments). */
export function getAudioController(): AudioController {
  if (!sharedController) {
    sharedController = createAudioController();
  }
  return sharedController;
}
