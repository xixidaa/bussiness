const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const dir = __dirname;
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const keys = process.argv.slice(2).length ? process.argv.slice(2) : ['a', 'b', 'c', 'c-detail'];
const targets = {
  a: { html: 'option-a.html', png: 'option-a.png', height: 1140 },
  b: { html: 'option-b.html', png: 'option-b.png', height: 1140 },
  c: { html: 'option-c.html', png: 'option-c.png', height: 1140 },
  'c-detail': { html: 'detail-c-recent.html', png: 'detail-c-recent.png', height: 1210 }
};

for (const key of keys) {
  const target = targets[key];
  if (!target) throw new Error('unknown design key: ' + key);
  const htmlPath = path.join(dir, target.html);
  if (!fs.existsSync(htmlPath)) throw new Error('missing ' + htmlPath);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'category-design-'));
  const out = path.join(dir, target.png);
  execFileSync(chrome, [
    '--headless',
    '--disable-gpu',
    '--no-sandbox',
    `--user-data-dir=${profile}`,
    '--hide-scrollbars',
    '--force-device-scale-factor=2',
    '--virtual-time-budget=1800',
    `--window-size=1400,${target.height}`,
    `--screenshot=${out}`,
    `file://${htmlPath}`
  ], { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 30 * 1024 * 1024 });
  fs.rmSync(profile, { recursive: true, force: true });
  console.log(`${target.png} rendered`);
}
