import { expect, test } from '@playwright/test';
import {
  assertZeroRuntimeErrors, attachTelemetry, getSnapshot, isSeatReadyInLine, launchLevel,
  openGame, tapOrClickBound, waitForEntityBound, waitForSnapshot,
} from './helpers/dinerDriver';

test('Tap to walk, redirect while zoomed, then pan without walking @movement', async ({ page }, info) => {
  const telemetry = attachTelemetry(page);
  await openGame(page);
  await launchLevel(page, 'hustle_hash_1');
  const floor = async (x: number, y: number) => {
    const booth = await waitForEntityBound(page, 'table', 'table_1');
    const scale = booth.width / 108;
    const cx = booth.cx + (x - 485) * scale;
    const cy = booth.cy + (y - 360) * scale;
    if (info.project.use.hasTouch) await page.touchscreen.tap(cx, cy);
    else await page.mouse.click(cx, cy);
  };
  await floor(995, 315);
  await waitForSnapshot(page, s => !s.waitress.currentTask && s.waitress.animState === 'walk', 3500);
  await page.getByTestId('btn-zoom-in').click();
  await floor(610, 310);
  const arrived = await waitForSnapshot(page, s => !s.waitress.currentTask && s.waitress.animState === 'idle' &&
    Math.hypot(s.waitress.pos.x - 610, s.waitress.pos.y - 310) < 3, 4500);
  expect(arrived.waitress.queueLength).toBe(0);
  const {width, height} = page.viewportSize()!;
  await page.mouse.move(width / 2, height / 2);
  await page.mouse.down();
  await page.mouse.move(width * .75, height / 2, { steps: 6 });
  await page.mouse.up();
  const stationary = (await getSnapshot(page)).waitress;
  expect(stationary.currentTask).toBeNull();
  expect(stationary.pos).toEqual(arrived.waitress.pos);
  assertZeroRuntimeErrors(telemetry);
});

test('A thumb tap on the jukebox interrupts walking, and Stop clears the whole trip @movement', async ({ page }, info) => {
  const telemetry = attachTelemetry(page);
  await openGame(page);
  await launchLevel(page, 'hustle_hash_1');
  await waitForSnapshot(page, s => s.waitingParties.some(isSeatReadyInLine));
  const stop = page.getByTestId('btn-stop');
  await expect(stop).toBeDisabled();
  const jukebox = await waitForEntityBound(page, 'jukebox', 'jukebox');
  const coffee = await waitForEntityBound(page, 'coffee_station', 'coffee_station');
  const booth = await waitForEntityBound(page, 'table', 'table_1');
  const scale = booth.width / 108;
  const x = booth.cx + (995 - 485) * scale, y = booth.cy + (315 - 360) * scale;
  if (info.project.use.hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await waitForSnapshot(page, s => s.waitress.animState === 'walk' && !s.waitress.currentTask);
  await expect(stop).toBeEnabled();

  // Touch starts near the curved top and drifts, as it can on a small phone.
  const touch = { pointerId: 99, pointerType: 'touch', clientX: jukebox.cx, clientY: jukebox.cy - 49 * scale };
  const canvas = page.getByTestId('game-canvas');
  await canvas.dispatchEvent('pointerdown', touch);
  await canvas.dispatchEvent('pointerup', { ...touch, clientX: touch.clientX + 14 });
  await tapOrClickBound(page, coffee, info);
  const planned = await getSnapshot(page);
  expect(planned.waitress.currentTask?.targetId).toBe('jukebox');
  expect(planned.waitress.queue.map(q => q.actionType)).toEqual(['PICK_UP_COFFEE']);
  if (info.project.use.hasTouch) await stop.tap();
  else await stop.click();
  const halted = await waitForSnapshot(page, s => !s.waitress.currentTask && !s.waitress.queueLength);
  await expect(stop).toBeDisabled();
  const after = await waitForSnapshot(page, s => s.elapsedSec >= halted.elapsedSec + .35);
  expect(after.waitress.pos).toEqual(halted.waitress.pos);
  expect(after.waitress.hands).toEqual([]);
  await tapOrClickBound(page, coffee, info);
  await waitForSnapshot(page, s => s.waitress.hands.some(h => h.kind === 'COFFEE_CUP'));
  assertZeroRuntimeErrors(telemetry);
});

test('A companion outside the old selection box selects the group on a small phone @movement', async ({ page }, info) => {
  const telemetry = attachTelemetry(page);
  await page.setViewportSize({width: 667, height: 375});
  await openGame(page);
  await launchLevel(page, 'hustle_hash_1');
  const s = await waitForSnapshot(page, s => s.waitingParties.some(isSeatReadyInLine));
  const party = s.waitingParties.find(isSeatReadyInLine)!;
  const row = await waitForEntityBound(page, 'waiting_party', party.id);
  const x = row.cx - row.width * 53 / 68, y = row.cy - row.width * 43 / 68;
  if (info.project.use.hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await waitForSnapshot(page, s => s.selectedPartyId === party.id, 2500);
  const table = await waitForEntityBound(page, 'table', 'table_1');
  await page.mouse.click(table.cx, table.cy);
  await waitForSnapshot(page, s => s.tables[0].occupiedByPartyId === party.id, 3500);
  assertZeroRuntimeErrors(telemetry);
});

test('Holding a booth never opens a menu and acts once on release @movement', async ({ page }, info) => {
  const telemetry = attachTelemetry(page);
  await openGame(page);
  await launchLevel(page, 'hustle_hash_1');
  const menu = page.getByTestId('booth-menu');
  const table = await waitForEntityBound(page, 'table', 'table_1');
  const touch = info.project.use.hasTouch ? await page.context().newCDPSession(page) : null;
  const press = async () => {
    if (touch) {
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchStart', touchPoints: [{ x: table.cx, y: table.cy }],
      });
    } else {
      await page.mouse.move(table.cx, table.cy);
      await page.mouse.down();
    }
    await page.waitForTimeout(700);
    await expect(menu).toHaveCount(0);
    expect((await getSnapshot(page)).waitress.currentTask).toBeNull();
    if (touch) await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    else await page.mouse.up();
    await expect(menu).toHaveCount(0);
  };
  await press();
  await waitForSnapshot(page, s => !s.waitress.currentTask && s.waitress.animState === 'walk', 2000);
  const ready = await waitForSnapshot(page, s => s.waitress.animState === 'idle' && s.waitingParties.some(isSeatReadyInLine));
  const guest = ready.waitingParties.find(isSeatReadyInLine)!;
  const line = await waitForEntityBound(page, 'waiting_party', guest.id);
  await page.mouse.click(line.cx, line.cy);
  await press();
  const seated = await waitForSnapshot(page, s => s.tables[0].occupiedByPartyId === guest.id);
  expect(seated.waitress.queueLength).toBe(0);
  await page.mouse.click(table.cx, table.cy);
  await expect(menu).toHaveCount(0);
  assertZeroRuntimeErrors(telemetry);
});
