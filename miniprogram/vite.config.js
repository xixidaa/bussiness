import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { defineConfig } from 'vite';
import uni from '@dcloudio/vite-plugin-uni';

const require = createRequire(import.meta.url);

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

export default defineConfig(() => ({
  plugins: [uni()],
  css: process.env.UNI_PLATFORM === 'mp-weixin'
    ? { postcss: { plugins: [inlineWotIcons()] } }
    : {}
}));
