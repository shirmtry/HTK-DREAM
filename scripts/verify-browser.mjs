import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const url = process.env.HTK_URL || process.env.NEST_URL || 'http://127.0.0.1:5173';
const reports = path.resolve('reports');
await mkdir(reports, { recursive: true });
const result = { startedAt: new Date().toISOString(), url, checks: [], pageErrors: [], consoleErrors: [] };
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1, acceptDownloads: true });
page.setDefaultTimeout(20000);
page.on('pageerror', error => result.pageErrors.push(error.message));
page.on('console', message => { if (message.type() === 'error') result.consoleErrors.push(message.text()); });

const snapshot = () => page.evaluate(() => window.__HTK__.snapshot());
const stats = () => page.evaluate(() => window.__HTK__.stats());
const validation = () => page.evaluate(() => window.__HTK__.runValidation());
function check(name, evidence) { result.checks.push({ name, passed: true, evidence }); console.log('PASS', name); }
async function capture(name) { await page.screenshot({ path: path.join(reports, `browser-${name}.png`) }); }
async function assertNoHorizontalOverflow() {
  return page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth, overflow: document.documentElement.scrollWidth > innerWidth }));
}
async function change(id, value) {
  const locator = page.locator('#' + id);
  const kind = await locator.evaluate(el => el.tagName === 'SELECT' ? 'select' : (el.type || 'text'));
  if (kind === 'select') await locator.selectOption(String(value));
  else if (kind === 'checkbox') { if (value) await locator.check(); else await locator.uncheck(); }
  else await locator.evaluate((el, next) => { el.value = String(next); el.dispatchEvent(new Event('change', { bubbles: true })); }, value);
  await page.waitForTimeout(300);
}
async function clickWorld(x, level, z) {
  const point = await page.evaluate(([px, py, pz]) => window.__HTK__.screenPoint(px, py, pz), [x, level, z]);
  const box = await page.locator('#scene-container').boundingBox();
  assert.ok(point.x > box.x + 4 && point.x < box.x + box.width - 4 && point.y > box.y + 4 && point.y < box.y + box.height - 4, `click outside canvas ${JSON.stringify({ point, box })}`);
  await page.mouse.click(point.x, point.y);
  await page.waitForTimeout(450);
}
async function holdUntil(key, predicate, timeout = 45000) {
  await page.keyboard.down(key);
  try { await page.waitForFunction(predicate, null, { timeout }); }
  finally { await page.keyboard.up(key); }
  await page.waitForTimeout(200);
}

