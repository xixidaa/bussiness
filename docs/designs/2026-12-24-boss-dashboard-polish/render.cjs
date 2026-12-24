const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const dir = __dirname;
const candidates = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].filter(Boolean);
const chrome = candidates.find((p) => fs.existsSync(p));
if (!chrome) throw new Error('Chrome/Edge executable not found');

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'chrome-boss-design-'));
try {
  const srcPath = path.join(dir, 'option-a.html');
  const out = path.join(dir, 'option-a.png');
  execFileSync(chrome, [
    '--headless',
    '--disable-gpu',
    '--no-sandbox',
    `--user-data-dir=${profile}`,
    '--hide-scrollbars',
    '--force-device-scale-factor=2',
    '--window-size=390,844',
    `--screenshot=${out}`,
    `file://${srcPath}`
  ], { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 20 * 1024 * 1024 });
  console.log('Rendered ' + out);
} finally {
  fs.rmSync(profile, { recursive: true, force: true });
}
