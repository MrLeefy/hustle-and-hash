import { expect, test } from '@playwright/test';
import {
  assertZeroRuntimeErrors, attachTelemetry, getSnapshot, isSeatReadyInLine, launchLevel,
  readPersistedSave, RICH_SHOP_PATCH, seedProfile, tapSeatParty, waitForSnapshot,
} from './helpers/dinerDriver';

test('Paused diner repaints discarded room and seat layers without advancing the shift @tier6 @canvas-recovery', async ({ page }, info) => {
  const telemetry = attachTelemetry(page);
  if (info.project.name === 'mobile-landscape') await page.setViewportSize({ width: 375, height: 667 });
  await seedProfile(page, RICH_SHOP_PATCH, { seed: 527 });
  await launchLevel(page, 'hustle_hash_2');
  await waitForSnapshot(page, s => s.waitingParties.some(isSeatReadyInLine), 8000);
  await page.getByTestId('btn-pause').click();
  await expect(page.getByTestId('modal-pause')).toBeVisible();
  const before = await getSnapshot(page);
  await page.context().setOffline(true);

  // Discard the pixels of the actual layers composited by the game, keeping
  // their JS objects and dimensions intact, just as after a graphics reset.
  for (const reason of ['visibility', 'context', 'pageshow', 'resume'] as const) {
    const result = await page.getByTestId('game-canvas').evaluate(async (node, reason) => {
      const canvas = node as HTMLCanvasElement;
      const ctx = canvas.getContext('2d')!;
      const layers = new Set<HTMLCanvasElement>();
      const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      const draw = ctx.drawImage;
      ctx.drawImage = new Proxy(draw, {
        apply(target, receiver, args) {
          const layer = args[0];
          if (layer instanceof HTMLCanvasElement && !layer.isConnected) layers.add(layer);
          return Reflect.apply(target, receiver, args);
        },
      });
      try { await frame(); await frame(); } finally { ctx.drawImage = draw; }
      const pixels = () => ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const original = pixels();
      // The room is the largest layer: 1280 wide on its side, narrower and taller upright.
      const [largest] = [...layers].sort((a, b) => b.width * b.height - a.width * a.height);
      const room = largest?.width >= 500 && largest.height >= 600 ? largest : undefined;
      const seats = [...layers].filter(layer => layer.height > layer.width && layer !== room);
      if (reason === 'visibility') {
        Object.defineProperty(document, 'hidden', { configurable: true, value: true });
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
      }
      for (const layer of reason === 'context' ? seats : layers) layer.width = layer.width;
      if (reason === 'visibility') {
        Reflect.deleteProperty(document, 'hidden');
        Reflect.deleteProperty(document, 'visibilityState');
        document.dispatchEvent(new Event('visibilitychange'));
      } else if (reason === 'context') {
        for (const seat of seats) seat.dispatchEvent(new Event('contextrestored'));
      } else if (reason === 'pageshow') {
        window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      } else {
        document.dispatchEvent(new Event('resume'));
      }
      await frame(); await frame();
      const restored = pixels();
      let changed = 0;
      for (let i = 0; i < original.length; i += 4) {
        if (Math.abs(original[i] - restored[i]) > 12 || Math.abs(original[i+1] - restored[i+1]) > 12 ||
            Math.abs(original[i+2] - restored[i+2]) > 12) changed++;
      }
      return { room: !!room, sizes: [...layers].map(l => l.width + 'x' + l.height).join(' '), seats: seats.length, changed: changed / (original.length / 4) };
    }, reason);
    expect(result.room).toBe(true);
    expect(result.seats).toBeGreaterThan(0);
    expect(result.changed, reason).toBeLessThan(.001);
    const after = await getSnapshot(page);
    expect(after.status).toBe('paused');
    expect(after.elapsedSec).toBe(before.elapsedSec);
    expect(after.score).toBe(before.score);
  }
  await page.getByTestId('btn-resume').click();
  await waitForSnapshot(page, s => s.status === 'active' && s.elapsedSec > before.elapsedSec, 3000);
  const canvas = page.getByTestId('game-canvas');
  await canvas.dispatchEvent('contextlost');
  await expect(page.getByTestId('modal-pause')).toBeVisible();
  await canvas.dispatchEvent('contextrestored');
  expect((await getSnapshot(page)).status).toBe('paused');
  await page.getByTestId('btn-resume').click();
  await waitForSnapshot(page, s => s.status === 'active', 3000);
  assertZeroRuntimeErrors(telemetry);
});