try {
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__HTK__?.stats().drawCalls > 100);
  await page.waitForTimeout(900);

  let state = await snapshot();
  let info = await stats();
  assert.equal(state.version, 2);
  assert.equal(state.floors.length, 3);
  assert.deepEqual(state.floors.map(floor => floor.name), ['Tầng trệt', 'Lầu 1', 'Lầu 2']);
  assert.equal(state.furniture.filter(item => item.outdoor).length, 7);
  assert.ok(state.furniture.some(item => item.type === 'tree' && item.outdoor));
  assert.equal(state.npcs.length, 2);
  assert.equal(info.structure.floors, 3);
  assert.equal(info.structure.hasRoof, true);
  assert.equal(info.structure.hasCeilings, true);
  assert.equal(info.structure.stairCount, 2);
  assert.ok(info.drawCalls > 500);
  assert.equal(info.validation.summary.FAIL, 0);
  check('Initial V2 render: three storeys, roof, ceilings, two stair flights, landscape and site', { floors: state.floors.length, furniture: state.furniture.length, outdoor: state.furniture.filter(i => i.outdoor).length, stairs: info.structure.stairCount, drawCalls: info.drawCalls });
  await capture('desktop');
  const overflow = await assertNoHorizontalOverflow();
  assert.equal(overflow.overflow, false, JSON.stringify(overflow));
  check('Desktop layout has no horizontal overflow', overflow);

  await page.locator('[data-panel=house]').click();
  assert.equal(await page.locator('.floor-row').count(), 3);
  await page.locator('.floor-row[data-floor="1"]').click();
  await page.waitForTimeout(500);
  info = await stats();
  assert.equal(info.activeFloor, 1);
  assert.equal(info.structure.section, 'floor');
  assert.equal(info.structure.visibleFloors, 2);
  assert.equal(info.structure.hasRoof, false);
  assert.equal(await page.locator('#floor-name').inputValue(), 'Lầu 1');
  await capture('floor-section');
  check('Floor tree selects an independent storey and activates a section view', { activeFloor: info.activeFloor, section: info.structure.section, visibleFloors: info.structure.visibleFloors });

  const before = await snapshot();
  const floor0Before = JSON.stringify(before.floors[0]);
  const floor2Before = JSON.stringify(before.floors[2]);
  const furnitureBefore = before.furniture.length;
  const floor1FurnitureBefore = before.furniture.filter(item => !item.outdoor && item.floor === 1).length;
  await change('floor-name', 'Lầu thử nghiệm');
  await change('floor-width', 10.5);
  await change('floor-depth', 9.5);
  await change('floor-wall-height', 3.1);
  await change('floor-plan', 'studio');
  await change('floor-finish-material', 'marble');
  await change('floor-ceiling-material', 'wood');
  state = await snapshot();
  const edited = state.floors[1];
  assert.equal(edited.name, 'Lầu thử nghiệm');
  assert.equal(edited.width, 10.5);
  assert.equal(edited.depth, 9.5);
  assert.equal(edited.wallHeight, 3.1);
  assert.equal(edited.plan, 'studio');
  assert.equal(edited.floorFinish.material, 'marble');
  assert.equal(edited.ceiling.material, 'wood');
  assert.equal(JSON.stringify(state.floors[0]), floor0Before);
  assert.equal(JSON.stringify(state.floors[2]), floor2Before);
  assert.equal(state.furniture.length, furnitureBefore);
  assert.equal(state.furniture.filter(item => !item.outdoor && item.floor === 1).length, floor1FurnitureBefore);
  const validationEdited = await validation();
  assert.equal(validationEdited.summary.FAIL, 0);
  check('Per-floor dimensions, wall height, plan, floor finish and ceiling edit independently; furniture is preserved', { floor: edited, furniture: state.furniture.length, validation: validationEdited.summary });
  await capture('floor-edit');

  for (let attempt = 0; attempt < 4 && (await snapshot()).floors[1].ceiling.material !== 'plaster'; attempt++) {
    await page.locator('#undo-button').click(); await page.waitForTimeout(350);
  }
  assert.equal((await snapshot()).floors[1].ceiling.material, 'plaster');
  for (let attempt = 0; attempt < 4 && (await snapshot()).floors[1].ceiling.material !== 'wood'; attempt++) {
    await page.locator('#redo-button').click(); await page.waitForTimeout(350);
  }
  assert.equal((await snapshot()).floors[1].ceiling.material, 'wood');
  check('Undo and redo restore independent floor edits');

  await change('section-mode', 'vertical');
  assert.equal((await stats()).structure.section, 'vertical');
  assert.equal((await stats()).structure.visibleFloors, 3);
  assert.equal((await stats()).structure.hasRoof, false);
  await change('section-mode', 'floor');
  assert.equal((await stats()).structure.visibleFloors, 2);
  await page.locator('#isolate-floor').check();
  await page.waitForTimeout(300);
  assert.equal((await stats()).structure.visibleFloors, 1);
  await page.locator('#isolate-floor').uncheck();
  await page.waitForTimeout(300);
  await change('section-mode', 'none');
  check('Vertical section, floor section and storey isolation modes update the real geometry');

  await change('roof-style', 'hip');
  await change('roof-pitch', 38);
  await change('roof-overhang', 0.7);
  state = await snapshot();
  assert.equal(state.building.roof.style, 'hip');
  assert.equal(state.building.roof.pitchDeg, 38);
  assert.equal(state.building.roof.overhang, 0.7);
  assert.equal((await stats()).structure.roof.style, 'hip');
  await change('roof-style', 'flat');
  assert.equal((await stats()).structure.roof.style, 'flat');
  await change('roof-style', 'gable');
  await change('roof-pitch', 30);
  await change('roof-overhang', 0.55);
  check('Roof style, pitch and overhang are editable and reflected in architecture metrics');

  await change('gutter-capacity', 0);
  await change('gutter-downpipes', 0);
  await change('gutter-blockage', 95);
  await page.waitForTimeout(500);
  const badValidation = await validation();
  assert.ok(badValidation.summary.FAIL >= 1);
  assert.equal(badValidation.checks.find(entry => entry.id === 'water.gutter').status, 'FAIL');
  await page.locator('[data-panel=validate]').click();
  await page.waitForTimeout(400);
  assert.ok((await page.locator('.validation-chip.fail').innerText()).includes('Không đạt'));
  await capture('validation-fail');
  await page.locator('[data-panel=house]').click();
  await change('gutter-capacity', 4.5);
  await change('gutter-downpipes', 2);
  await change('gutter-blockage', 0);
  await page.waitForTimeout(400);
  assert.equal((await validation()).summary.FAIL, 0);
  check('Validation engine reports measured gutter/drainage failure and recovers after repairs', { before: badValidation.summary, after: (await validation()).summary });

  await page.locator('[data-panel=furniture]').click();
  await page.locator('[data-category=landscape]').click();
  assert.ok(await page.locator('.library-card').count() >= 3);
  await page.locator('.library-card[data-furniture-type=tree]').click();
  await page.waitForTimeout(300);
  assert.equal((await stats()).placing.outdoor, true);
  const siteGround = await page.evaluate(() => window.__HTK__.siteGround());
  await clickWorld(0, siteGround + 0.05, 10);
  state = await snapshot();
  const tree = state.furniture.at(-1);
  assert.equal(tree.type, 'tree');
  assert.equal(tree.outdoor, true);
  assert.equal(state.furniture.length, furnitureBefore + 1);
  assert.equal(await page.locator('#plant-care').isVisible(), true);
  const treeWater = tree.water;
  await page.locator('#water-plant').click();
  await page.waitForTimeout(300);
  assert.ok((await snapshot()).furniture.at(-1).water >= treeWater);
  check('Landscape tree placement on the site with plant care and watering', { tree: { x: tree.x, z: tree.z, growth: tree.growth, water: tree.water } });
  await capture('landscape');

  await page.locator('[data-panel=house]').click();
  await page.locator('.floor-row[data-floor="2"]').click();
  await page.waitForTimeout(400);
  await page.locator('[data-panel=furniture]').click();
  await page.locator('[data-category=decor]').click();
  await page.locator('.library-card[data-furniture-type=plant]').click();
  const floor2Top = await page.evaluate(() => window.__HTK__.floorTop(2));
  await clickWorld(0, floor2Top + 0.03, 1.0);
  state = await snapshot();
  const upperPlant = state.furniture.at(-1);
  assert.equal(upperPlant.type, 'plant');
  assert.equal(upperPlant.floor, 2);
  assert.equal(upperPlant.outdoor, false);
  assert.equal(state.furniture.length, furnitureBefore + 2);
  check('Furniture placement is constrained to the active upper floor', { floor: upperPlant.floor, x: upperPlant.x, z: upperPlant.z });

  await page.locator('[data-panel=npc]').click();
  await page.locator('#npc-name').fill('Bạn kiểm thử');
  await page.locator('#npc-behavior').selectOption('idle');
  await page.locator('#npc-add').click();
  await page.waitForTimeout(300);
  await clickWorld(1.0, floor2Top + 0.03, 1.5);
  state = await snapshot();
  assert.equal(state.npcs.length, 3);
  assert.equal(state.npcs.at(-1).name, 'Bạn kiểm thử');
  assert.equal(state.npcs.at(-1).floor, 2);
  assert.equal(state.npcs.at(-1).behavior, 'idle');
  await page.locator('[data-panel=npc]').click();
  await page.waitForTimeout(200);
  await page.locator('#toggle-npc').uncheck();
  assert.equal((await snapshot()).settings.animateNPCs, false);
  await page.locator('#toggle-npc').check();
  check('NPC placement on an upper floor and simulation toggle', state.npcs.at(-1));

  await page.locator('#save-project').click();
  await page.waitForTimeout(500);
  const savedBefore = await snapshot();
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => !!window.__HTK__);
  await page.waitForTimeout(700);
  state = await snapshot();
  assert.equal(state.floors.length, 3);
  assert.equal(state.floors[1].name, 'Lầu thử nghiệm');
  assert.equal(state.floors[1].floorFinish.material, 'marble');
  assert.equal(state.floors[1].ceiling.material, 'wood');
  assert.equal(state.floors[1].plan, 'studio');
  assert.equal(state.furniture.length, savedBefore.furniture.length);
  assert.equal(state.furniture.filter(item => item.outdoor).length, 8);
  assert.equal(state.npcs.length, 3);
  assert.equal(state.settings.activeFloor, 2);
  check('Autosave/reload preserves floors, finishes, landscape, furniture and NPCs', { floors: state.floors.length, furniture: state.furniture.length, npcs: state.npcs.length });

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#export-project').click();
  const download = await downloadPromise;
  const exported = JSON.parse(await (await import('node:fs/promises')).readFile(await download.path(), 'utf8'));
  assert.equal(exported.version, 2);
  assert.equal(exported.floors.length, 3);
  assert.equal(exported.building.roof.style, 'gable');
  assert.equal(exported.site.width, 30);
  assert.equal(exported.furniture.length, savedBefore.furniture.length);
  await page.locator('#import-file').setInputFiles({ name: 'v2-roundtrip.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exported)) });
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('Đã nhập'));
  const stripRuntime = list => list.map(({ growth, water, health, ...rest }) => rest);
  assert.deepEqual(stripRuntime((await snapshot()).furniture), stripRuntime(exported.furniture));
  check('JSON export/import round-trips the complete V2 project', { filename: download.suggestedFilename(), floors: exported.floors.length, furniture: exported.furniture.length });
  const stableState = value => JSON.stringify({
    floors: value.floors,
    site: { ...value.site, soilMoisture: 0 },
    building: value.building,
    furniture: stripRuntime(value.furniture),
    npcs: value.npcs.map(({ x, z, rotation, ...rest }) => rest),
    settings: value.settings,
  });
  const beforeInvalid = stableState(await snapshot());
  await page.locator('#import-file').setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{ invalid json') });
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('Không nhập được'));
  assert.equal(stableState(await snapshot()), beforeInvalid);
  check('Malformed JSON import is rejected without changing stable project data');

  page.once('dialog', dialog => dialog.accept());
  await page.locator('#reset-project').click();
  await page.waitForTimeout(900);
  state = await snapshot();
  assert.equal(state.floors.length, 3);
  assert.equal(state.floors[1].name, 'Lầu 1');
  assert.equal(state.furniture.filter(item => item.outdoor).length, 7);
  await page.locator('[data-view=perspective]').click();
  await page.waitForTimeout(300);
  await page.locator('#mode-walk').click();
  await page.waitForTimeout(400);
  let player = (await stats()).player;
  assert.ok(player.z > 6);
  assert.equal(await page.locator('#walk-help').isVisible(), true);
  await holdUntil('w', () => window.__HTK__.stats().player.z < 4.6, 30000);
  await holdUntil('a', () => window.__HTK__.stats().player.x < -5.1, 30000);
  await holdUntil('w', () => { const p = window.__HTK__.stats().player; return p.floor === 1 && p.y > 3.02; }, 60000);
  await holdUntil('w', () => window.__HTK__.stats().player.z < -0.9, 10000);
  await holdUntil('d', () => window.__HTK__.stats().player.x > -4.2, 30000);
  await holdUntil('s', () => { const p = window.__HTK__.stats().player; return p.floor === 2 && p.y > 6.02; }, 90000);
  player = (await stats()).player;
  assert.equal(player.floor, 2);
  assert.ok(Math.abs(player.y - 6.06) < 0.2, JSON.stringify(player));
  assert.equal(await page.locator('#walk-floor').innerText(), 'Lầu 2');
  await capture('walk-upper');
  check('Real keyboard ascent uses the switchback stairs across all three storeys', player);
  await page.locator('#mode-design').click();
  await page.waitForTimeout(500);

  await page.locator('[data-panel=furniture]').click();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(200);
  const compact = await assertNoHorizontalOverflow();
  assert.equal(compact.overflow, false, JSON.stringify(compact));
  await capture('compact');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  const mobile = await assertNoHorizontalOverflow();
  assert.equal(mobile.overflow, false, JSON.stringify(mobile));
  await capture('mobile');
  check('Compact and mobile layouts have no horizontal overflow', { compact, mobile });

  assert.equal(result.pageErrors.length, 0, JSON.stringify(result.pageErrors));
  assert.equal(result.consoleErrors.length, 0, JSON.stringify(result.consoleErrors));
  check('No browser runtime or console errors');
  result.finalProject = await snapshot();
  result.finalStats = await stats();
  result.passed = true;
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
