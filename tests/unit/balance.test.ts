import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkCurve, checkUnique, featureOf, targetPressure, type Place } from '../../scripts/balance/curve';
import { kitFor } from '../../scripts/balance/kit';
import { EXTREME_LEVELS, finishShifts, LEVELS, starGoals, UPGRADE_LIST, VENUE_LIST } from '../../src/data';
import { extraShifts } from '../../src/data/chapters';
import type { ShiftPlan } from '../../src/data/roadTrip';
import type { VenueConfig, VenueId } from '../../src/types';

const real: Place[] = VENUE_LIST.map(venue => ({ venue, levels: LEVELS.filter(l => l.venueId === venue.id) }));

describe('every location in the game', () => {
  it('sits on the curve, a small step above the one before', () => expect(checkCurve(real)).toEqual([]));
  it('is different from the others', () => expect(checkUnique(real)).toEqual([]));

  it('asks for star goals in order, on Story and Hard', () => {
    for (const level of [...LEVELS, ...EXTREME_LEVELS]) {
      for (const kit of ['none', 'full'] as const) {
        const [one, two, three] = starGoals(level, kitFor(kit, level.venueId, 0, 1).upgrades);
        expect(one, level.id).toBeGreaterThan(0);
        expect(two, level.id).toBeGreaterThan(one);
        expect(three, level.id).toBeGreaterThan(two);
      }
    }
  });
});

it('keeps rising for locations that do not exist yet, then levels off', () => {
  for (const shift of [5, 15, 30]) {
    for (let order = 1; order <= 8; order++) {
      const step = targetPressure(order, shift) / targetPressure(order - 1, shift);
      expect(step).toBeGreaterThan(1);
      expect(step).toBeLessThan(1.08);
    }
    expect(targetPressure(20, shift)).toBe(targetPressure(8, shift));
  }
});

// A made-up seventh location, built by the same code as the real ones.
const SKYLINE = 'skyline' as VenueId;
const skyline: VenueConfig = { ...VENUE_LIST[5], id: SKYLINE, name: 'Skyline Supper Club', orderIndex: 6 };
const plan: ShiftPlan[] = [
  ['Doors Open', 'serve', 6, 'PTBGFTPBOPT'], ['Penthouse Pair', 'match', 3, 'PTBPFTPJTB'], ['Glass Elevator', 'serve', 7, 'TPBOFPTBGPT'],
  ['Rooftop Roast', 'coffee', 4, 'FPBTFGPFTBT'], ['Skyline Critic', 'vip', 1, 'PFVBTGPTFOP'], ['Window Washers', 'tidy', 3, 'TBGPFOTBPTA'],
  ['Cloud Nine', 'special', 3, 'GPTBNFPTBMP'], ['Two by Two', 'chain', 2, 'GGTTPPBBFFTT'], ['Smooth Evening', 'perfect', 0, 'PTGBPTFBPGT'],
  ['Return of the Critic', 'vip', 1, 'TFVPBGTPFAP'],
  ['High Society', 'coffee', 5, 'BPFTGFPBTFA'], ['City Lights', 'match', 3, 'GTBPTFGPBTJ'], ['Top Floor', 'serve', 9, 'OTBPGFBTPMB'],
  ['Cocktail Cherries', 'special', 4, 'TGPBMTFBPTN'], ['Gala Night', 'vip', 2, 'GFVPBTJPFTB'], ['Helipad', 'serve', 9, 'BTPGFBTPOBT'],
  ['Express Lift', 'chain', 3, 'TTTPPPGGGBBBF'], ['Clean Windows', 'tidy', 4, 'BGTPFBTNPBTJ'], ['Night Owls', 'coffee', 6, 'FTBFPGBFTPFB'],
  ['Critics Row', 'vip', 2, 'BFVTPGBTFPJB'], ['Quiet Table', 'perfect', 0, 'TPBGTFPBTPGB'], ['Black Tie', 'serve', 10, 'GBTPFBTGPOBT'],
  ['Sugar Skyline', 'special', 5, 'PMTBGPTFBNTP'], ['Matching Bow Ties', 'match', 4, 'TPBGTPBFTPBGT'], ['Skyscraper Social', 'serve', 11, 'BTGPFBTPJBGT'],
  ['Spotless', 'tidy', 4, 'GTBPJFTBPATB'], ['Midnight Mocha', 'coffee', 7, 'FBTPFGTBFPTFB'], ['Encore Elevator', 'chain', 3, 'GGGTTTPPPBBBF'],
  ['Neon Tuxedos', 'match', 4, 'TBPGTBPFTGPBT'], ['Top of the World', 'vip', 2, 'BFVGTPBFTPJBT'],
];

