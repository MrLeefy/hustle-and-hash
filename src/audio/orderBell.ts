// Vite embeds Bram's double strike in the app bundle, including offline
// installs. Decoding starts once when the player unlocks Web Audio.
import recording from './order-up.mp3?inline';

const bells = new WeakMap<AudioContext, AudioBuffer>();

export async function prepareOrderBell(ctx: AudioContext): Promise<void> {
  if (typeof ctx.decodeAudioData !== 'function') return;
  try {
    const encoded = recording.slice(recording.indexOf(',') + 1);
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const bell = await ctx.decodeAudioData(bytes.buffer);
    if (ctx.state !== 'closed' && bell.duration > 0) bells.set(ctx, bell);
  } catch {
    // The original bell stays available on WebViews without a compatible decoder.
  }
}

export function orderBellFor(ctx: AudioContext): AudioBuffer | undefined {
  return bells.get(ctx);
}
