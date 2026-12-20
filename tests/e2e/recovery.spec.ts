import { expect, test } from '@playwright/test';
import {
  assertZeroRuntimeErrors, attachTelemetry, getSnapshot, isSeatReadyInLine, launchLevel,
  readPersistedSave, RICH_SHOP_PATCH, seedProfile, tapSeatParty, waitForSnapshot,
} from './helpers/dinerDriver';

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
  await waitForSnapshot(reopened, s => s.status === 'active' && s.waitress.maxHands === 2, 4000);
  await reopened.reload();
  await reopened.getByTestId('btn-continue-shift').click();
  expect((await getSnapshot(reopened)).waitress.maxHands).toBe(2);
  expect((await readPersistedSave(reopened))?.coins).toBe(1110);
  assertZeroRuntimeErrors(errors);
});
