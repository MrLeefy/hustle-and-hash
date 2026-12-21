import { scheduleNoiseBurst, scheduleToneVoice } from './sfx';

// Root bass and a close three-note voicing for the rhythm section, in MIDI notes.
const chords = {
  C: [36, 52, 55, 60], A: [45, 52, 55, 60], F: [41, 53, 57, 60],
  D: [38, 53, 57, 60], G: [43, 53, 55, 59], E: [40, 52, 55, 59],
} as const;

type Voice = 'whistle' | 'vibes' | 'piano' | 'marimba';
type Chord = keyof typeof chords;
export type JukeboxSong = {
  title: string;
  voice: Voice;
  bpm: number;
  transpose: number;
  swing: number;
  changes: readonly Chord[];
  melody: string;
};

// One chord per two beats. C–B start at middle C, c–g an octave up.
// Eight symbols per bar. A dash ties the previous note, a dot leaves a rest.
const notes: Record<string, number> = {
  C: 60, D: 62, E: 64, F: 65, G: 67, A: 69, B: 71,
  c: 72, d: 74, e: 76, f: 77, g: 79,
};

const scale = Object.values(notes);

function song(title: string, voice: Voice, bpm: number, transpose: number, swing: number,
  changes: readonly Chord[], bars: [string, string, string, string]): JukeboxSong {
  return { title, voice, bpm, transpose, swing, changes, melody: bars.join('') };
}

const soda = ['C', 'C', 'F', 'F', 'D', 'G', 'C', 'C'] as const;
const hops = ['C', 'A', 'D', 'G', 'E', 'A', 'G', 'C'] as const;
const honey = ['F', 'F', 'C', 'A', 'D', 'G', 'C', 'C'] as const;
const beach = ['C', 'G', 'A', 'E', 'F', 'D', 'G', 'C'] as const;
const stars = ['A', 'A', 'F', 'C', 'D', 'G', 'C', 'C'] as const;
const jump = ['C', 'F', 'C', 'G', 'A', 'D', 'G', 'C'] as const;

