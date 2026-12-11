// LiftLog のトレーニング判定ロジックの回帰テスト（重量アップ・停滞・推定1RMの変化など）。
// 使い方: node logic-test.js /path/to/index.html
// 架空のデータだけを使う。1 つでも失敗したら終了コード 1。
const { chromium, devices } = require('playwright');
const path = require('path');
const file = path.resolve(process.argv[2] || 'index.html');

const ses = (id, date, tid, ex, sets, rir = 1) => ({ id, date, templateId: tid, note: '', entries: [{ exerciseId: ex, note: '', sets, rir }] });
const S = (w, rs) => rs.map(r => ({ w, r }));

let failed = 0;
const check = (name, ok, info) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + JSON.stringify(info)}`); if (!ok) failed++; };

async function withData(sessions, fn) {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 14'] });
  await ctx.addInitScript(x => {
    if (!sessionStorage.getItem('i')) { sessionStorage.setItem('i', '1'); localStorage.clear(); localStorage.setItem('liftlog', x); }
    window.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
  }, JSON.stringify({ sessions, body: [], customTemplates: null }));
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + file);
  await fn(p);
  check('no page errors', errs.length === 0, errs);
  await b.close();
}

(async () => {
  // 重量アップ：重い種目は余力0なら据え置き、余力1〜2なら +1 段階・回数下限
  // （記録は前のメニュー U1 のもの。今のメニューの「水平」で始めて、前のメニューの記録が引き継がれることも確かめる）
  await withData([ses('a', '2026-12-01', 'u1', 'bench', S(60, [6, 6, 6]), 0)], async p => {
    const r = await p.evaluate(() => { actions.start({ id: 'horiz' }); return data.draft.entries[0]; });
    check('heavy + RIR0 → same weight', r.input.w === 60 && !r.autoUp, r.input);
  });
  await withData([ses('a', '2026-12-01', 'u1', 'bench', S(60, [6, 6, 6]), 1)], async p => {
    const r = await p.evaluate(() => { actions.start({ id: 'horiz' }); return data.draft.entries[0]; });
    check('heavy + RIR1 → auto +2.5kg × repMin', r.input.w === 62.5 && r.input.r === 4 && r.autoUp?.w === 60, r);
    const back = await p.evaluate(() => { actions.revertProgress({ i: 0 }); return data.draft.entries[0].input; });
    check('revert → previous weight', back.w === 60 && back.r === 6, back);
  });
  // 補助種目は余力0でも上げる
  await withData([ses('a', '2026-12-01', 'u1', 'cs_row', S(20, [12, 12, 12]), 0)], async p => {
    const r = await p.evaluate(() => { actions.start({ id: 'horiz' }); return data.draft.entries.find(e => e.exerciseId === 'cs_row').input; });
    check('accessory + RIR0 → still progresses', r.w === 22 && r.r === 8, r);
  });
  // 上限に届いていなければ据え置き
  await withData([ses('a', '2026-12-01', 'u1', 'bench', S(60, [6, 6, 4]), 1)], async p => {
    const r = await p.evaluate(() => { actions.start({ id: 'horiz' }); return data.draft.entries[0].input; });
    check('not all sets at top → same weight', r.w === 60, r);
  });
  // 停滞：同じ重さで3回、回数が増えていない
  await withData([
    ses('a', '2026-11-20', 'u1', 'bench', S(60, [6, 5, 4])), ses('b', '2026-11-27', 'u1', 'bench', S(60, [6, 5, 4])), ses('c', '2026-12-04', 'u1', 'bench', S(60, [6, 5, 4])),
  ], async p => {
    const st = await p.evaluate(() => stallOf('bench', findTemplate('horiz').items[0]));
    check('stall detected after 3 flat sessions', st && st.w === 60, st);
  });
  await withData([
    ses('a', '2026-11-20', 'u1', 'bench', S(60, [5, 4, 4])), ses('b', '2026-11-27', 'u1', 'bench', S(60, [6, 5, 4])), ses('c', '2026-12-04', 'u1', 'bench', S(60, [6, 5, 5])),
  ], async p => {
    const st = await p.evaluate(() => stallOf('bench', findTemplate('horiz').items[0]));
    check('no stall when reps are growing', st === null, st);
  });
  // 回数範囲が違う記録（前のメニュー U2 の軽いベンチ）は停滞の判定に混ぜない
  await withData([
    ses('a', '2026-11-20', 'u1', 'bench', S(60, [6, 5, 4])), ses('b', '2026-11-27', 'u2', 'bench', S(45, [10, 10, 9])), ses('c', '2026-12-04', 'u1', 'bench', S(60, [6, 5, 4])),
  ], async p => {
    const st = await p.evaluate(() => stallOf('bench', findTemplate('horiz').items[0]));
    check('other rep range is not mixed in', st === null, st);
  });
  // 停滞は2週間以上さかのぼって判定する（ベンチは1周に2回あるので回数で区切らない）。2セットの日と3セットの日はセット数をそろえて比べる
  await withData([
    ses('a', '2026-12-01', 'horiz', 'bench', S(60, [5, 5, 5])), ses('b', '2026-12-04', 'vert', 'bench', S(60, [5, 5])), ses('c', '2026-12-06', 'x', 'bench', S(60, [5, 5, 5])),
    ses('d', '2026-12-11', 'horiz', 'bench', S(60, [5, 5, 5])), ses('e', '2026-12-15', 'vert', 'bench', S(60, [6, 6])),
  ], async p => {
    const st = await p.evaluate(() => stallOf('bench', findTemplate('horiz').items[0]));
    check('no stall when a 2-set day beats the same sets of a 3-set day', st === null, st);
  });
  await withData([
    ses('a', '2026-12-01', 'horiz', 'bench', S(60, [5, 5, 4])), ses('b', '2026-12-04', 'vert', 'bench', S(60, [5, 5])), ses('c', '2026-12-08', 'horiz', 'bench', S(60, [5, 5, 4])),
    ses('d', '2026-12-11', 'vert', 'bench', S(60, [5, 5])), ses('e', '2026-12-15', 'horiz', 'bench', S(60, [5, 5, 4])),
  ], async p => {
    const st = await p.evaluate(() => stallOf('bench', findTemplate('vert').items[1]));
    check('stall detected after 2 flat weeks of twice-weekly bench', st && st.w === 60 && st.n === 5, st);
  });
  await withData([
    ses('a', '2026-12-01', 'horiz', 'bench', S(60, [5, 5, 4])), ses('b', '2026-12-04', 'vert', 'bench', S(60, [5, 5])), ses('c', '2026-12-08', 'horiz', 'bench', S(60, [5, 5, 4])),
  ], async p => {
    const st = await p.evaluate(() => stallOf('bench', findTemplate('horiz').items[0]));
    check('no stall within less than 2 weeks', st === null, st);
  });
  // 2回目のベンチ（垂直の日・2セット）：同じ回数範囲の記録をつなぐ。3セットの記録からは上げ、2セットの記録から3セットの日へは上げない
  await withData([ses('a', '2026-12-01', 'horiz', 'bench', S(60, [6, 6, 6]), 1)], async p => {
    const r = await p.evaluate(() => { actions.start({ id: 'vert' }); return data.draft.entries[1]; });
    check('vertical-day bench continues from the horizontal day (+2.5kg)', r.exerciseId === 'bench' && r.input.w === 62.5 && r.input.r === 4, r);
  });
  await withData([ses('a', '2026-12-01', 'vert', 'bench', S(60, [6, 6]), 1)], async p => {
    const r = await p.evaluate(() => { actions.start({ id: 'horiz' }); return data.draft.entries[0]; });
    check('a 2-set record does not raise the 3-set day', r.input.w === 60 && !r.autoUp, r);
  });
  // 推定1RMの4週間の変化：28日以上前の2回の高い方 vs それより後の直近2回の高い方
  await withData([], async p => {
    const ch = await p.evaluate(() => e1rmChange([
      { date: '2026-10-20', v: 70 }, { date: '2026-10-27', v: 72 }, { date: '2026-11-24', v: 66 }, { date: '2026-12-01', v: 64 },
    ]));
    check('e1rmChange uses smoothed points', Math.abs(ch - (66 - 72) / 72 * 100) < 0.01, ch);
    const none = await p.evaluate(() => e1rmChange([{ date: '2026-11-24', v: 66 }, { date: '2026-12-01', v: 64 }]));
    check('e1rmChange null without 4 weeks of data', none === null, none);
    const j = await p.evaluate(() => [strengthJudge(-3).text, strengthJudge(-6).text, strengthJudge(-9).text]);
    check('strengthJudge thresholds', j.join() === '維持,やや低下,低下', j);
    // 睡眠：直近7日に3日以上の記録があるときだけ平均を出す（7日より前は数えない）
    const sl = await p.evaluate(() => {
      const keep = data.body; const res = [];
      data.body = [{ date: addDays(today(), -1), sleep: 6 }, { date: addDays(today(), -2), sleep: 6.5 }]; res.push(sleepAvg());
      data.body.push({ date: addDays(today(), -3), sleep: 5.5 }, { date: addDays(today(), -9), sleep: 2 }); res.push(sleepAvg());
      data.body = keep; return res;
    });
    check('sleepAvg needs 3 days in last 7', sl[0] === null && sl[1].n === 3 && Math.abs(sl[1].avg - 6) < 1e-9, sl);
    const st = await p.evaluate(() => [stepsFor(150, 70), stepsFor(150, 60)]);
    check('stepsFor: 150kcal ≈ 7500 steps at 70kg (3 MET @100spm), more when lighter', st[0] === 7500 && st[1] > st[0], st);
    // ゴールの見込み：7日平均の線の傾きから到達日を出す
    const fc = await p.evaluate(() => {
      const mk = (perDay, n = 21, start = 70) => Array.from({ length: n }, (_, k) => ({ date: addDays('2030-01-01', k), w: 0, t: start + perDay * k }));
      return {
        ontime: goalForecast(mk(-0.06), 60, '2030-07-31'),
        late: goalForecast(mk(-0.02), 60, '2030-07-31'),
        flat: goalForecast(mk(0), 60, '2030-07-31'),
        reached: goalForecast(mk(-0.05, 21, 59.8), 60, '2030-07-31'),
        short: goalForecast(mk(-0.06, 5), 60, '2030-07-31'),
      };
    });
    check('goalForecast states', fc.ontime.state === 'ontime' && fc.late.state === 'late' && fc.flat.state === 'flat' && fc.reached.state === 'reached' && fc.short === null, fc);
    check('goalForecast eta/need', fc.ontime.eta < '2030-07-31' && fc.late.eta > '2030-07-31' && fc.late.needPct > 0 && Math.abs(fc.ontime.weekPct - 0.06 * 7 / (70 - 0.06 * 20) * 100) < 0.01, fc);
    // プラン：個人の日付・体重はコードに書かず、設定（data.settings.plan）と記録から作る。最後の8週間が「仕上げ」
    const pl = await p.evaluate(() => {
      const keep = { plan: data.settings.plan, body: data.body, sessions: data.sessions }, res = {};
      res.noStartW = DEFAULT_TEMPLATES.concat(RETIRED_TEMPLATES).every(t => t.items.every(i => !i.startW));
      data.settings.plan = undefined; res.fresh = plan();
      data.settings.plan = { start: '2030-01-07', goal: '2030-07-31', goalText: 'テスト' }; res.set = plan();
      data.settings.plan = { start: '2030-01-07', goal: '2030-03-01' }; res.short = plan();
      data.settings.plan = { start: '2030-01-07' }; res.unset = plan();
      data.settings.plan = undefined; data.sessions = [];
      data.body = [{ date: '2030-02-03', weight: 80 }, { date: '2030-02-05', weight: 79 }, { date: '2030-02-20', weight: 77 }];
      res.auto = plan(); res.autoW = planStartWeight();
      data.settings.plan = { start: '2030-02-10' }; res.laterW = planStartWeight();
      data.settings.plan = keep.plan; data.body = keep.body; data.sessions = keep.sessions;
      return res;
    });
    check('no personal numbers in code: startW only 0, no built-in goal date', pl.noStartW && !pl.fresh.isSet && !pl.fresh.goalText, pl.fresh);
    check('plan from settings: last 8 weeks = finish, short plan = 1 phase, unset goal = +26 weeks',
      pl.set.isSet && pl.set.goalText === 'テスト' && pl.set.phases.length === 2 && pl.set.phases[0].from === '2030-01-07' && pl.set.phases[0].to === '2030-06-05'
      && pl.set.phases[1].from === '2030-06-06' && pl.set.phases[1].to === '2030-07-31'
      && pl.short.phases.length === 1 && pl.short.phases[0].to === '2030-03-01'
      && !pl.unset.isSet && pl.unset.goal === '2030-07-08', pl);
    check('plan start = first record, start weight = first-week average (else first weight after start)',
      pl.auto.start === '2030-02-03' && Math.abs(pl.autoW - 79.5) < 1e-9 && pl.laterW === 77, pl);
    const e = await p.evaluate(() => [e1rm(100, 1), e1rm(100, 5), e1rm(100, 10), e1rm(100, 11), e1rm(0, 5)]);
    check('e1rm: 1rep=weight, Epley ≤10, null >10', e[0] === 100 && Math.abs(e[1] - 116.667) < 0.01 && Math.abs(e[2] - 133.333) < 0.01 && e[3] === null && e[4] === null, e);
    // 減量ペース：設定の値（0.5〜1%の選択肢）を使い、選んでいなければ0.5%。「減りが少なめ」の線は目標の半分
    const pc = await p.evaluate(() => {
      const keep = { plan: data.settings.plan, body: data.body, sessions: data.sessions }, res = {};
      data.sessions = []; data.body = [{ date: '2030-01-07', weight: 70 }];
      data.settings.plan = { start: '2030-01-07', goal: '2030-07-31' }; res.def = plan().pace; const w5 = planWeeks();
      data.settings.plan = { start: '2030-01-07', goal: '2030-07-31', pace: 0.7 }; res.phases7 = plan().phases.map(x => x.pace); const w7 = planWeeks();
      data.settings.plan = { start: '2030-01-07', goal: '2030-07-31', pace: 3 }; res.bad = plan().pace;
      res.slow = [slowPct(0.5), slowPct(0.7), slowPct(1)];
      res.n = w7.length; res.last7 = w7[w7.length - 1].target; res.last5 = w5[w5.length - 1].target;
      data.settings.plan = keep.plan; data.body = keep.body; data.sessions = keep.sessions;
      return res;
    });
    check('pace from settings (default 0.5, invalid → 0.5), all phases use it', pc.def === 0.5 && pc.bad === 0.5 && pc.phases7.join() === '0.7,0.7', pc);
    check('weekly targets compound at the chosen pace',
      pc.n === 30 && Math.abs(pc.last7 - 70 * Math.pow(0.993, 29)) < 1e-9 && Math.abs(pc.last5 - 70 * Math.pow(0.995, 29)) < 1e-9, pc);
    check('slow line = half the pace', pc.slow.join() === '0.25,0.35,0.5', pc.slow);
    // 残り4週間の追い上げ：今週の計画の体重より1kg以上重いときだけ。それより前・1kg未満は出さない
    const cu = await p.evaluate(() => {
      const keep = data.settings.plan, res = {};
      const f = now => ({ state: 'late', now, weekPct: 0.3, needPct: 0.9 });
      data.settings.plan = { start: addDays(today(), -120), goal: addDays(today(), 20), pace: 0.7 };
      let weeks = planWeeks(), wk = weeks.find(x => x.mon === mondayOf(today()));
      res.behind = catchUp(f(wk.target + 1.5), weeks); res.close = catchUp(f(wk.target + 0.5), weeks);
      data.settings.plan = { start: addDays(today(), -120), goal: addDays(today(), 60), pace: 0.7 };
      weeks = planWeeks(); wk = weeks.find(x => x.mon === mondayOf(today()));
      res.early = catchUp(f(wk.target + 1.5), weeks);
      data.settings.plan = keep;
      return res;
    });
    check('catch-up only in the last 4 weeks and ≥1kg behind',
      cu.behind && Math.abs(cu.behind.behind - 1.5) < 1e-9 && cu.behind.extra > 0 && cu.close === null && cu.early === null, cu);
    // 自重の種目：推定1RMは体重＋追加の重り。体重はその日→前の最後→後の最初の記録
    const bw = await p.evaluate(() => {
      const keep = { body: data.body, sessions: data.sessions }, res = {};
      data.body = [{ date: '2030-01-05', weight: 72 }, { date: '2030-01-10', weight: 70, bodyFat: 20 }, { date: '2030-01-12', weight: null, waist: 80 }];
      res.on = [bodyWeightOn('2030-01-01'), bodyWeightOn('2030-01-05'), bodyWeightOn('2030-01-09'), bodyWeightOn('2030-01-12')];
      res.pull = setE1rm('pullup', { w: 0, r: 5 }, '2030-01-10'); res.pullAdd = setE1rm('pullup', { w: 10, r: 1 }, '2030-01-10');
      res.bench = setE1rm('bench', { w: 60, r: 5 }, '2030-01-10');
      data.sessions = [{ id: 'p1', date: '2030-01-10', templateId: 'vert', note: '', entries: [{ exerciseId: 'pullup', note: '', sets: [{ w: 0, r: 6 }, { w: 0, r: 5 }], rir: 1 }] }];
      res.series = e1rmSeries('pullup'); res.reps = lastBwReps('pullup');
      data.body = []; res.noBody = setE1rm('pullup', { w: 0, r: 5 }, '2030-01-10');
      res.loads = [bwGoalLoads(60.9), bwGoalLoads(62.5)];
      data.body = keep.body; data.sessions = keep.sessions;
      return res;
    });
    check('bodyweight lifts: e1RM = body weight + added weight (nearest weight record), none without weights',
      bw.on.join() === '72,72,72,70' && Math.abs(bw.pull - 70 * (1 + 5 / 30)) < 1e-9 && bw.pullAdd === 80 && Math.abs(bw.bench - 70) < 1e-9
      && bw.series.length === 1 && Math.abs(bw.series[0].v - 70 * 1.2) < 1e-9 && bw.reps.r === 6 && bw.noBody === null, bw);
    check('3×5 loads: bench rounds body weight up to 2.5kg, pull-up = body weight', bw.loads[0].bench === 62.5 && bw.loads[0].pullup === 60.9 && bw.loads[1].bench === 62.5, bw.loads);
    // テストの週：目標日の12週前・4週前の週、前日・当日。目標日を入れていなければ出さない
    const tw = await p.evaluate(() => {
      const keep = data.settings.plan, t = today(), res = {};
      const at = d => { data.settings.plan = { start: addDays(t, -150), goal: addDays(t, d) }; const w = testWeek(); return w ? w.name : null; };
      res.names = [at(84), at(28), at(9), at(3), at(2), at(1), at(0), at(10), at(50), at(98)];
      res.cards = [9, 2, 1, 28].map(d => { at(d); return testCard(); });
      data.settings.plan = { start: addDays(t, -150) }; res.unset = testWeek();
      data.settings.plan = { start: addDays(t, -150), goal: t }; data.body = [{ date: addDays(t, -1), weight: null, abs: 1 }];
      res.photo = photoCard().includes('目標日の写真');
      data.body = [{ date: t, weight: null, abs: 2 }]; res.photoDone = photoCard() === '';
      data.body = []; data.settings.plan = keep;
      return res;
    });
    check('test weeks: 12 and 4 weeks before, taper 9–3 days before, rest 2 days, the goal day; none without a goal',
      tw.names.join() === '中間テストの週,リハーサルの週,本番前の調整,本番前の調整,あさってが本番,明日が本番,本番,,,' && tw.unset === null, tw);
    check('taper card: half the sets, then 2 rest days; rehearsal = same day bench → pull-ups',
      tw.cards[0].includes('セット数を半分') && tw.cards[1].includes('今日と明日は休み') && tw.cards[2].includes('今日は休み')
      && tw.cards[3].includes('水平の日にベンチ') && tw.cards[3].includes('どちらも3セット'), tw.cards);
    check('goal day asks for a photo even if one was taken this month', tw.photo && tw.photoDone, tw);
  });
  // メニュー（2026-12-10〜）：水平→垂直→脚の3日。週のセット数（補助0.5）と、前のメニューからローテーションを引き継ぐこと
  await withData([], async p => {
    const r = await p.evaluate(() => {
      const res = {};
      res.mains = mainTemplates().map(t => t.id); res.mins = minTemplates().map(t => t.id);
      const { cells } = muscleMatrix();
      res.vol = Object.fromEntries(MUSCLES.map(m => [m, cells[m].reduce((a, v) => a + v, 0)]));
      const S = (id, date, tid) => ({ id, date, templateId: tid, note: '', entries: [] });
      const nx = list => { data.sessions = list; return nextTemplateId(); };
      res.next = {
        none: nx([]), u1: nx([S('a', '2026-12-08', 'u1')]), u2: nx([S('a', '2026-12-08', 'u2')]),
        l1: nx([S('a', '2026-12-08', 'l1')]), l2: nx([S('a', '2026-12-08', 'l2')]),
        u1thenX: nx([S('a', '2026-12-08', 'u1'), S('b', '2026-12-09', 'x')]),
        horiz: nx([S('a', '2026-12-08', 'u1'), S('b', '2026-12-10', 'horiz')]),
        vert: nx([S('a', '2026-12-11', 'vert')]), legs: nx([S('a', '2026-12-12', 'legs')]),
      };
      data.sessions = [];
      res.e1rmIds = e1rmExerciseIds();
      const v = findTemplate('vert');
      res.vert = v.items.slice(0, 2).map(i => `${i.exerciseId}:${i.repMin}-${i.repMax}`).join();
      const h = findTemplate('horiz');
      res.horiz = h.items.slice(0, 2).map(i => `${i.exerciseId}:${i.sets}x${i.repMin}-${i.repMax}`).join();
      res.minIds = minTemplates().map(t => t.items.map(i => i.exerciseId).join('+')).join();
      res.warm = firstHeavyIndex(v); res.rest = restSeconds(v.items[0]);
      return res;
    });
    check('menu: 3-day rotation horiz → vert → legs, minimum X/Y', r.mains.join() === 'horiz,vert,legs' && r.mins.join() === 'x,y', r);
    check('menu: weekly sets per rotation (fractional)',
      JSON.stringify(r.vol) === JSON.stringify({ 胸: 10, 背中: 10, 肩: 10, 二頭: 7, 三頭: 7, 四頭: 3, '尻・ハム': 6.5, 腹: 8 }), r.vol);
    check('rotation continues from the old menu (U1→vert, U2→legs, L1/L2→horiz, X does not advance)',
      r.next.none === 'horiz' && r.next.u1 === 'vert' && r.next.u2 === 'legs' && r.next.l1 === 'horiz' && r.next.l2 === 'horiz'
      && r.next.u1thenX === 'vert' && r.next.horiz === 'vert' && r.next.vert === 'legs' && r.next.legs === 'horiz', r.next);
    check('e1RM strip follows the heavy lifts of the menu', r.e1rmIds.join() === 'bench,pullup,ohp,squat', r.e1rmIds);
    check('vertical day: pull-ups first (4–8, heavy: 3-min rest), then bench; warm-up goes to bench', r.vert === 'pullup:4-8,bench:4-6' && r.warm === 1 && r.rest === 180, r);
    check('horizontal day: bench 3 sets, then pull-ups 2 sets in the same range', r.horiz === 'bench:3x4-6,pullup:2x4-8', r.horiz);
    check('minimum lines: one leg lift + bench + pull-ups', r.minIds === 'squat+bench+pullup,deadlift+bench+pullup', r.minIds);
  });
  // 前のメニュー（U1）の記録：名前はそのまま、回数範囲が同じなら古い最低ラインXより新しいU1を「前回」にする。一覧には出さない
  await withData([ses('a', '2026-12-06', 'x', 'bench', S(60, [6, 6, 6])), ses('b', '2026-12-08', 'u1', 'bench', S(62.5, [6, 5, 5]))], async p => {
    const r = await p.evaluate(() => ({
      name: findTemplate('u1').name, last: lastRecordOf('bench', findTemplate('horiz').items[0]).date,
      listed: data.templates.some(t => t.id === 'u1'), hist: renderHistory().includes('U1 ベンチ'),
    }));
    check('old menu records: name kept, newest same-range record used, not listed', r.name === 'U1 ベンチ' && r.last === '2026-12-08' && !r.listed && r.hist, r);
  });
  // 週の回数：3回で達成、4回で満点。同じ日に2つ記録しても1回
  await withData([], async p => {
    const r = await p.evaluate(() => {
      const wk = weekDates(0), res = {};
      const S = (id, date) => ({ id, date, templateId: 'x', note: '', entries: [] });
      data.sessions = wk.slice(0, 2).map((d, i) => S('a' + i, d)); res.two = renderWeek();
      data.sessions = wk.slice(0, 3).map((d, i) => S('b' + i, d)); res.three = renderWeek();
      data.sessions = wk.slice(0, 4).map((d, i) => S('c' + i, d)); res.four = renderWeek();
      data.sessions = [S('d1', wk[0]), S('d2', wk[0])]; res.hist = renderHistory();
      data.sessions = []; return res;
    });
    check('weekly mark: 2 → "3回で達成", 3 → 達成, 4 → 満点',
      r.two.includes('>3回で達成<') && !r.two.includes('goal') && r.three.includes('>達成<') && r.three.includes('goal') && r.four.includes('>満点<'), r);
    check('history week counts days, not sessions', r.hist.includes('1/4回'), r.hist.slice(0, 400));
  });
  // 食事の目安：たんぱく質は減量中なので体重×2.0〜2.4g（5g単位）。70kg なら 140〜170g
  await withData([], async p => {
    const html = await p.evaluate(() => { data.body = [{ date: today(), weight: 70 }]; const h = nutritionCard(); data.body = []; return h; });
    check('protein target: body weight × 2.0–2.4 g', html.includes('140〜170g'), html.slice(0, 300));
  });
  // 部位の内訳：初期メニューでは肩の後ろだけが「補助だけ」、他はカバー。ハムはスクワットで数えない
  await withData([], async p => {
    const c = await p.evaluate(() => {
      const cov = subpartCoverage();
      const noHam = subpartCoverage([{ items: [{ exerciseId: 'squat', sets: 3 }] }]).find(x => x.sub === 'ハム');
      return { gaps: cov.filter(x => x.state !== 'ok').map(x => x.part + x.sub + ':' + x.state), noHam: noHam.state };
    });
    check('subpart coverage: only rear delt is assist-only', c.gaps.join() === '肩後ろ:assist' && c.noHam === 'none', c);
  });
  // 重さの単位（lb）：記録はいつも kg。入力欄・提案・表示だけ lb。kg で打っていた記録は刻みの目盛りに合わせる
  // 59kg は 130.07lb → 目盛り 130lb に合わせ、+10lb で 140lb（= 63.5kg で記録）
  await withData([ses('a', '2030-01-01', 'vert', 'latpull', S(59, [12, 12]), 1)], async p => {
    const r = await p.evaluate(() => {
      const res = {};
      setExUnit('latpull', { unit: 'lb', step: 10 });
      actions.start({ id: 'vert' });
      const i = data.draft.entries.findIndex(e => e.exerciseId === 'latpull'), e = data.draft.entries[i];
      res.start = { w: e.input.w, r: e.input.r, back: e.autoUp?.w };
      ui.openIndex = i; const h = renderSession();
      res.ui = { btn: h.includes('data-action="unitOpen"') && h.includes('LB ▾'), aria: h.includes('aria-label="重さ（lb）"'), auto: h.includes('+10lb'), prev: h.includes('前回 130.1×12 130.1×12 lb') };
      ui.openIndex = data.draft.entries.findIndex(x => x.exerciseId === 'bench'); const hb = renderSession(); ui.openIndex = i;
      res.benchLabel = hb.includes('<label>KG</label>') && !hb.includes('data-action="unitOpen"'); // ベンチ（バーベル）は kg のまま、単位のボタンも出さない
      actions.addSet({ i }); res.saved = e.sets[0].w;
      res.chip = renderSession().includes('140×8');
      actions.step({ i, f: 'w', d: 1 }); res.stepped = e.input.w;
      actions.setUnit({ id: 'latpull', u: 'kg' }); res.toKg = { w: e.input.w, unit: unitOf('latpull'), step: findExercise('latpull').step, units: data.settings.exUnits ?? null };
      actions.setUnit({ id: 'bench', u: 'lb' }); res.benchUnit = unitOf('bench');
      return res;
    });
    check('lb: start input snaps old kg record to the grid, auto +10lb', r.start.w === 140 && r.start.r === 8 && r.start.back === 130, r.start);
    check('lb: weight heading is a unit button with an lb label; previous record in lb', r.ui.btn && r.ui.aria && r.ui.auto && r.ui.prev && r.benchLabel, { ...r.ui, bench: r.benchLabel });
    check('lb: set is stored in kg (140lb → 63.5kg) and shown in lb', r.saved === 63.5 && r.chip, r);
    check('lb: ± moves by the lb step', r.stepped === 150, r.stepped);
    check('lb → kg: input converted (150lb → 68.04kg), override removed', r.toKg.w === 68.04 && r.toKg.unit === 'kg' && r.toKg.step === 2.5 && r.toKg.units === null, r.toKg);
    check('barbell exercises stay kg', r.benchUnit === 'kg', r.benchUnit);
  });
  // 自動で上げたままの欄は、単位・刻みを変えるとその刻みで上げ直す（kg の +2.5 を lb に直した半端な数にしない）
  await withData([ses('a', '2030-01-01', 'vert', 'latpull', S(59, [12, 12]), 1)], async p => {
    const r = await p.evaluate(() => {
      actions.start({ id: 'vert' });
      const i = data.draft.entries.findIndex(e => e.exerciseId === 'latpull'), e = data.draft.entries[i], res = {};
      res.kg = { w: e.input.w, back: e.autoUp.w };
      actions.setUnit({ id: 'latpull', u: 'lb' }); res.lb = { w: e.input.w, back: e.autoUp.w, step: findExercise('latpull').step };
      actions.setStep({ id: 'latpull', v: 5 }); res.lb5 = { w: e.input.w, back: e.autoUp.w, saved: clone(data.settings.exUnits) };
      actions.revertProgress({ i }); res.reverted = e.input.w;
      return res;
    });
    check('kg auto-up first (59 → 61.5)', r.kg.w === 61.5 && r.kg.back === 59, r.kg);
    check('switch to lb while auto-up: 130 → 140lb (step 10)', r.lb.w === 140 && r.lb.back === 130 && r.lb.step === 10, r.lb);
    check('step 5lb: auto-up becomes 135lb and is saved per exercise', r.lb5.w === 135 && r.lb5.back === 130 && r.lb5.saved?.latpull?.unit === 'lb' && r.lb5.saved.latpull.step === 5, r.lb5);
    check('revert in lb → 130lb', r.reverted === 130, r.reverted);
  });
  // 停滞：lb の記録でも同じ重さとして数え、1割下げる候補は lb の目盛りで出す（120lb → 110lb）
  await withData([
    ses('a', '2030-01-01', 'vert', 'latpull', S(54.43, [10, 9])), ses('b', '2030-01-08', 'vert', 'latpull', S(54.43, [10, 9])), ses('c', '2030-01-15', 'vert', 'latpull', S(54.43, [10, 9])),
  ], async p => {
    const r = await p.evaluate(() => {
      setExUnit('latpull', { unit: 'lb', step: 10 });
      actions.start({ id: 'vert' });
      const i = data.draft.entries.findIndex(e => e.exerciseId === 'latpull');
      ui.openIndex = i; const h = renderSession();
      return { start: data.draft.entries[i].input.w, stall: h.includes('120lbで2週間伸びていない'), down: h.includes('data-action="stallReset" data-i="' + i + '" data-w="110"') };
    });
    check('lb stall: detected, shown as 120lb, suggests 110lb', r.start === 120 && r.stall && r.down, r);
  });
  // 記録の修正画面：lb の種目は lb で出し、打ち直した欄だけ kg に直す（触っていないセットは kg のまま変わらない）
  await withData([{ id: 's1', date: '2030-01-01', templateId: 'vert', note: '', entries: [{ exerciseId: 'latpull', note: '', rir: 1, sets: [{ w: 63.5, r: 10 }, { w: 63.5, r: 9 }] }] }], async p => {
    const r = await p.evaluate(() => {
      setExUnit('latpull', { unit: 'lb', step: 10 });
      ui.detailId = 's1'; ui.screen = 'detail'; const detail = renderDetail();
      actions.editSession(); const edit = renderDetail();
      ui.editDraft.entries[0].sets[1].w = '150'; // 2セット目だけ打ち直す（入力欄の値は文字）
      const redraw = renderDetail();
      actions.saveEdit();
      return { detail: detail.includes('140×10  140×9 lb'), head: edit.includes('LB ▾') && edit.includes('value="140"'), redraw: redraw.includes('value="150"'), sets: data.sessions[0].entries[0].sets.map(x => x.w) };
    });
    check('detail and edit screens in lb; edited set → kg, untouched set unchanged', r.detail && r.head && r.redraw && r.sets[0] === 63.5 && r.sets[1] === 68.04, r);
  });
  // これまでの記録を lb の目盛りに合わせる：1.2lb 以内の端数だけ直す（W も）。取り消しで元に戻る
  // 59kg=130.07lb→130、68kg=149.91lb→150、W 27kg=59.52lb→60。57kg=125.66lb は10lb刻みでは離れすぎ（5lb刻みなら125）。58.97kg は130lbちょうど
  const lat = (id, date, sets, warmups) => ({ id, date, templateId: 'vert', note: '', entries: [{ exerciseId: 'latpull', note: '', rir: 1, sets, ...(warmups ? { warmups } : {}) }] });
  await withData([lat('s1', '2030-01-01', [{ w: 59, r: 10 }, { w: 68, r: 8 }]), lat('s2', '2030-01-08', [{ w: 57, r: 10 }]), lat('s3', '2030-01-15', [{ w: 58.97, r: 10 }], [{ w: 27, r: 10 }])], async p => {
    const r = await p.evaluate(() => {
      const ws = () => sortedSessions().reverse().map(s => s.entries[0].sets.map(x => x.w).concat((s.entries[0].warmups || []).map(x => 'W' + x.w)).join('/')).join(' ');
      const res = {};
      res.kgCount = offGridCount('latpull'); // kg のときは出さない
      setExUnit('latpull', { unit: 'lb', step: 10 });
      res.count = offGridCount('latpull'); res.btn = unitPickHtml('latpull').includes('記録を10lb刻みに直す') && unitPickHtml('latpull').includes('端数 3セット');
      actions.snapRecords({ id: 'latpull' }); res.after = ws(); res.left = offGridCount('latpull');
      actions.undo(); res.undone = ws();
      actions.setStep({ id: 'latpull', v: 5 }); res.count5 = offGridCount('latpull');
      return res;
    });
    check('snap: counts only near-grid kg records (lb only)', r.kgCount === 0 && r.count === 3 && r.btn, r);
    check('snap: 59→58.97 (130lb), 68→68.04 (150lb), W 27→27.22 (60lb); 57 and exact values untouched', r.after === '58.97/68.04 57 58.97/W27.22' && r.left === 0, r.after);
    check('snap: undo restores', r.undone === '59/68 57 58.97/W27', r.undone);
    check('snap: 5lb step also catches 57kg (→125lb)', r.count5 === 4, r.count5);
  });
  // 修正画面でも単位を選べる：見出しのボタンから lb にして、目盛りに合わせる。打ち直した欄は単位を変えても値を保つ
  await withData([lat('s1', '2030-01-01', [{ w: 59, r: 10 }, { w: 68, r: 8 }]), lat('s2', '2030-01-08', [{ w: 57, r: 10 }])], async p => {
    const r = await p.evaluate(() => {
      const res = {};
      ui.screen = 'detail'; ui.detailId = 's1'; actions.editSession();
      res.head = renderDetail().includes('data-action="unitOpen" data-k="e0"');
      actions.unitOpen({ k: 'e0' }); res.panel = renderDetail().includes('class="unit-pick"');
      actions.setUnit({ id: 'latpull', u: 'lb' }); const h = renderDetail(); res.lb = h.includes('value="130.1"') && h.includes('value="149.9"') && h.includes('端数 2セット');
      actions.snapRecords({ id: 'latpull' }); const h2 = renderDetail(); res.form = h2.includes('value="130"') && h2.includes('value="150"');
      actions.cancelEdit(); res.kept = data.sessions.find(s => s.id === 's1').entries[0].sets.map(x => x.w).join('/');
      ui.detailId = 's2'; actions.editSession();
      ui.editDraft.entries[0].sets[0].w = '125'; // lb で打ち直した（文字）
      actions.setUnit({ id: 'latpull', u: 'kg' }); res.typed = renderDetail().includes('value="56.7"');
      actions.saveEdit(); res.saved = data.sessions.find(s => s.id === 's2').entries[0].sets[0].w;
      return res;
    });
    check('edit screen: unit button in the weight header, panel opens', r.head && r.panel, r);
    check('edit screen: lb values and the fix button; fixing updates the form and the record', r.lb && r.form && r.kept === '58.97/68.04', r);
    check('edit screen: a typed lb value survives switching to kg (125lb → 56.7kg)', r.typed && r.saved === 56.7, r);
  });
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
  process.exit(failed ? 1 : 0);
})();
