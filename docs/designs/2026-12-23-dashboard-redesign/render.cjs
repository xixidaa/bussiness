const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const dir = __dirname;
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

for (const key of ['a', 'b', 'c', 'final']) {
  const src = fs.readFileSync(path.join(dir, `option-${key}.html`), 'utf8');
  const injected = src.replace('</body>', `<script>window.addEventListener('load',()=>{const h=document.querySelector('.page').getBoundingClientRect().height;const d=document.createElement('div');d.id='__h';d.textContent=Math.ceil(h);document.body.appendChild(d);});</script></body>`);
  const tmp = path.join(dir, `_tmp_${key}.html`);
  fs.writeFileSync(tmp, injected);
  const dom = execFileSync(chrome, ['--headless', '--disable-gpu', '--no-sandbox', '--virtual-time-budget=2000', '--dump-dom', `file://${tmp}`], { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 20 * 1024 * 1024 }).toString('utf8');
  const m = dom.match(/id="__h">(\d+)</);
  if (!m) throw new Error('height not found for ' + key);
  const height = Number(m[1]);
  fs.unlinkSync(tmp);
  const cleanTmp = path.join(dir, `_clean_${key}.html`);
  fs.copyFileSync(path.join(dir, `option-${key}.html`), cleanTmp);
  const out = path.join(dir, `option-${key}.png`);
  execFileSync(chrome, ['--headless', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--force-device-scale-factor=2', `--window-size=390,${height}`, `--screenshot=${out}`, '--virtual-time-budget=2000', `file://${cleanTmp}`], { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 20 * 1024 * 1024 });
  fs.unlinkSync(cleanTmp);
  console.log(`option-${key}.png rendered: 780 x ${height * 2}`);
}