export const JUKEBOX_SONGS: readonly JukeboxSong[] = [
  song('Cherry on Top', 'whistle', 122, 0, .61, soda,
    ['EG.GA-c-', 'A.c-dcA-', 'F.A.G-DB', 'c--.G.c-']),
  song('Double Scoop', 'piano', 128, 3, .63, hops,
    ['G.E.GAce', 'd.A.B-G.', 'G.E.A-ce', 'd-B.c---']),
  song('Peach Fizz', 'marimba', 118, 2, .53, honey,
    ['A.cA.F.A', 'G-EC.A-G', 'FA.d.BG.', 'EGc-.c--']),
  song('Button Moon', 'vibes', 106, -2, .54, stars,
    ['e--.c.A.', 'A-c.Ge--', 'd-A.B-d.', 'c--.G-E-']),
  song('Sundae Shoes', 'piano', 130, -2, .64, jump,
    ['GAG.EF.A', 'G-E.DGB.', 'cAc.d-A.', 'B.G.c---']),
  song('Pocket Ukulele', 'marimba', 114, 5, .50, beach,
    ['E.G.D.GB', 'A.c.BG-E', 'F.A.d.A.', 'G.B.c-G.']),
  song('Blueberry Swing', 'vibes', 112, 2, .60, soda,
    ['c--Ge-dc', 'A--Fc-A.', 'd-.A.GB-', 'c-E.G-c-']),
  song('Skip to the Booth', 'whistle', 126, -3, .60, hops,
    ['.Gce.cA-', 'd-c.B-G.', '.GBe.ecA', 'G-B.c---']),
  song('Sprinkles', 'marimba', 132, 0, .55, jump,
    ['EGc.AcA.', 'cGE.D.BG', 'AcA.F.Ad', 'B.G.EGC-']),
  song('Pink Lemonade', 'whistle', 110, 2, .52, honey,
    ['F-A.c-A.', 'G--E.A-c', 'd-cA.G-B', 'c---.G.E']),
  song('Little Dipper', 'vibes', 116, 0, .51, beach,
    ['e.c.G-d-', 'c-A.B--.', 'A-c.d-FA', 'G-B.c---']),
  song('Velvet Pancakes', 'piano', 120, -3, .62, stars,
    ['A.Ac.e-c', 'A.F.GeG.', 'F.Ad.BdB', 'c-G.E-C.']),
  song('Cinnamon Swirl', 'piano', 124, 2, .59, soda,
    ['CEG.e-cG', 'FAc.f-cA', 'd-cA.B-G', 'EG.c--.C']),
  song('Sun Hat', 'marimba', 126, -2, .51, hops,
    ['.EGc.A.c', '.FAd.B.d', 'e.B.c-A.', 'G.DBc---']),
  song('Honeysuckle', 'whistle', 108, 0, .58, beach,
    ['G--E.D-B', 'c--A.G-E', 'A-GF.A-d', 'B-G.c---']),
  song('Peppermint Twist', 'vibes', 134, -3, .63, jump,
    ['c.G.A.F.', 'EG.c.B.d', 'e.c.d.A.', 'd-BG.c--']),
  song('Toast for Two', 'piano', 116, 5, .61, honey,
    ['A-.F.A-c', 'G-.E.A-c', 'F-AdG-DB', 'c-G.EGC-']),
  song('Shooting Sugar', 'marimba', 124, 3, .53, stars,
    ['A.c.e-Ac', 'F.A.c-GE', 'd.Ad.B.G', 'c.cGE-C-']),
  song('Honeybee Hop', 'whistle', 132, -2, .63, jump,
    ['E.G.Ac-A', 'E.G.Bd-B', 'A.c.df-d', 'G.B.c---']),
  song('Vanilla Skies', 'vibes', 108, 3, .57, hops,
    ['e--dc-A.', 'F-A.G--B', 'e--Bc-A.', 'd-B.c-G-']),
  song('Boardwalk Bop', 'marimba', 120, 0, .50, soda,
    ['G.GE.c.G', 'A.AF.c.A', 'F.dAG.Bd', 'cGE.C---']),
  song('Comet Club', 'piano', 126, 0, .55, beach,
    ['c.Ed.B.G', 'A.ce.BG.', 'F.cAd.AF', 'DB.Gc---']),
  song('Daisy Chain', 'vibes', 118, -2, .60, honey,
    ['c.A.F.A-', 'e.G.c.A-', 'd.F.AB.d', 'c--.EGc-']),
  song('Sweet Dreams', 'whistle', 104, -3, .55, stars,
    ['Ac--.e-c', 'A-.Gc--E', 'F-A.G--B', 'c----.G.']),
];

export class JukeboxDeck {
  private remaining: JukeboxSong[] = [];
  private last?: JukeboxSong;

  next(): JukeboxSong {
    if (!this.remaining.length) {
      this.remaining = [...JUKEBOX_SONGS];
      for (let i = this.remaining.length - 1; i > 0; --i) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.remaining[i], this.remaining[j]] = [this.remaining[j], this.remaining[i]];
      }
      const end = this.remaining.length - 1;
      if (this.remaining[end] === this.last) {
        [this.remaining[0], this.remaining[end]] = [this.remaining[end], this.remaining[0]];
      }
    }
    this.last = this.remaining.pop()!;
    return this.last;
  }
}

const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);

