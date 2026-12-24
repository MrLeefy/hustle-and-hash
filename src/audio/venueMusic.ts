import type { VenueId } from '../types';

// Separate lazy chunks keep the recordings out of the input/startup bundle.
// Vite includes all three chunks in the service worker's offline precache.
const recordings = {
  velvet: () => import('./themes/velvet-booth.mp3?inline'),
  driftwood: () => import('./themes/driftwood.mp3?inline'),
  orbit: () => import('./themes/snow-orbit.mp3?inline'),
};
type Theme = keyof typeof recordings;

export const VENUE_THEMES: Record<VenueId, Theme> = {
  hustle_hash: 'velvet', hollywood: 'velvet',
  lagoon_luau: 'driftwood', rusty_spur: 'driftwood',
  moonbase_malt: 'orbit', frostbite: 'orbit',
};

async function decode(ctx: AudioContext, theme: Theme): Promise<AudioBuffer> {
  const { default: uri } = await recordings[theme]();
  const raw = atob(uri.slice(uri.indexOf(',') + 1));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return ctx.decodeAudioData(bytes.buffer);
}

/** Keep one decoded recording. Pause, mute and jukebox breaks retain its position. */
export class VenueMusic {
  private track?: { theme: Theme; buffer?: AudioBuffer; failed?: boolean };
  private playing?: { source: AudioBufferSourceNode; level: GainNode; started: number };
  private offset = 0;
  private wanted = false;

  constructor(private readonly ctx: AudioContext, private readonly bus: GainNode) {}

  get replacesScore(): boolean {
    return this.wanted && !!this.track && !this.track.failed;
  }

  play(venue: VenueId): void {
    if (typeof this.ctx.decodeAudioData !== 'function') return;
    const theme = VENUE_THEMES[venue];
    if (this.track?.theme !== theme) {
      this.reset();
      const track: NonNullable<typeof this.track> = { theme };
      this.track = track;
      void decode(this.ctx, theme).then(buffer => {
        // An old decode may finish after a map change or disposal.
        if (track !== this.track) return;
        if (!buffer?.duration) { track.failed = true; return; }
        track.buffer = buffer;
        this.start();
      }).catch(() => { track.failed = true; });
    }
    this.wanted = true;
    this.start();
  }

  private start(): void {
    const track = this.track;
    if (!this.wanted || this.playing || !track?.buffer || this.ctx.state === 'closed') return;
    let source: AudioBufferSourceNode | undefined;
    let level: GainNode | undefined;
    try {
      const now = this.ctx.currentTime;
      source = this.ctx.createBufferSource();
      source.buffer = track.buffer;
      source.loop = true;
      level = this.ctx.createGain();
      level.gain.setValueAtTime(0, now);
      level.gain.linearRampToValueAtTime(.52, now + .32);
      source.connect(level);
      level.connect(this.bus);
      source.onended = () => { source?.disconnect(); level?.disconnect(); };
      source.start(now, this.offset);
      this.playing = { source, level, started: now };
    } catch {
      track.failed = true;
      source?.disconnect();
      level?.disconnect();
    }
  }

  pause(): void {
    this.wanted = false;
    if (!this.playing) return;
    const { source, level, started } = this.playing;
    this.playing = undefined;
    try {
      const now = this.ctx.currentTime;
      this.offset = (this.offset + Math.max(0, now - started)) % source.buffer!.duration;
      const volume = level.gain.value;
      level.gain.cancelScheduledValues(now);
      level.gain.setValueAtTime(volume, now);
      level.gain.linearRampToValueAtTime(0, now + .05);
      source.stop(now + .05);
    } catch {
      source.disconnect();
      level.disconnect();
    }
  }

  reset(): void {
    this.pause();
    this.track = undefined;
    this.offset = 0;
  }
}
