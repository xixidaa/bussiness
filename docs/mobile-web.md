# 手机版、电脑版与微信小程序

## 版本和入口

1.7.5 从小程序 1.7.4（174，`f98d0bb`）及主分支接口 `fd3c3d5` 整合而来。手机 H5 和微信小程序都从 `miniprogram/src` 构建。看板、收款、台账、历史概览、经营分析和诊断共用页面与计算逻辑。电脑站保留在 `client/`，负责注册、Excel 导入导出、用户管理等功能。

| 访问方式 | 行为 |
| --- | --- |
| `/` | 有手动偏好时优先使用。默认手机进入 `/m/`，电脑留在原站 |
| `/m/` | 直接进入手机网页，内部使用哈希路由 |
| `/#dashboard`、`/#ledger`、`/#import`、`/#register` | 保留电脑站原书签或进入注册页 |
| 登录页、手机看板、电脑站导航 | 可切换版本，选择后可恢复自动识别 |

网页版在同一浏览器、同一站点共享登录。登录时签发固定 7 天的 Secure、HttpOnly、SameSite=Lax Cookie。浏览器本地只保存用于匹配当前会话的标识，其他页面换账号后旧表单会失效。网页提交必须来自同源。部署使用 HTTPS，本机调试可用 localhost 或 127.0.0.1。旧网页升级时可能需要重新登录一次。微信小程序仍使用独立的 Bearer 会话。

收款笔数沿用历史字段 `people`。电脑站导入兼容「收款人数」「人数」等旧表头。客单价只使用已记录收入，笔数为零时显示「—」。含估算的年度营业额单独显示其中的估算金额，变化拆解列出估算增减。默认从 2027 年 1 月起停止估算，按收款所属月判断，可在经营概览的分析设置里调整。

## 构建

从仓库根目录运行。使用 Node.js 22.13 或更新版本运行本地 SQLite 测试。

```sh
npm run install:all
npm test
npm run build
VITE_RECEIPT_API_ORIGIN=https://your-isolated-api.example npm run build:mp-weixin
```

- 根构建会检查依赖并依次生成电脑站和手机版。网站发布目录为 `client/dist`，其中必须同时存在 `index.html` 和 `m/index.html`。只运行 `npm run build:h5` 时产物留在 `miniprogram/dist/build/h5`。
- 微信产物位于 `miniprogram/dist/build/mp-weixin`。将示例域名换成相应环境的接口源，省略 `/api`。微信工具的配置和真机步骤见 [小程序文档](miniprogram.md)。网页接口始终使用当前网站的 `/api`。
- 联调源码时分别启动 `npm run dev:client` 和 `npm run dev:h5`，统一通过 `http://localhost:5173/` 和 `http://localhost:5173/m/` 访问。5173 将手机版转给 5174。完整验收使用下面的 Pages 环境，Express 仅提供部分本地接口。

## 本机独立验收

完成根构建后在仓库根目录执行。只将构建产物、函数和共享模块放入临时目录，使用随机初始化密码和本地 D1。控制台不需要登录 Cloudflare。

```sh
qa="$(mktemp -d)"
cp -R functions shared "$qa/"
ln -s "$PWD/client/dist" "$qa/site"
printf 'INITIAL_ADMIN_PASSWORD=%s\n' "$(node -p 'crypto.randomUUID()')" > "$qa/.dev.vars"
cd "$qa"
npx --yes wrangler@4.177.0 pages dev site --local --ip 127.0.0.1 --port 8798 \
  --d1 DB=88888888-8888-4888-8888-888888888888 --persist-to "$qa/test-db" \
  --compatibility-date=2026-06-08
```

浏览器打开 [本机手机版](http://127.0.0.1:8798/m/) 或 [电脑版注册](http://127.0.0.1:8798/#register)。测试只填虚构数据。重新构建后刷新网页即可。修改 `functions/` 或 `shared/` 后重新复制并重启服务。

在另一个终端从仓库根目录启动浏览器回归。以下示例使用本机 Chrome，也可通过 `BROWSER_EXECUTABLE` 指定其他 Chromium。脚本会新建一个测试账号并写入一笔虚构收款。

```sh
tools="$(mktemp -d)"
npm install --prefix "$tools" --no-audit --no-fund playwright-core@1.66.1
PLAYWRIGHT_MODULE="$tools/node_modules/playwright-core" \
BROWSER_EXECUTABLE="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
QA_ISOLATED_ENV=1 npm run test:mobile-web
```

该测试覆盖手机入口、共享登录、切换并记住版本、今日明细与刷新、指定日期和区间选项、恢复草稿、跨标签页退出。第一次保存到达服务器后有意中断响应，刷新后手动重试。测试会核对两次请求内容及编号一致，再从接口确认只入账 107.85 元、3 笔。随后用小程序的 Bearer 接口将金额改为 109.65 元，在 H5 台账确认更新，并检查网页注销后小程序会话仍有效。

## 发布前核对

1. 以 `main` 为发布分支，保留 `codex/wechat-miniprogram` 开发。核对生产分支、自动部署规则、可回退的部署号和在用微信版本。预览默认不绑定 D1，远程联调前按 [Pages 配置](../CLOUDFLARE_PAGES.md) 单独绑定测试库并核实实际数据库 ID。检查旧版预填的管理员口令是否已失效，必要时更新口令并撤销旧会话。
2. 在 iPhone Safari、Android Chrome、两端微信内置浏览器以及微信小程序真机验证键盘、底栏、日期弹层、筛选返回、深色图表点选和弱网重试。用相同测试账号跨端核对录入、追加、编辑、删除、日毛利、成本分摊及历史概览。用两个账号核对切换后草稿和日志隔离。
3. 核对经营分析。17 日 20.20 元、18 日 10.10 元，其余无数据时日均 15.15 元。1,000 元、25 笔加估算 50 元时营业额 1,050 元，客单价 40 元。年度样例从 327,141.23 元降至 313,912.38 元，笔数 −13,064.11 元、客单价 +496.70 元、估算 −661.44 元合计 −13,228.85 元。核对从指定月停估、历史补录及不限期。
4. 首次发布网站可设置构建变量 `VITE_MOBILE_AUTO=0`，先保留直接入口和手动选择。用原书签、手机入口和旧小程序核对只读数据。通过后去掉变量重新构建，启用首页自动识别。微信体验版与正式版按各自流程单独发布，记录对应提交、部署号和版本。
5. 若自动分流异常，使用上述开关重新构建。手动偏好和直接访问 `/m/` 不受开关影响。若有串账、重复收款或金额差异，立即暂停相关写入并保留请求编号，按 [Pages 回退说明](https://developers.cloudflare.com/pages/configuration/rollbacks/) 恢复兼容当前客户端的部署，保留已写入的账本数据。微信版本单独处理。
