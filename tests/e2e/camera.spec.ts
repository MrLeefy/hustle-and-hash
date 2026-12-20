import { expect, test } from '@playwright/test';
import {
  assertZeroRuntimeErrors,
  attachTelemetry,
  getSnapshot,
  isSeatReadyInLine,
  launchLevel,
  openGame,
  seedProfile,
  tapSeatParty,
  waitForEntityBound,
  waitForSnapshot,
} from './helpers/dinerDriver';

test('Zoom, pan, seat with transformed hit targets and fit the room @camera', async ({ page }, info) => {
  const telemetry = attachTelemetry(page);
  await openGame(page);
  await launchLevel(page, 'hustle_hash_1');
  const table = () => waitForEntityBound(page, 'table', 'table_1');
  const initial = await table();
  await page.getByTestId('btn-zoom-in').click();
  const closer = await table();
  expect(closer.width / initial.width).toBeCloseTo(1.6);
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width / 2, height / 2);
  await page.mouse.down();
  await page.mouse.move(width - 15, height / 2, { steps: 6 });
  await page.mouse.up();
  expect((await table()).cx).toBeGreaterThan(closer.cx);
  const ready = await waitForSnapshot(page, s => s.waitingParties.some(isSeatReadyInLine), 12000);
  const guest = ready.waitingParties.find(isSeatReadyInLine)!;
  await tapSeatParty(page, guest.id, 'table_1', info);
  await waitForSnapshot(page, s => s.tables[0].occupiedByPartyId === guest.id, 5000);
  await page.getByTestId('btn-zoom-fit').click();
  expect((await table()).cx).toBeCloseTo(initial.cx);
  await page.keyboard.press('=');
  await page.keyboard.press('ArrowRight');
  expect((await table()).cx).toBeLessThan(closer.cx);
  await page.keyboard.press('0');
  expect((await table()).width).toBeCloseTo(initial.width);
  await page.mouse.move(width / 2, height / 2);
  await page.mouse.wheel(0, -170);
  await expect(page.getByTestId('btn-zoom-fit')).toBeVisible();
  await page.getByTestId('btn-zoom-out').click();
  await expect(page.getByTestId('btn-zoom-fit')).toHaveCount(0);
  assertZeroRuntimeErrors(telemetry);
});

test('Two fingers zoom without activating a station or ordering a task @camera', async ({ page }) => {
  const telemetry = attachTelemetry(page);
  await openGame(page);
  await launchLevel(page, 'hustle_hash_1');
  const initial = await waitForEntityBound(page, 'table', 'table_1');
  const { width, height } = page.viewportSize()!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', gap: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: gap ? [-1, 1].map((direction, id) => ({
        id, x: width / 2 + direction * gap, y: height / 2,
      })) : [],
    });
  await touch('touchStart', 55);
  await touch('touchMove', 90);
  await touch('touchMove', 130);
  await touch('touchEnd', 0);
  await expect(page.getByTestId('btn-zoom-fit')).toBeVisible();
  expect((await waitForEntityBound(page, 'table', 'table_1')).width).toBeGreaterThan(initial.width * 2);
  const state = await getSnapshot(page);
  expect(state.waitress.queue).toHaveLength(0);
  expect(state.waitress.currentTask).toBeNull();
  await page.setViewportSize({ width: 375, height: 667 });
  await page.getByTestId('btn-zoom-fit').click();
  await expect(page.getByTestId('portrait-rotate-banner')).toBeVisible();
  assertZeroRuntimeErrors(telemetry);
});

