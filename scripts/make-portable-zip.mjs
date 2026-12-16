import { spawnSync } from 'node:child_process';
import { readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const release = path.resolve('release');
const unpacked = path.join(release, 'win-unpacked');
const target = path.join(release, `HTK-DREAM-Portable-${version}.zip`);
await rm(target, { force: true });

const tar = spawnSync('tar.exe', ['-a', '-c', '-f', target, '-C', unpacked, '.'], { stdio: 'inherit' });
if (tar.status !== 0) {
  const ps = spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-Command',
    `Compress-Archive -Path '${unpacked}\\*' -DestinationPath '${target}' -CompressionLevel Optimal -Force`,
  ], { stdio: 'inherit' });
  if (ps.status !== 0) {
    console.error('Không thể tạo gói portable ZIP.');
    process.exit(1);
  }
}
const info = await stat(target);
console.log(JSON.stringify({ artifact: path.basename(target), bytes: info.size }));
