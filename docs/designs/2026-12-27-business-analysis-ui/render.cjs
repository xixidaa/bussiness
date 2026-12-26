const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const dir = __dirname;
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const keys = process.argv.slice(2).length ? process.argv.slice(2) : ['a', 'b', 'c'];

for (const key of keys) {
  const srcPath = path.join(dir, `option-${key}.html`);
  if (!fs.existsSync(srcPath)) continue;

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'chrome-design-'));
  const tmp = path.join(dir, `_measure_${key}.html`);
  const raw = fs.readFileSync(srcPath, 'utf8');
  fs.writeFileSync(tmp, raw.replace('</body>', `<script>const pre=document.createElement('pre');pre.id='__h';pre.style.display='none';pre.textContent=Math.ceil(document.querySelector('.page').getBoundingClientRect().height);document.body.appendChild(pre);</script></body>`));
  const dom = execFileSync(chrome, ['--headless', '--disable-gpu', '--no-sandbox', `--user-data-dir=${profile}`, '--window-size=390,1000', '--dump-dom', `file://${tmp}`], { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 30 * 1024 * 1024 }).toString('utf8');
  const m = dom.match(/id="__h"[^>]*>(\d+)</);
  fs.unlinkSync(tmp);
  fs.rmSync(profile, { recursive: true, force: true });
  if (!m) throw new Error('height not found for ' + key);
  const height = Number(m[1]) + 2;

  const profile2 = fs.mkdtempSync(path.join(os.tmpdir(), 'chrome-design-'));
  const out = path.join(dir, `option-${key}.png`);
  execFileSync(chrome, ['--headless', '--disable-gpu', '--no-sandbox', `--user-data-dir=${profile2}`, '--hide-scrollbars', '--force-device-scale-factor=2', '--virtual-time-budget=1500', `--window-size=390,${height}`, `--screenshot=${out}`, `file://${srcPath}`], { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 30 * 1024 * 1024 });
  fs.rmSync(profile2, { recursive: true, force: true });
  console.log(`option-${key}.png rendered (css height ${height})`);
}
