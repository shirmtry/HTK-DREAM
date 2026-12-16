import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const url = process.env.NEST_URL || 'http://127.0.0.1:5173';
const reports = path.resolve('reports');
await mkdir(reports, { recursive: true });
const result = { url, startedAt: new Date().toISOString(), checks: [], pageErrors: [], consoleErrors: [], screenshots: [] };
const browser = await chromium.launch({
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-web-security'],
});
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1, acceptDownloads: true });
const page = await context.newPage();
page.setDefaultTimeout(7000);
page.on('pageerror', error => result.pageErrors.push(error.message));
page.on('console', message => { if (message.type() === 'error') result.consoleErrors.push(message.text()); });
const snapshot = () => page.evaluate(() => window.__HTK__.snapshot());
const stats = () => page.evaluate(() => window.__HTK__.stats());
const check = (name, evidence = true) => { result.checks.push({ name, passed: true, evidence }); console.log('PASS ' + name); };
const change = async (selector, value) => { await page.locator(selector).fill(String(value)); await page.locator(selector).press('Tab'); };
const clickWorld = async (x, z, y = 0.035) => {
  const point = await page.evaluate(({ x, y, z }) => window.__HTK__.screenPoint(x, y, z), { x, y, z });
  await page.mouse.move(point.x, point.y);
  await page.mouse.click(point.x, point.y);
};
const capture = async name => {
  const filename = 'browser-' + name + '.png';
  await page.screenshot({ path: path.join(reports, filename), fullPage: false, animations: 'disabled' });
  result.screenshots.push(filename);
};
const assertNoHorizontalOverflow = async () => {
  const dimensions = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth }));
  assert.ok(dimensions.scrollWidth <= dimensions.width + 1, JSON.stringify(dimensions));
  return dimensions;
};

