import { expect, test } from '@playwright/test';
import { DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES } from '../../src/data';
import { buildVenueObstacles, createInitialState, dispatchAction, stepSimulation } from '../../src/engine';
import { SHIFT_KEY } from '../../src/storage/shiftCheckpoint';
import {
  RICH_SHOP_PATCH, assertZeroRuntimeErrors, attachTelemetry, seedProfile, tapOrClickBound,
  waitForEntityBound, waitForSnapshot,
} from './helpers/dinerDriver';

for (const end of ['top', 'bottom'] as const) {
  test(`Shift 7 coffee leaves Dizzy's hand only at the ${end} of booth 2 @movement`, async ({page}, info) => {
    const errors = attachTelemetry(page);
    let state = stepSimulation(createInitialState({
      levelId: 'hustle_hash_7', seed: 1005, upgrades: { ...DEFAULT_VENUE_UPGRADES },
      decor: { ...DEFAULT_VENUE_DECOR.hustle_hash }, activeBoosts: [], equippedHat: 'none',
    }), 6);
    const tableId = 'table_2';
    state = stepSimulation(dispatchAction(state, {
      type: 'SEAT_PARTY', partyId: state.waitingQueueIds[0], tableId,
    }), 5);
    const booth = buildVenueObstacles(state)[1];
    const y = end === 'top' ? booth.y1 : booth.y2;
    state.waitress.pos = { x: booth.x2, y };
    state.waitress.hands.push({kind: 'COFFEE_CUP'});
    await seedProfile(page, RICH_SHOP_PATCH);
    await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [SHIFT_KEY, JSON.stringify({state})]);
    await page.reload();
    await page.getByTestId('btn-continue-shift').click();
    const target = await waitForEntityBound(page, 'table', tableId);
    await tapOrClickBound(page, target, info);
    const served = await waitForSnapshot(page, s => !s.waitress.hands.length, 5000);
    expect(served.waitress.pos).toEqual({ x: state.tables[1].pos.x, y });
    expect(served.waitress.facing).toBe(end === 'top' ? 'down' : 'up');
    assertZeroRuntimeErrors(errors);
  });
}
