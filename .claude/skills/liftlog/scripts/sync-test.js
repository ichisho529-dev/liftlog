// LiftLog の GitHub 同期の回帰テスト（データを消さないことの確認）。
// 使い方: node sync-test.js /path/to/index.html
// GitHub API は偽物に差し替えるので、本物のリポジトリや個人データには一切触れない。
// 1 つでも失敗したら終了コード 1。
const { chromium, devices } = require('playwright');
const path = require('path');

const file = path.resolve(process.argv[2] || 'index.html');

// 架空のサンプルデータ（本人の記録は使わない）
const sample = {
  version: 1,
  sessions: [
    { id: 's1', date: '2026-01-05', templateId: 'u1', note: '', entries: [{ exerciseId: 'bench', note: '', sets: [{ w: 50, r: 8 }, { w: 50, r: 8 }], rir: 2 }] },
    { id: 's2', date: '2026-01-07', templateId: 'l1', note: '', entries: [{ exerciseId: 'squat', note: '', sets: [{ w: 60, r: 6 }], rir: 1 }] },
  ],
  body: [{ date: '2026-01-05', weight: 70, bodyFat: null }],
  draft: null, customTemplates: null, customExercises: [], settings: {},
  deleted: { sessions: {}, body: {} }, syncFormat: 2,
};
const real = JSON.stringify(sample);

