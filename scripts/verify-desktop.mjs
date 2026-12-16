import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const reports = path.resolve('reports');
await mkdir(reports, { recursive: true });
const executablePath = process.env.HTK_EXE;
const result = { startedAt: new Date().toISOString(), executablePath: executablePath || 'node_modules/electron', checks: [], pageErrors: [], consoleErrors: [] };
const app = await electron.launch(executablePath ? { executablePath } : { args: ['.'] });
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => result.pageErrors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') result.consoleErrors.push(message.text()); });
  await page.waitForFunction(() => window.__HTK__?.stats().drawCalls > 100, null, { timeout: 30000 });
  const title = await page.title();
  assert.equal(title, 'HTK DREAM — Nhà ở 3D của bạn');
  result.checks.push({ name: 'Desktop window loads the bundled 3D studio', passed: true, evidence: title });
  const initial = await page.evaluate(() => window.__HTK__.snapshot());
  assert.ok(initial.furniture.length >= 15);
  const bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
  assert.ok(bounds.width >= 920 && bounds.height >= 600, JSON.stringify(bounds));
  const stats = await page.evaluate(() => window.__HTK__.stats());
  result.checks.push({ name: 'Offline 3D scene renders in the native window', passed: true, evidence: { bounds, furniture: initial.furniture.length, ...stats } });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(reports, 'desktop-app.png') });
  await app.evaluate(({ session }) => {
    globalThis.__downloadSeen = null;
    session.defaultSession.once('will-download', (event, item) => {
      globalThis.__downloadSeen = item.getFilename();
      item.cancel();
    });
  });
  await page.locator('#export-project').click();
  await page.waitForFunction(() => document.querySelector('#toast').classList.contains('visible'));
  const exported = await app.evaluate(() => globalThis.__downloadSeen);
  assert.match(exported, /^htk-dream-thiet-ke\.json$/);
  result.checks.push({ name: 'JSON export works in the desktop shell', passed: true, evidence: exported });
  const resized = await page.evaluate(() => window.__HTK__.stats().drawCalls);
  assert.ok(resized > 100);
  assert.equal(result.pageErrors.length, 0, JSON.stringify(result.pageErrors));
  assert.equal(result.consoleErrors.length, 0, JSON.stringify(result.consoleErrors));
  result.checks.push({ name: 'No runtime or console errors in the desktop shell', passed: true });
  result.passed = true;
} catch (error) {
  result.passed = false;
  result.failure = { message: error.message, stack: error.stack };
  console.error(error);
  process.exitCode = 1;
} finally {
  result.finishedAt = new Date().toISOString();
  await writeFile(path.join(reports, 'desktop-verification.json'), JSON.stringify(result, null, 2));
  await app.close();
  console.log(JSON.stringify({ passed: result.passed, checks: result.checks.length, report: 'reports/desktop-verification.json' }));
}
