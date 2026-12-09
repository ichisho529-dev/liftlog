// LiftLog の速度テスト：2 年分（365 回のトレーニングと体重）の偽データを入れ、各画面の描画時間を測る。
// 使い方: node perf.js /path/to/index.html   目安：どの画面も 16ms（1 フレーム）未満
const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { window.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) }); });
  const p = await ctx.newPage(); const errs=[]; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + require('path').resolve(process.argv[2] || 'index.html'));
  const r = await p.evaluate(() => {
    const out = {};
    const t0 = new Date(); t0.setDate(t0.getDate() - 730);
    const tpls = data.customTemplates || DEFAULT_TEMPLATES;
    let k = 0;
    for (let d = 0; d < 730; d += 2) {
      const dt = new Date(t0); dt.setDate(dt.getDate() + d); const iso = isoDate(dt);
      const t = DEFAULT_TEMPLATES[k++ % DEFAULT_TEMPLATES.length];
      data.sessions.push({ id: 'p' + d, date: iso, templateId: t.id, note: '', entries: t.items.map(it => ({ exerciseId: it.exerciseId, rir: 1, sets: Array.from({ length: it.sets }, () => ({ w: 40 + (d / 20 | 0), r: 8 })) })) });
      data.body.push({ date: iso, weight: 74 - d / 100, waist: d % 7 ? undefined : 90 - d / 200 });
    }
    recomputePRs(); save();
    out.bytes = JSON.stringify(data).length;
    for (const [s, extra] of [['home'], ['history'], ['strength'], ['plan'], ['muscles'], ['body', { bodyTab: 'weight' }], ['body', { bodyTab: 'waist' }]]) {
      Object.assign(ui, { screen: s }, extra || {});
      const a = performance.now(); for (let i = 0; i < 5; i++) render(); out[s + (extra ? '/' + extra.bodyTab : '')] = ((performance.now() - a) / 5).toFixed(1) + 'ms';
    }
    const a = performance.now(); save(); out.save = (performance.now() - a).toFixed(1) + 'ms';
    const s0 = performance.now(); ui.screen="home"; render(); document.querySelector("[data-action=start]").click(); out.start = (performance.now() - s0).toFixed(1) + "ms " + ui.screen;
    const s1 = performance.now(); for (let i=0;i<5;i++) render(); out.session = ((performance.now() - s1)/5).toFixed(1) + "ms";
    return out;
  });
  console.log(JSON.stringify(r, null, 1), errs);
  await b.close();
})();
