import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve('.');
const svg = await readFile(path.join(root, 'build', 'icon.svg'), 'utf8');
await mkdir(path.join(root, 'electron'), { recursive: true });

function buildIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  const directory = [];
  let offset = 6 + entries.length * 16;
  for (const { size, png } of entries) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += png.length;
    directory.push(entry);
  }
  return Buffer.concat([header, ...directory, ...entries.map(entry => entry.png)]);
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
const render = async size => {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block;width:100vw;height:100vh}</style>${svg}`);
  return page.screenshot({ type: 'png', omitBackground: true });
};

const icon512 = await render(512);
await writeFile(path.join(root, 'build', 'icon.png'), icon512);
await writeFile(path.join(root, 'electron', 'icon.png'), await render(256));
const sizes = [16, 24, 32, 48, 64, 128, 256];
const entries = [];
for (const size of sizes) entries.push({ size, png: await render(size) });
const ico = buildIco(entries);
await writeFile(path.join(root, 'build', 'icon.ico'), ico);
await writeFile(path.join(root, 'electron', 'icon.ico'), ico);
await browser.close();
console.log(JSON.stringify({ png: icon512.length, ico: ico.length, sizes }));