describe('a made-up seventh location', () => {
  beforeAll(() => UPGRADE_LIST.forEach(u => (u.availableVenues as VenueId[]).push(SKYLINE)));
  afterAll(() => UPGRADE_LIST.forEach(u => (u.availableVenues as VenueId[]).pop()));

  const build = (gap = 1, shifts = plan, feature = 'lift'): Place => ({
    venue: skyline, feature,
    // The first draft came out 7% too easy from shift 11, and the check said so. This is the fix.
    // `gap` then stretches or squeezes the whole evening.
    levels: finishShifts(skyline, extraShifts(skyline, 'vip_lola', shifts).map(l => {
      const by = gap * (l.shiftNumber > 10 ? .93 : 1);
      return { ...l, shiftDurationSec: l.shiftDurationSec * by, waves: l.waves.map(w => ({ ...w, delaySec: w.delaySec * by })) };
    })),
  });
  const problems = (place: Place) => [...checkCurve([...real, place]), ...checkUnique([...real, place])];

  it('passes when it is sensible', () => {
    const place = build();
    expect(place.levels).toHaveLength(30);
    expect(problems(place)).toEqual([]);
  });

  it('fails when it is too easy, and says what to change', () => {
    const found = problems(build(1.4)).join('\n');
    expect(found).toMatch(/Skyline Supper Club: shifts 11 and up are \d+% too easy\. Multiply its second number in LOCATION_PATIENCE/);
    expect(found).toMatch(/easier than at Hollywood/);
  });

  it('fails when it is too hard, and says what to change', () => {
    const found = problems(build(.7)).join('\n');
    expect(found).toMatch(/too hard\. Multiply its second number/);
    expect(found).toMatch(/harder than at Hollywood.*most allowed/);
  });

  it('fails for a single shift that stands out', () => {
    const place = build();
    const levels = place.levels.map(l => l.shiftNumber === 21 ? { ...l, shiftDurationSec: l.shiftDurationSec * .5 } : l);
    expect(problems({ ...place, levels }).join('\n')).toMatch(/skyline_21 "Quiet Table" is \d+% harder than its place on the curve\. Take out a guest/);
  });

  it('fails when it copies a shift, a location or a feature', () => {
    const copied = plan.map((row, i): ShiftPlan => i === 12 ? ['Late Supper', ...plan[2].slice(1)] as unknown as ShiftPlan : row);
    expect(problems(build(1, copied)).join('\n')).toMatch(/skyline_13 is a copy of skyline_3/);
    const hollywood = { ...skyline, id: 'hollywood' as VenueId };
    const twin: Place = { venue: hollywood, levels: real[5].levels, feature: featureOf(hollywood) };
    const found = checkUnique([...real, twin]).join('\n');
    expect(found).toMatch(/shares its feature \(spotlight\)/);
    expect(found).toMatch(/30 shifts have the same kind of goal/);
    expect(found).toMatch(/has the same name as/);
  });

  it('fails when nothing can be bought there', () => {
    const cold: Place = { ...build(), venue: { ...skyline, id: 'nowhere' as VenueId } };
    expect(checkCurve([...real, cold]).join('\n')).toMatch(/Add 'nowhere' to availableVenues/);
  });
});
