const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const dir = __dirname;
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const targets = [
  ['confirmed-category5.html', 'design-final-category5.png', 1180],
  ['confirmed-item-a.html', 'design-final-item-layout-a.png', 1180]
];

for (const [html, png, height] of targets) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cat5-design-'));
  const out = path.join(dir, png);
  execFileSync(chrome, [
    '--headless', '--disable-gpu', '--no-sandbox', `--user-data-dir=${profile}`,
    '--hide-scrollbars', '--force-device-scale-factor=2', '--allow-file-access-from-files',
    '--virtual-time-budget=2000', `--window-size=1400,${height}`,
    `--screenshot=${out}`, `file://${path.join(dir, html)}`
  ], { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 30 * 1024 * 1024 });
  fs.rmSync(profile, { recursive: true, force: true });
  console.log(`${png} rendered`);
}
