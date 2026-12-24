import { expect, test } from '@playwright/test';
import { DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES } from '../../src/data';
import { createInitialState, dispatchAction, stepSimulation } from '../../src/engine';
import { SHIFT_KEY } from '../../src/storage/shiftCheckpoint';
import {
  assertZeroRuntimeErrors, attachTelemetry, RICH_SHOP_PATCH, seedProfile, waitForSnapshot,
} from './helpers/dinerDriver';

test('Bram rings the bundled bell in one quick pair when an order becomes available offline @audio', async ({ page, context }) => {
  const errors = attachTelemetry(page);
  // Observe actual Web Audio playback, leaving the browser's decoder in place.
  await page.addInitScript(() => {
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      start.apply(this, args);
      if (this.buffer && Math.abs(this.buffer.duration - 2.102) < .05) {
        // Count separate strikes in the decoded clip, independent of the
        // device sample rate. Ignore the ringing tail of each strike.
        const samples = this.buffer.getChannelData(0);
        const rate = this.buffer.sampleRate;
        let peak = 0;
        for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
        const strikes: number[] = [];
        let lastLoud = -Infinity;
        for (let i = 0; i < samples.length; i++) {
          if (Math.abs(samples[i]) <= peak * .6) continue;
          if (i - lastLoud > rate * .08) strikes.push(1000 * i / rate);
          lastLoud = i;
        }
        performance.mark('order-bell', { detail: strikes });
      }
    };
  });
  let state = stepSimulation(createInitialState({
    levelId: 'hustle_hash_4', seed: 1005, upgrades: { ...DEFAULT_VENUE_UPGRADES },
    decor: { ...DEFAULT_VENUE_DECOR.hustle_hash }, activeBoosts: [], equippedHat: 'none',
  }), 6);
  const tableId = 'table_1';
  const partyId = state.waitingQueueIds[0];
  state = stepSimulation(dispatchAction(state, { type: 'SEAT_PARTY', partyId, tableId }), 5);
  const guest = state.parties.find(p => p.id === partyId)!;
  guest.state = 'WAITING_FOR_FOOD';
  guest.stateTimer = 0;
  state.kitchen.orderWheel.push({
    id: 'meal', tableId, tableNumber: 1, partyId, dishId: 'gs_cheeseburger', placedAtSec: state.elapsedSec,
  });
  state = stepSimulation(state, .1);
  const stove = state.kitchen.stoveSlots[0];
  stove.cookElapsed = stove.cookDuration - 1.5;
  await seedProfile(page, { ...RICH_SHOP_PATCH, settings: { bgmMuted: true, sfxMuted: false } });
  await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [SHIFT_KEY, JSON.stringify({state})]);
  await page.goto('/?forcepwa');
  await page.getByTestId('btn-install-dismiss').click();
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
  await context.setOffline(true);
  await page.reload();
  await page.getByTestId('btn-continue-shift').click();
  const rings = () => page.evaluate(() => performance.getEntriesByName('order-bell').length);
  await waitForSnapshot(page, s => s.kitchen.stoveSlots[0].status === 'cooking');
  expect(await rings()).toBe(0);
  await waitForSnapshot(page, s => s.kitchen.passSlots.some(p => p.tableId === tableId));
  expect(await rings()).toBe(1);
  const strikes = await page.evaluate(() =>
    (performance.getEntriesByName('order-bell')[0] as PerformanceMark).detail as number[]);
  expect(strikes).toHaveLength(2);
  expect(strikes[1] - strikes[0]).toBeGreaterThan(170);
  expect(strikes[1] - strikes[0]).toBeLessThan(205);
  await waitForSnapshot(page, s => s.elapsedSec > state.elapsedSec + 3.5);
  expect(await rings()).toBe(1);
  assertZeroRuntimeErrors(errors);
});
