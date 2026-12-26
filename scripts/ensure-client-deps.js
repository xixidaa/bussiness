import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

for (const [dir, dependency] of [['client', 'vite'], ['miniprogram', '@dcloudio/uni-h5']]) {
  if (existsSync(new URL(`../${dir}/node_modules/${dependency}/package.json`, import.meta.url))) continue;
  const result = spawnSync('npm', ['ci', '--no-audit', '--no-fund'], {
    cwd: fileURLToPath(new URL(`../${dir}/`, import.meta.url)), stdio: 'inherit', shell: process.platform === 'win32'
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
