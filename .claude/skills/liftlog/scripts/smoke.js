// LiftLog の乱打テスト：iPhone 14 の画面でボタンを無作為に押し、入力欄に変な値を入れて、
// JavaScript のエラーが出ないかを見る。
// 使い方: node smoke.js /path/to/index.html [回数=1500]
// エラーが 1 つでもあれば終了コード 1。通信は偽物に差し替える。
const { chromium, devices } = require('playwright');
const path = require('path');

const file = path.resolve(process.argv[2] || 'index.html');
const steps = Number(process.argv[3] || 1500);

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { window.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) }); });
  const p = await ctx.newPage();
  const errs = new Map();
  p.on('pageerror', e => errs.set(e.message, (errs.get(e.message) || 0) + 1));
  p.on('dialog', d => (Math.random() < .7 ? d.accept() : d.dismiss()).catch(() => {}));
  await p.goto('file://' + file);
  await p.evaluate(() => { window.startClockTimer = () => {}; HTMLAnchorElement.prototype.click = function () {}; });
  let seed = 1; const rnd = n => { seed = (seed * 16807) % 2147483647; return seed % n; };
  const skip = new Set(['importPick', 'clockTimer', 'testTimer']); // ファイル選択や外部アプリ起動は押さない
  for (let k = 0; k < steps; k++) {
    const n = await p.locator('[data-action]:visible').count();
    if (!n) continue;
    const el = p.locator('[data-action]:visible').nth(rnd(n));
    const act = await el.getAttribute('data-action').catch(() => null);
    if (skip.has(act)) continue;
    await el.click({ timeout: 1000 }).catch(() => {});
    if (rnd(10) === 0) {
      const inp = p.locator('input:visible'); const m = await inp.count();
      if (m) await inp.nth(rnd(m)).fill(['', '0', '-5', 'abc', '52,5', '999'][rnd(6)]).catch(() => {});
    }
  }
  console.log('sessions:', await p.evaluate(() => data.sessions.length));
  console.log(errs.size ? 'ERRORS: ' + JSON.stringify([...errs]) : 'NO ERRORS');
  await b.close();
  process.exit(errs.size ? 1 : 0);
})();
