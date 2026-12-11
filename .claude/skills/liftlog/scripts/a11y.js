// LiftLog の使いやすさ点検：全画面で ①44pt 未満のタップ領域 ②読み上げ用の名前が無い入力欄・ボタン を探す。
// 使い方: node a11y.js /path/to/index.html   問題が 0 なら "OK"、あれば一覧を出して終了コード 1。
// 偽データを使う（本人のデータは読まない）。
const { chromium, devices } = require('playwright');
const file = require('path').resolve(process.argv[2] || 'index.html');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { window.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + file);
  await p.evaluate(() => {
    const t0 = new Date(); t0.setDate(t0.getDate() - 60); let k = 0;
    for (let d = 0; d < 60; d += 2) {
      const dt = new Date(t0); dt.setDate(dt.getDate() + d); const iso = isoDate(dt);
      const t = DEFAULT_TEMPLATES[k++ % DEFAULT_TEMPLATES.length];
      data.sessions.push({ id: 'a' + d, date: iso, templateId: t.id, note: '', entries: t.items.map(it => ({ exerciseId: it.exerciseId, rir: 1, sets: Array.from({ length: it.sets }, () => ({ w: 40, r: 8 })) })) });
      data.body.push({ date: iso, weight: 70, waist: 80 });
    }
    recomputePRs();
  });
  const problems = [];
  const check = async (name, fn) => {
    await p.evaluate(fn); await p.waitForTimeout(80);
    const found = await p.evaluate(() => [...document.querySelectorAll('button,[data-action],a,input,select,summary')]
      .filter(e => e.offsetParent && e.type !== 'file')
      .flatMap(e => {
        const r = e.getBoundingClientRect(); const out = [];
        const isField = e.tagName === 'INPUT' || e.tagName === 'SELECT';
        const label = (e.getAttribute('aria-label') || (isField ? [...(e.labels || [])].map(l => l.textContent).join('') : e.textContent)).replace(/[^\p{L}\p{N}]/gu, '');
        const desc = (e.getAttribute('aria-label') || e.textContent || e.dataset.action || e.tagName).trim().slice(0, 20);
        if (r.width < 44 || r.height < 44) out.push(`小さい ${Math.round(r.width)}x${Math.round(r.height)} 「${desc}」`);
        if (!label) out.push(`名前なし ${e.outerHTML.slice(0, 70)}`);
        return out;
      }));
    [...new Set(found)].forEach(f => problems.push(`${name}: ${f}`));
  };
  for (const s of ['home', 'history', 'body', 'strength', 'muscles', 'plan', 'menu', 'settings', 'refs'])
    await check(s, new Function(`ui.screen = '${s}'; render();`));
  await check('waist', () => { ui.screen = 'body'; ui.bodyMode = 'waist'; render(); });
  await check('detail', () => { ui.screen = 'detail'; ui.detailId = sortedSessions()[0].id; render(); });
  await check('session', () => { actions.start({ id: DEFAULT_TEMPLATES[0].id }); });
  await check('session-open', () => { data.draft.entries[0].sets.push({ w: 40, r: 8 }); ui.openIndex = 0; render(); });
  // 重さの単位を選ぶ欄（バーベル以外の種目を lb にして、欄を開いた状態）
  await check('session-unit', () => { const i = data.draft.entries.findIndex(e => !BARBELL.has(e.exerciseId)); setExUnit(data.draft.entries[i].exerciseId, { unit: 'lb', step: 10 }); ui.openIndex = i; ui.unitOpen = 's' + i; render(); });
  // 修正画面の単位の欄（目盛りに合わせるボタンが出る刻みにして開く）
  await check('edit-unit', () => { ui.screen = 'detail'; ui.detailId = sortedSessions()[0].id; actions.editSession(); const ei = ui.editDraft.entries.findIndex(e => !BARBELL.has(e.exerciseId)); setExUnit(ui.editDraft.entries[ei].exerciseId, { unit: 'lb', step: 2.5 }); ui.unitOpen = 'e' + ei; render(); if (!document.querySelector('.snap-btn')) throw new Error('no snap button'); });
  if (errs.length) problems.push('JS エラー: ' + errs.join(' / '));
  console.log(problems.length ? problems.join('\n') : 'OK');
  await b.close();
  process.exit(problems.length ? 1 : 0);
})();
