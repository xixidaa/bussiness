import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { defineConfig } from 'vite';
import uni from '@dcloudio/vite-plugin-uni';

const require = createRequire(import.meta.url);

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const buildVersion = readme.match(/^当前版本号 \*\*`(\d+\.\d+\.\d+)`\*\*。\r?$/m)?.[1];
if (!buildVersion) throw new Error('请在根目录 README.md 中填写微信小程序版本号');

function inlineWotIcons() {
  const file = require.resolve('@wot-ui/ui/components/wd-icon/iconfont.ttf');
  const source = `url("data:font/ttf;base64,${readFileSync(file).toString('base64')}") format("truetype")`;

  return {
    postcssPlugin: 'inline-wot-icons',
    AtRule: {
      'font-face'(rule) {
        const family = rule.nodes.find((node) => node.prop === 'font-family');
        if (family?.value.replace(/['"]/g, '') !== 'wd-icons') return;
        const [first, ...rest] = rule.nodes.filter((node) => node.prop === 'src');
        if (first) first.value = source;
        for (const declaration of rest) declaration.remove();
      }
    }
  };
}

// Use a local shadow instead of the framework's remote decorative image.
function offlineShadow() {
  return {
    postcssPlugin: 'receipt-local-shadow',
    Declaration(decl) {
      if (decl.value.includes('cdn.dcloud.net.cn/img/shadow-grey.png')) {
        decl.value = decl.value.replace(/url\([^)]*shadow-grey\.png[^)]*\)/g, 'linear-gradient(90deg, transparent, #0002)');
      }
    }
  };
}

export default defineConfig(() => ({
  plugins: [uni()],
  define: { __RECEIPT_BUILD_VERSION__: JSON.stringify(buildVersion) },
  css: process.env.UNI_PLATFORM === 'mp-weixin'
    ? { postcss: { plugins: [inlineWotIcons()] } }
    : { postcss: { plugins: [offlineShadow()] } },
  server: {
    port: 5174,
    strictPort: true,
    proxy: { '/api': { target: process.env.LOCAL_API_ORIGIN || 'http://localhost:3001', changeOrigin: false } }
  }
}));