try {
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__HTK__?.stats().drawCalls > 100);
  const initial = await snapshot();
  assert.ok(initial.furniture.length >= 15);
  assert.ok(initial.npcs.length >= 1);
  assert.ok(await page.locator('.library-card').count() >= 10);
  assert.deepEqual(initial.house, { width: 12, depth: 10, height: 2.8 });
  check('Initial 3D rendering, furnished 120m² house and catalogue', { furniture: initial.furniture.length, npcs: initial.npcs.length, ...(await stats()) });
  await capture('desktop');
  check('Desktop layout has no horizontal overflow', await assertNoHorizontalOverflow());

  await page.locator('[data-panel=npc]').click();
  await page.locator('#toggle-npc').uncheck();
  assert.equal((await snapshot()).settings.animateNPCs, false);
  check('NPC simulation can be paused');
  await page.locator('[data-panel=furniture]').click();
  await page.locator('[data-view=top]').click();
  assert.equal((await stats()).view, 'top');
  await page.locator('[data-category=decor]').click();
  assert.ok(await page.locator('.library-card').count() < 10);
  await page.locator('.library-card[data-furniture-type=plant]').click();
  await clickWorld(-0.5, 3);
  await page.waitForFunction(count => window.__HTK__.snapshot().furniture.length === count + 1, initial.furniture.length);
  let state = await snapshot();
  const plant = state.furniture.at(-1);
  assert.equal(plant.type, 'plant');
  assert.equal(plant.x, -0.5);
  assert.equal(plant.z, 3);
  assert.equal(await page.locator('#inspector-fields').isVisible(), true);
  check('Filter catalogue and place furniture through the 3D canvas', { id: plant.id, x: plant.x, z: plant.z });

  await change('#object-name', 'Cây kiểm thử HTK');
  await change('#object-x', -0.75);
  state = await snapshot();
  assert.equal(state.furniture.find(item => item.id === plant.id).name, 'Cây kiểm thử HTK');
  assert.equal(state.furniture.find(item => item.id === plant.id).x, -0.75);
  check('Inspector renames and moves selected furniture');
  await change('#object-x', 5.95);
  assert.equal((await snapshot()).furniture.find(item => item.id === plant.id).x, -0.75);
  assert.equal(await page.locator('#toast').getAttribute('role'), 'alert');
  check('Furniture overlapping an outer wall is rejected');

  await page.locator('#undo-button').click();
  assert.equal((await snapshot()).furniture.find(item => item.id === plant.id).x, -0.5);
  await page.locator('#redo-button').click();
  assert.equal((await snapshot()).furniture.find(item => item.id === plant.id).x, -0.75);
  check('Undo and redo restore transform changes');
  await clickWorld(-0.75, 3);
  assert.equal((await stats()).selected?.id, plant.id);
  await page.locator('#duplicate-object').click();
  assert.equal((await snapshot()).furniture.length, initial.furniture.length + 2);
  assert.notEqual((await stats()).selected?.id, plant.id);
  await page.locator('#delete-object').click();
  assert.equal((await snapshot()).furniture.length, initial.furniture.length + 1);
  check('Canvas picking, duplicate and delete work');

  await page.locator('[data-panel=npc]').click();
  await page.locator('#npc-name').fill('Linh kiểm thử');
  await page.locator('#npc-behavior').selectOption('idle');
  await page.locator('#npc-add').click();
  await clickWorld(0, 0);
  await page.waitForFunction(count => window.__HTK__.snapshot().npcs.length === count + 1, initial.npcs.length);
  state = await snapshot();
  assert.equal(state.npcs.at(-1).name, 'Linh kiểm thử');
  assert.equal(state.npcs.at(-1).behavior, 'idle');
  check('NPC name, idle behavior and canvas placement', state.npcs.at(-1));

  await page.locator('#save-project').click();
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => !!window.__HTK__);
  state = await snapshot();
  assert.equal(state.furniture.find(item => item.id === plant.id).name, 'Cây kiểm thử HTK');
  assert.equal(state.npcs.at(-1).name, 'Linh kiểm thử');
  assert.equal(state.settings.animateNPCs, false);
  check('Saved furniture, NPCs and settings survive reload');

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#export-project').click();
  const download = await downloadPromise;
  const exported = JSON.parse(await readFile(await download.path(), 'utf8'));
  assert.equal(exported.version, 1);
  assert.equal(exported.furniture.find(item => item.id === plant.id).name, 'Cây kiểm thử HTK');
  await page.locator('#import-file').setInputFiles({ name: 'roundtrip.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exported)) });
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('Đã nhập'));
  assert.deepEqual((await snapshot()).furniture, exported.furniture);
  check('JSON export downloads a valid design and imports without data loss', { filename: download.suggestedFilename(), furniture: exported.furniture.length });
  const beforeInvalid = await snapshot();
  await page.locator('#import-file').setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{ invalid json') });
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('Không nhập được'));
  assert.deepEqual(await snapshot(), beforeInvalid);
  check('Malformed JSON import is rejected without changing the project');

  await page.locator('#mode-walk').click();
  const playerBefore = (await stats()).player;
  await page.locator('#mode-walk').focus();
  await page.keyboard.down('w');
  await page.waitForTimeout(650);
  await page.keyboard.up('w');
  const playerAfter = (await stats()).player;
  assert.ok(playerAfter.z < playerBefore.z - 0.03, JSON.stringify({ playerBefore, playerAfter }));
  assert.equal((await stats()).mode, 'walk');
  assert.equal(await page.locator('#walk-help').isVisible(), true);
  await page.keyboard.down('s');
  await page.waitForTimeout(1800);
  await page.keyboard.up('s');
  const boundedPlayer = (await stats()).player;
  assert.ok(boundedPlayer.z <= state.house.depth / 2 + 2.7 - 0.23 + 0.001);
  check('First person WASD movement and world bounds', { playerBefore, playerAfter, boundedPlayer });
  await page.locator('#mode-design').click();

  await page.locator('[data-panel=house]').click();
  const beforeResize = await snapshot();
  await page.locator('#house-width').fill('14');
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#apply-house').click();
  assert.equal((await snapshot()).house.width, 14);
  assert.equal((await snapshot()).npcs.length, 0);
  await page.locator('#undo-button').click();
  assert.deepEqual((await snapshot()).house, beforeResize.house);
  assert.deepEqual((await snapshot()).furniture, beforeResize.furniture);
  assert.deepEqual((await snapshot()).npcs, beforeResize.npcs);
  check('Confirmed house resize updates the layout and undo restores the complete design');

  await page.locator('[data-panel=furniture]').click();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(100);
  check('Compact desktop layout has no horizontal overflow', await assertNoHorizontalOverflow());
  await capture('compact');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(100);
  check('Mobile layout has no horizontal overflow', await assertNoHorizontalOverflow());
  await capture('mobile');
  assert.equal(result.pageErrors.length, 0, JSON.stringify(result.pageErrors));
  assert.equal(result.consoleErrors.length, 0, JSON.stringify(result.consoleErrors));
  check('No browser runtime or console errors');
  result.passed = true;
  result.finalProject = await snapshot();
} catch (error) {
  result.passed = false;
  result.failure = { message: error.message, stack: error.stack };
  try { result.debug = { state: await snapshot(), stats: await stats(), toast: await page.locator('#toast').textContent() }; await capture('failure'); } catch {}
  console.error(error);
  process.exitCode = 1;
} finally {
  result.finishedAt = new Date().toISOString();
  result.durationSeconds = (Date.parse(result.finishedAt) - Date.parse(result.startedAt)) / 1000;
  await writeFile(path.join(reports, 'browser-verification.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ passed: result.passed, checks: result.checks.length, durationSeconds: result.durationSeconds, report: 'reports/browser-verification.json' }));
  await browser.close();
}