test('Offline reopen continues a paid shift twice without charging again @tier6 @recovery', async ({ page, context }) => {
  const telemetry = attachTelemetry(page);
  await page.goto('/?forcepwa');
  await page.getByTestId('btn-install-dismiss').click();
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
  await seedProfile(page, RICH_SHOP_PATCH, { seed: 526 });
  await expect(page.getByTestId('btn-home')).toHaveCount(0);
  await launchLevel(page, 'hustle_hash_5', { boosts: ['carry_four'], speed15x: true });
  const arrived = await waitForSnapshot(page, s => s.waitingParties.some(isSeatReadyInLine), 8000);
  const party = arrived.waitingParties.find(isSeatReadyInLine)!;
  await tapSeatParty(page, party.id, 'table_1');
  await waitForSnapshot(page, s => s.tables[0].partyState === 'READY_TO_ORDER', 12000);
  await page.getByTestId('btn-zoom-in').click();
  await page.getByTestId('btn-pause').click();
  await expect(page.getByTestId('modal-pause')).toBeVisible();
  const before = await getSnapshot(page);
  expect(before.waitress.maxHands).toBe(4);
  expect((await readPersistedSave(page))?.coins).toBe(1110);
  assertZeroRuntimeErrors(telemetry);
  await page.close();

  await context.setOffline(true);
  const reopened = await context.newPage();
  const errors = attachTelemetry(reopened);
  await reopened.goto('/');
  for (let attempt = 0; attempt < 2; attempt++) {
    const resume = reopened.getByTestId('btn-continue-shift');
    await expect(resume).toHaveText('Resume Shift');
    await reopened.waitForTimeout(900);
    await resume.click();
    await expect(reopened.getByTestId('btn-zoom-fit')).toContainText('1.6×');
    const after = await getSnapshot(reopened);
    expect(after.status).toBe('active');
    expect(after.elapsedSec).toBeGreaterThanOrEqual(before.elapsedSec);
    expect(after.elapsedSec).toBeLessThan(before.elapsedSec + 2);
    expect(after.waitress.maxHands).toBe(4);
    expect(after.tables[0].occupiedByPartyId).toBe(party.id);
    expect(after.score).toBe(before.score);
    expect((await readPersistedSave(reopened))?.coins).toBe(1110);
    if (!attempt) await reopened.reload();
  }
  await reopened.getByTestId('btn-pause').click();
  await reopened.getByTestId('btn-restart-shift').click();
  await reopened.getByTestId('btn-restart-shift').click(); // Confirm.
  await waitForSnapshot(reopened, s => s.status === 'active' && s.waitress.maxHands === 2, 4000);
  await reopened.reload();
  await reopened.getByTestId('btn-continue-shift').click();
  expect((await getSnapshot(reopened)).waitress.maxHands).toBe(2);
  expect((await readPersistedSave(reopened))?.coins).toBe(1110);
  assertZeroRuntimeErrors(errors);
});

test('Permanent hire joins a suspended shift, cleans automatically and stays for the next shift @tier6 @mop', async ({ page }) => {
  test.setTimeout(50000);
  const telemetry = attachTelemetry(page);
  await seedProfile(page, RICH_SHOP_PATCH, { seed: 539 });
  await launchLevel(page, 'hustle_hash_4', { speed15x: true });
  const line = await waitForSnapshot(page, s => s.waitingParties.some(isSeatReadyInLine), 8000);
  expect(line.stations.helperKind).toBeNull();
  await tapSeatParty(page, line.waitingParties.find(isSeatReadyInLine)!.id, 'table_1');
  await waitForSnapshot(page, s => s.tables[0].partyState === 'READY_TO_ORDER', 10000);
  const click = (id: string) => page.getByTestId(id).click();
  await click('btn-pause');
  await click('btn-quit-to-map');
  await click('btn-open-shop');
  await click('btn-buy-upgrade-venue_helper');
  await expect(page.getByTestId('btn-buy-upgrade-venue_helper')).toBeDisabled();
  const coins = (await readPersistedSave(page))!.coins;
  await page.reload();
  await click('btn-continue-shift');
  const cleaning = await waitForSnapshot(page, s => s.stations.helperState === 'working', 20000, 80);
  expect(cleaning.stations.helperKind).toBe('moppo');
  expect(cleaning.hazards.spillCount).toBeGreaterThan(0);
  expect(cleaning.hazards.spills[0].kind).toBe('trash');
  await waitForSnapshot(page, s => s.hazards.spillCount === 0 && s.score >= cleaning.score + 50, 4000);
  await click('btn-pause');
  await click('btn-quit-to-map');
  await launchLevel(page, 'hustle_hash_5');
  expect((await getSnapshot(page)).stations.helperKind).toBe('moppo');
  expect((await readPersistedSave(page))!.coins).toBe(coins);
  assertZeroRuntimeErrors(telemetry);
});