test('Portrait framing, station shortcuts and rotation preserve a live shift @camera', async ({ page }) => {
  const telemetry = attachTelemetry(page);
  await page.setViewportSize({ width: 375, height: 667 });
  await openGame(page);
  await launchLevel(page, 'hustle_hash_1');
  const room = page.getByTestId('game-canvas');
  const line = page.getByTestId('btn-view-line');
  const fit = page.getByTestId('btn-zoom-fit');
  await expect(line).toBeVisible();
  await expect(fit).toContainText('2.25×');
  const ready = await waitForSnapshot(page, s => s.waitingParties.some(isSeatReadyInLine), 12000);
  const party = ready.waitingParties.find(isSeatReadyInLine)!;
  const bounds = await room.boundingBox();
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual((await line.boundingBox())!.y);
  await tapSeatParty(page, party.id, 'table_1');
  await waitForSnapshot(page, s => s.tables[0].occupiedByPartyId === party.id, 6000);
  await page.getByTestId('btn-view-bin').click();
  await expect.poll(async () => (await waitForEntityBound(page, 'table', 'table_1')).cx).toBeLessThan(0);
  await page.getByTestId('btn-view-tables').click();
  expect((await waitForEntityBound(page, 'table', 'table_1')).cx).toBeGreaterThan(0);
  await page.getByTestId('btn-view-pass').click();
  await expect(fit).toContainText('2.4×');
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(line).toBeHidden();
  await expect(fit).toBeHidden();
  await page.getByTestId('btn-pause').click();
  const paused = await getSnapshot(page);
  await expect(page.getByTestId('modal-pause')).toBeVisible();
  await expect(page.locator('[data-testid^="btn-orientation-"]')).toHaveCount(0);
  await page.setViewportSize({ width: 375, height: 667 });
  await expect(page.getByTestId('btn-resume')).toBeInViewport();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.getByTestId('btn-resume')).toBeInViewport();
  expect(await getSnapshot(page)).toEqual(paused);
  await page.getByTestId('btn-resume').click();
  await page.setViewportSize({ width: 375, height: 667 });
  await expect(fit).toContainText('2.4×');
  expect((await getSnapshot(page)).tables[0].occupiedByPartyId).toBe(party.id);
  assertZeroRuntimeErrors(telemetry);
});

test('Small landscape HUD fits and the camera hint stays dismissed after reopening @camera', async ({page}) => {
  const telemetry = attachTelemetry(page);
  await openGame(page);
  await launchLevel(page, 'hustle_hash_1');
  for (const width of [568, 667, 844]) {
    await page.setViewportSize({width, height: 320});
    await expect.poll(() => page.locator('.game-hud').evaluate(bar => {
      const band = bar.getBoundingClientRect();
      return [...bar.querySelectorAll<HTMLElement>('.hud-group, .hud-pill, .hud-star-module, .hud-btn')].every(el => {
        const rect = el.getBoundingClientRect();
        return rect.top >= 0 && rect.bottom <= band.bottom && rect.right <= innerWidth &&
          el.scrollWidth <= el.clientWidth + 1;
      });
    })).toBe(true);
  }
  await page.setViewportSize({width: 375, height: 667});
  await page.getByTestId('btn-dismiss-rotate').click();
  await page.getByTestId('btn-pause').click();
  await page.reload();
  await page.getByTestId('btn-continue-shift').click();
  await expect(page.getByTestId('hud-clock')).toBeVisible();
  await expect(page.getByTestId('btn-view-line')).toBeVisible();
  await expect(page.getByTestId('portrait-rotate-banner')).toBeHidden();
  assertZeroRuntimeErrors(telemetry);
});

test('A snack request above a six-top selects that table in Fit view @camera', async ({page}, info) => {
  const telemetry = attachTelemetry(page);
  await seedProfile(page, {
    unlockedVenues: ['hustle_hash', 'lagoon_luau'], unlockLevels: ['lagoon_luau_11'],
  }, {seed: 1005});
  await launchLevel(page, 'lagoon_luau_11');
  const line = await waitForSnapshot(page, s => s.waitingParties.some(isSeatReadyInLine), 8000);
  const tableId = 'table_4';
  await tapSeatParty(page, line.waitingParties.find(isSeatReadyInLine)!.id, tableId);
  await waitForSnapshot(page, s => s.tables[3].partyState === 'READY_TO_ORDER', 10000);
  const booth = await waitForEntityBound(page, 'table', tableId);
  const scale = booth.width / 136;
  const x = booth.cx + 23 * scale;
  const y = booth.cy - 110 * scale;
  if (info.project.use.hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await waitForSnapshot(page, s => s.waitress.hands.some(
    item => item.kind === 'ORDER_TICKET' && item.tableId === tableId), 5000);
  assertZeroRuntimeErrors(telemetry);
});
