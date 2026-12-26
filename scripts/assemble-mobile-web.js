import { cpSync, existsSync } from 'node:fs';

const web = new URL('../miniprogram/dist/build/h5/', import.meta.url);
const site = new URL('../client/dist/', import.meta.url);
for (const dir of [web, site]) {
  if (!existsSync(new URL('index.html', dir))) throw new Error('网页构建缺少入口 ' + dir.pathname);
}
cpSync(web, new URL('m/', site), { recursive: true });
