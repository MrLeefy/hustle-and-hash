import { expect, test } from '@playwright/test';
import { DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES } from '../../src/data';
import { createInitialState, dispatchAction, stepSimulation } from '../../src/engine';
import { complaintPosition } from '../../src/renderer/figureLayout';
import { SHIFT_KEY } from '../../src/storage/shiftCheckpoint';
import {
  assertZeroRuntimeErrors, attachTelemetry, RICH_SHOP_PATCH, seedProfile, waitForEntityBound, waitForSnapshot,
} from './helpers/dinerDriver';

test('A guest points to real beach debris and a tap on the picture cleans it @tide', async ({ page }, info) => {
  const telemetry = attachTelemetry(page);
  const start = stepSimulation(createInitialState({
    levelId: 'lagoon_luau_9', seed: 12345, upgrades: { ...DEFAULT_VENUE_UPGRADES },
    decor: { ...DEFAULT_VENUE_DECOR.lagoon_luau }, activeBoosts: [], equippedHat: 'none',
  }), 5);
  const partyId = start.waitingQueueIds[0];
  const tableId = 'table_2';
  const state = stepSimulation(dispatchAction(start, { type: 'SEAT_PARTY', partyId, tableId }), 14);
  const complaint = state.parties.find(p => p.id === partyId)!.complaintId;
  expect(complaint).toBeTruthy();
  const table = state.tables.find(t => t.id === tableId)!;
  const icon = complaintPosition(table);
  await seedProfile(page, RICH_SHOP_PATCH);
  await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [SHIFT_KEY, JSON.stringify({ state })]);
  await page.reload();
  await page.getByTestId('btn-continue-shift').click();
  await waitForSnapshot(page, s => s.hazards.spills.some(h => h.id === complaint && h.debris));
  const booth = await waitForEntityBound(page, 'table', tableId);
  const scale = booth.width / table.size.width;
  const x = booth.cx + (icon.x - table.pos.x) * scale;
  const y = booth.cy + (icon.y - table.pos.y) * scale;
  await page.screenshot({ path: info.outputPath('beach.png'), scale: 'css' });
  if (info.project.use.hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await waitForSnapshot(page, s => s.waitress.currentTask?.targetId === complaint, 5000, 70);
  const cleaned = await waitForSnapshot(page, s => !s.hazards.spills.some(h => h.id === complaint), 4000);
  expect(cleaned.hazards.spills.some(h => h.debris)).toBe(true);
  assertZeroRuntimeErrors(telemetry);
});
