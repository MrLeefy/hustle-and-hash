import { expect, test } from '@playwright/test';
import {
  assertZeroRuntimeErrors, attachTelemetry, getSnapshot, isSeatReadyInLine, launchLevel,
  openGame, waitForEntityBound, waitForSnapshot,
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
  await waitForSnapshot(page, s => s.waitress.currentTask?.actionType === 'WALK_TO', 3500);
  await page.getByTestId('btn-zoom-in').click();
  await floor(610, 310);
  const arrived = await waitForSnapshot(page, s => !s.waitress.currentTask &&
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

test('A companion outside the old selection box selects the group in portrait @movement', async ({ page }, info) => {
  const telemetry = attachTelemetry(page);
  await page.setViewportSize({width: 375, height: 667});
  await openGame(page);
  await launchLevel(page, 'hustle_hash_1');
  await page.getByTestId('btn-view-line').click();
  const s = await waitForSnapshot(page, s => s.waitingParties.some(isSeatReadyInLine));
  const party = s.waitingParties.find(isSeatReadyInLine)!;
  const row = await waitForEntityBound(page, 'waiting_party', party.id);
  const x = row.cx - row.width * 53 / 68, y = row.cy - row.width * 43 / 68;
  if (info.project.use.hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await waitForSnapshot(page, s => s.selectedPartyId === party.id, 2500);
  await page.getByTestId('btn-view-tables').click();
  const table = await waitForEntityBound(page, 'table', 'table_1');
  await page.mouse.click(table.cx, table.cy);
  await waitForSnapshot(page, s => s.tables[0].occupiedByPartyId === party.id, 3500);
  assertZeroRuntimeErrors(telemetry);
});

test('Holding a booth offers choices without walking or interrupting a short tap @movement', async ({ page }, info) => {
  const telemetry = attachTelemetry(page);
  await openGame(page);
  await launchLevel(page, 'hustle_hash_1');
  const room = page.getByTestId('booth-menu');
  const table = await waitForEntityBound(page, 'table', 'table_1');
  if (info.project.use.hasTouch) {
    const session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{ x: table.cx, y: table.cy }],
    });
    await expect(room).toBeVisible();
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.mouse.move(table.cx, table.cy);
    await page.mouse.down();
    await expect(room).toBeVisible();
    await page.mouse.up();
  }
  await expect(room).toContainText('Booth #1');
  expect((await getSnapshot(page)).waitress.currentTask).toBeNull();
  await room.getByRole('button', { name: 'Walk here' }).click();
  await expect(room).toBeHidden();
  await waitForSnapshot(page, s => s.waitress.currentTask?.actionType === 'WALK_TO', 2000);
  const ready = await waitForSnapshot(page, s => s.waitingParties.some(isSeatReadyInLine));
  const guest = ready.waitingParties.find(isSeatReadyInLine)!;
  const line = await waitForEntityBound(page, 'waiting_party', guest.id);
  await page.mouse.click(line.cx, line.cy);
  await page.mouse.move(table.cx, table.cy);
  await page.mouse.down();
  await expect(room.getByRole('button', {name: 'Seat group'})).toBeVisible();
  await page.mouse.up();
  await room.getByRole('button', {name: 'Seat group'}).click();
  await waitForSnapshot(page, s => s.tables[0].occupiedByPartyId === guest.id);
  await page.mouse.click(table.cx, table.cy);
  await expect(room).toBeHidden();
  assertZeroRuntimeErrors(telemetry);
});
