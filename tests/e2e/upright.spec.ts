import { expect, test } from '@playwright/test';
import {
  assertZeroOverflow, assertZeroRuntimeErrors, attachTelemetry, getBounds, getSnapshot, isSeatReadyInLine,
  launchLevel, openGame, tapSeatParty, waitForSnapshot,
} from './helpers/dinerDriver';

const upright = { width: 375, height: 667 };
const sideways = { width: 667, height: 375 };

test.describe('A phone', () => {
  test.use({ viewport: sideways, hasTouch: true, isMobile: true });

  test('Holding the phone upright asks for a turn and covers every menu @upright', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await openGame(page);
    await page.getByTestId('btn-how-to-play').click();
    for (const size of [upright, { width: 320, height: 568 }, { width: 430, height: 932 }]) {
      await page.setViewportSize(size);
      await expect(page.getByRole('heading', { name: 'Turn your phone sideways' })).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId('turn-phone')).not.toContainText('paused');
      await expect(page.getByTestId('btn-close-how-to-play')).toBeHidden();
      await assertZeroOverflow(page);
    }
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(page.getByRole('heading', { name: 'Turn your' })).toBeVisible();
    await page.setViewportSize(sideways);
    await expect(page.getByTestId('turn-phone')).toHaveCount(0);
    await page.getByTestId('btn-close-how-to-play').click();
    assertZeroRuntimeErrors(telemetry);
  });

  test('Turning the phone mid-shift pauses it and turning back changes nothing @upright', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await openGame(page);
    await launchLevel(page, 'hustle_hash_1');
    const ready = await waitForSnapshot(page, s => s.waitingParties.some(isSeatReadyInLine), 12_000);
    const party = ready.waitingParties.find(isSeatReadyInLine)!;
    await tapSeatParty(page, party.id, 'table_1');
    await waitForSnapshot(page, s => s.tables[0].occupiedByPartyId === party.id, 6000);
    await page.setViewportSize(upright);
    await expect(page.getByTestId('turn-phone')).toContainText('Your shift is paused');
    await expect(page.getByTestId('btn-resume')).toBeHidden();
    const paused = await waitForSnapshot(page, s => s.status === 'paused', 2000);
    // Nothing behind the turn screen can restart the clock.
    await page.keyboard.press('Space');
    await page.touchscreen.tap(190, 330);
    await page.waitForTimeout(500);
    expect(await getSnapshot(page)).toEqual(paused);
    await page.setViewportSize(sideways);
    await expect(page.getByTestId('turn-phone')).toHaveCount(0);
    expect(await getSnapshot(page)).toEqual(paused);
    await page.getByTestId('btn-resume').click();
    const next = await waitForSnapshot(page, s => s.elapsedSec > paused.elapsedSec + .2, 4000);
    expect(next.tables[0].occupiedByPartyId).toBe(party.id);
    assertZeroRuntimeErrors(telemetry);
  });
});

test.describe('A computer', () => {
  test.use({ viewport: { width: 720, height: 960 }, hasTouch: false, isMobile: false });

  test('A tall window still plays, with the whole room in view @upright', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await openGame(page);
    await launchLevel(page, 'hustle_hash_1');
    await expect(page.getByTestId('turn-phone')).toHaveCount(0);
    const room = (await page.getByTestId('game-canvas').boundingBox())!;
    for (const { id, cx, cy } of await getBounds(page)) {
      expect(cx > room.x && cx < room.x + room.width && cy > room.y && cy < room.y + room.height, id).toBe(true);
    }
    const ready = await waitForSnapshot(page, s => s.waitingParties.some(isSeatReadyInLine), 12_000);
    const party = ready.waitingParties.find(isSeatReadyInLine)!;
    await tapSeatParty(page, party.id, 'table_1');
    await waitForSnapshot(page, s => s.tables[0].occupiedByPartyId === party.id, 6000);
    await assertZeroOverflow(page);
    assertZeroRuntimeErrors(telemetry);
  });
});