let failed = 0;
function check(name, ok, info) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + JSON.stringify(info)}`);
  if (!ok) failed++;
}

async function run(name, { local, remote, getStatus = 200, setup }) {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 14'] });
  await ctx.addInitScript(({ local, remote, getStatus }) => {
    if (!sessionStorage.getItem('init')) {
      sessionStorage.setItem('init', '1'); localStorage.clear();
      if (local !== null) localStorage.setItem('liftlog', local);
      localStorage.setItem('liftlog-gh-token', 'x'); localStorage.setItem('liftlog-gh-owner', 'o');
    }
    const enc = t => btoa(String.fromCharCode(...new TextEncoder().encode(t)));
    const dec = s => new TextDecoder().decode(Uint8Array.from(atob(s), c => c.charCodeAt(0)));
    window.__gh = { text: remote, sha: remote ? 's0' : null, puts: 0, gets: 0, getStatus };
    window.fetch = async (u, o = {}) => {
      if (!String(u).includes('api.github.com')) return { ok: true, status: 200, json: async () => ({}) };
      const g = window.__gh;
      if ((o.method || 'GET') === 'GET') {
        g.gets++;
        if (g.getStatus !== 200) return { ok: false, status: g.getStatus, json: async () => ({}) };
        if (g.text === null) return { ok: false, status: 404, json: async () => ({}) };
        return { ok: true, status: 200, json: async () => ({ sha: g.sha, content: enc(g.text) }) };
      }
      const body = JSON.parse(o.body); g.puts++;
      if (body.sha !== g.sha) return { ok: false, status: 409, json: async () => ({}) };
      g.text = dec(body.content); g.sha = 's' + g.puts;
      return { ok: true, status: 200, json: async () => ({ content: { sha: g.sha } }) };
    };
  }, { local, remote, getStatus });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.stack.split('\n').slice(0,3).join(' | ')));
  p.on('dialog', d => d.accept());
  await p.goto('file://' + file);
  const ev = (f, a) => p.evaluate(f, a);
  await ev(() => { data.settings.syncOwner = 'o'; save(); });
  await ev(() => requestSync(true)); await p.waitForTimeout(300);
  const R = () => ev(() => {
    const g = window.__gh; const r = g.text ? JSON.parse(g.text) : null;
    return { local: data.sessions.length, localBody: data.body.length, remote: r && r.sessions.length, remoteBody: r && r.body.length, fmt: r && r.syncFormat, puts: g.puts, gets: g.gets, remoteText: g.text };
  });
  try { if (setup) await setup(p, ev, R); }
  catch (e) { check(`${name}: setup ran`, false, e.message); }
  check(`${name}: no page errors`, errs.length === 0, errs);
  await b.close();
}

(async () => {
  await run('A 空の端末はGitHubから復元', { local: null, remote: real, setup: async (p, ev, R) => {
    const r = await R(); check('A local restored', r.local === 2 && r.localBody === 1, r);
    check('A remote not emptied', r.remote === 2, r);
  }});
  await run('B 壊れたローカルでも上書きしない', { local: '{broken', remote: real, setup: async (p, ev, R) => {
    const r = await R(); check('B remote kept', r.remote === 2, r);
  }});
  await run('C 読み込み失敗なら送らない', { local: JSON.stringify({ sessions: [], body: [] }), remote: real, getStatus: 500, setup: async (p, ev, R) => {
    const r = await R(); check('C no PUT when GET failed', r.puts === 0, r);
  }});
  await run('D 新しい形式なら送らない', { local: null, remote: JSON.stringify({ ...sample, syncFormat: 99 }), setup: async (p, ev, R) => {
    const r = await R(); check('D no PUT on newer syncFormat', r.puts === 0 && r.fmt === 99, r);
  }});
  await run('E 削除→取り消し', { local: real, remote: real, setup: async (p, ev, R) => {
    await ev(() => { ui.screen = 'history'; render(); actions.deleteSession({ id: 's1' }); });
    await ev(() => requestSync(true)); await p.waitForTimeout(200);
    let r = await R(); check('E delete reaches remote', r.remote === 1, r);
    await ev(() => requestSync(true)); r = await R(); check('E resync keeps deletion', r.local === 1 && r.remote === 1, r);
    await ev(() => actions.undo()); await p.waitForTimeout(300); await ev(() => requestSync(true));
    r = await R(); check('E undo restores both', r.local === 2 && r.remote === 2, r);
  }});
  await run('F 競合(409)でも両方残す', { local: real, remote: real, setup: async (p, ev, R) => {
    await ev(() => { const r = JSON.parse(__gh.text); r.body.push({ date: '2026-01-10', weight: 69.8, bodyFat: null }); __gh.text = JSON.stringify(r); __gh.sha = 'other'; });
    await ev(() => { data.body.push({ date: '2026-01-11', weight: 69.5, bodyFat: null }); save(); });
    await ev(() => requestSync(true)); await p.waitForTimeout(500);
    const r = await R(); const dates = JSON.parse(r.remoteText).body.map(x => x.date);
    check('F both edits merged', dates.includes('2026-01-10') && dates.includes('2026-01-11'), dates);
  }});
  // プランの設定：端末に無ければ GitHub から受け取る。端末にあれば端末を優先（架空の日付）
  const planR = { start: '2030-01-06', goal: '2030-06-01', pace: 0.7, goalText: '例' };
  await run('G プランは端末に無ければ受け取る', { local: real, remote: JSON.stringify({ ...sample, settings: { plan: planR } }), setup: async (p, ev, R) => {
    const r = await R(); const lp = await ev(() => data.settings.plan);
    check('G plan taken from GitHub', JSON.stringify(lp) === JSON.stringify(planR) && r.local === 2, { lp, r });
    check('G plan kept on GitHub', JSON.stringify(JSON.parse(r.remoteText).settings.plan) === JSON.stringify(planR), r.remoteText.slice(0, 300));
  }});
  const planL = { start: '2030-01-06', goal: '2030-05-01', pace: 0.5 };
  await run('H 端末のプランを優先', { local: JSON.stringify({ ...sample, settings: { plan: planL } }), remote: JSON.stringify({ ...sample, settings: { plan: planR } }), setup: async (p, ev, R) => {
    const r = await R(); const lp = await ev(() => data.settings.plan);
    check('H local plan wins', JSON.stringify(lp) === JSON.stringify(planL) && JSON.parse(r.remoteText).settings.plan.goal === '2030-05-01', { lp, remote: JSON.parse(r.remoteText).settings.plan });
  }});
  // 種目ごとの単位（lb）と刻み：入れ直した端末は GitHub の設定を受け取ってすぐ使う。送り返しても消さない
  const unitsR = { latpull: { unit: 'lb', step: 5 } };
  await run('I 単位の設定も復元', { local: null, remote: JSON.stringify({ ...sample, settings: { exUnits: unitsR } }), setup: async (p, ev, R) => {
    await ev(() => { data.sessions[0].note = 'x'; save(); requestSync(true); }); await p.waitForTimeout(300);
    const r = await R(); const rs = JSON.parse(r.remoteText);
    const u = await ev(() => ({ unit: unitOf('latpull'), step: findExercise('latpull').step, bench: unitOf('bench'), fmt: SYNC_FORMAT }));
    check('I units restored and applied', u.unit === 'lb' && u.step === 5 && u.bench === 'kg', u);
    check('I units kept on GitHub', JSON.stringify(rs.settings.exUnits) === JSON.stringify(unitsR) && rs.syncFormat === u.fmt && r.puts > 0, { s: rs.settings, f: rs.syncFormat, puts: r.puts });
  }});
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
  process.exit(failed ? 1 : 0);
})();
