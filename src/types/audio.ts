import type { VenueId } from './entities';
// Wave-0 Frozen Contract — Layer 3 (imports from ./game only, 100% pure types).

import type { GameEvent } from './game';

/**
 * Exact 18 procedural Web Audio SFX cues (PROJECT.md F-17).
 * Note: UI button taps reuse 'seat_pop'; shop purchases reuse 'cash_register'.
 */
export type SoundEffectId =
  | 'door_chime'
  | 'seat_pop'
  | 'order_scribble'
  | 'order_wheel_ding'
  | 'kitchen_sizzle'
  | 'cook_ready_bell'
  | 'dish_serve_clink'
  | 'eat_happy_chime'
  | 'cash_register'
  | 'bus_tub_clatter'
  | 'combo_fanfare'
  | 'color_chain_pop'
  | 'coffee_pour'
  | 'podium_soothe'
  | 'jukebox_riff'
  | 'angry_steam_buzz'
  | 'walkout_trombone'
  | 'star_unlock';

export type BgmPhase = 'menu' | 'playing' | 'rush' | 'paused';

export interface PlaySfxOptions {
  /** Ascending pitch transpose step (1..5+) for combo_fanfare / color_chain_pop. */
  comboStep?: number;
  /** Optional 0..1 per-trigger attenuation factor. */
  volumeScale?: number;
}

export interface AudioController {
  unlock(): void;
  playFootfall?(right: boolean, skating: boolean): void;
  playSfx(cue: SoundEffectId, opts?: PlaySfxOptions): void;
  setSfxMuted(muted: boolean): void;
  setBgmMuted(muted: boolean): void;
  setSfxVolume(volume: number): void;
  setBgmVolume(volume: number): void;
  setVenue?(venueId: VenueId): void;
  setBgmContext(phase: BgmPhase): void;
  handleGameEvents(events: readonly GameEvent[]): void;
  suspend(): void;
  resume(): void;
  isSfxMuted(): boolean;
  isBgmMuted(): boolean;
  getBgmContext(): BgmPhase;
  dispose(): void;
}