function playLead(ctx: AudioContext, bus: AudioNode, track: JukeboxSong, step: number, time: number, beat: number) {
  const pitch = notes[track.melody[step]];
  if (!pitch) return;
  const { melody, swing, voice } = track;
  const frequency = hz(pitch + track.transpose);
  let length = 0;
  for (let i = step; i === step || melody[i] === '-'; ++i) {
    length += beat * (i % 2 ? 1 - swing : swing);
  }
  const accent = step % 4 === 0 ? 1 : step % 2 === 0 ? .93 : .78;
  const whistle = voice === 'whistle';
  const mallet = voice === 'marimba';
  const piano = voice === 'piano';
  const attack = whistle ? .029 : .006;
  // Let the bright partial fade ahead of the fundamental, like a struck tine.
  scheduleToneVoice(ctx, bus, {
    type: piano ? 'triangle' : 'sine',
    freqStart: frequency * (whistle ? .97 : 1),
    freqEnd: frequency, freqRampEnd: time + .048,
    startTime: time, endTime: time + length + (mallet ? .29 : .46),
    attackSec: attack, holdSec: length * (whistle ? .57 : mallet ? .10 : .26),
    peakGain: accent * (piano ? .212 : whistle ? .141 : mallet ? .219 : .171),
    vibrato: whistle ? { rateHz: 5.4, depthHz: frequency * .004 } : undefined,
  });
  scheduleToneVoice(ctx, bus, {
    type: 'sine', freqStart: frequency * (mallet ? 3.99 : piano ? 2.005 : whistle ? 2 : 3.002),
    startTime: time + .003, endTime: time + (mallet ? .11 : piano ? .27 : whistle ? length : .46),
    attackSec: attack, peakGain: accent * (mallet ? .068 : whistle ? .031 : .044),
  });
  // A quiet, slightly detuned slapback behind the lead. Double the longer
  // notes in thirds at the ends of phrases, like two singers answering.
  const echo = time + (whistle ? .088 : .116);
  scheduleToneVoice(ctx, bus, {
    type: 'sine', freqStart: frequency * 1.003,
    startTime: echo, endTime: echo + length + .54, attackSec: .035,
    peakGain: accent * (mallet ? .048 : .034),
  });
  if (length > beat * .85 && step % 8 >= 4 && pitch >= 67) {
    const lower = scale[scale.indexOf(pitch) - 2];
    scheduleToneVoice(ctx, bus, {
      type: 'sine', freqStart: hz(lower + track.transpose),
      startTime: time + .024, endTime: time + length + .44,
      attackSec: .032, holdSec: length * .25, peakGain: .065,
    });
  }
}

export function playRecordStep(ctx: AudioContext, bus: AudioNode, track: JukeboxSong, step: number, time: number) {
  const beat = 60 / track.bpm;
  const chord = chords[track.changes[Math.floor(step / 4)]];
  const pulse = step % 4;
  const island = track.voice === 'marimba';
  const ending = step >= 28;

  playLead(ctx, bus, track, step, time, beat);
  if (pulse === 0) {
    // Bass pluck and a soft kick on the downbeats.
    scheduleToneVoice(ctx, bus, {
      type: 'triangle', freqStart: hz(chord[0] + track.transpose),
      startTime: time, endTime: time + beat * 1.9, attackSec: .009, holdSec: .046, peakGain: .217,
      filter: { type: 'lowpass', frequency: 530, q: .6 },
    });
    scheduleToneVoice(ctx, bus, {
      type: 'sine', freqStart: hz(chord[0] + track.transpose + 12),
      startTime: time + .008, endTime: time + beat * 1.52, attackSec: .013, peakGain: .088,
    });
    scheduleToneVoice(ctx, bus, {
      type: 'sine', freqStart: 141, freqEnd: 62, freqRampEnd: time + .074,
      startTime: time, endTime: time + .19, attackSec: .004, peakGain: .108,
    });
  }
  if (ending ? pulse === 0 : pulse === (island ? 1 : 2)) {
    for (let i = 1; i <= 3; ++i) {
      scheduleToneVoice(ctx, bus, {
        type: 'triangle', freqStart: hz(chord[i] + track.transpose),
        startTime: time + i * (island ? .014 : .005), endTime: time + (ending ? 1.08 : island ? .44 : .57),
        attackSec: .008, holdSec: ending ? .115 : .046, peakGain: .052,
      });
    }
  }
  if (!ending && pulse !== 0 && (pulse !== 1 || island)) {
    const brush = pulse === 2;
    scheduleNoiseBurst(ctx, bus, {
      startTime: time, endTime: time + (brush ? .15 : .071), attackSec: .003,
      peakGain: brush ? .083 : .043, filterType: 'highpass', freqStart: brush ? 1800 : 6000,
      bufferOffsetSec: (step * .13) % .8,
    });
  }
}
