# LiftLog

ジムで片手で使う筋トレ記録アプリ。1 ファイル（`index.html`）だけで動き、外部ライブラリを使わず、圏外でも起動する（`sw.js`）。

- 公開先：https://ichisho529-dev.github.io/liftlog/ （iPhone の Safari で開き「ホーム画面に追加」）
- データ：端末内に保存し、設定すると非公開の GitHub リポジトリへ同期する（先に読んでから送る。削除も記録する）。

## できること

- セット・余力（RIR）の記録、条件を満たしたら次回の重さを自動で上げる（戻すボタン付き）
- 3 日ローテーション（水平・垂直・脚）と次のメニューの提案、停滞の検出
- 体重（週平均）・ウエスト・ウエスト身長比、減量プラン（期間・ペースは設定で選ぶ）と食事の目安
- ゴールの見込み（体重・月1の写真）と、目標日の体重でベンチ・懸垂を 3×5 できるかの見込み・テストの週と本番前の調整の知らせ
- 推定1RM の推移と減量中の筋力維持チェック、部位別の週セット数
- 休憩タイマー、ウォームアップとプレートの計算、記録中は画面を消さない
- 重さの単位は種目ごとに kg / lb と刻みを選べる（lb 表示のマシン用。記録は kg で残る。kg で打った端数の記録は lb の目盛りに直せる）
- 判定の根拠はアプリ内の「根拠の一覧」（設定のいちばん下）に論文（著者・年・DOI）でまとめている。論文の裏付けがない目安は「経験則」と明記。

## 文書

- `docs/DESIGN.md`：設計書（コンセプト・機能一覧・画面構成・データと同期の決まり）
- `docs/OVERNIGHT.md`：変更の記録
- `.claude/skills/liftlog/`：Claude Code 用の開発手順とテスト

## テスト

```bash
node .claude/skills/liftlog/scripts/sync-test.js index.html
node .claude/skills/liftlog/scripts/logic-test.js index.html
node .claude/skills/liftlog/scripts/smoke.js index.html 1500
node .claude/skills/liftlog/scripts/perf.js index.html
node .claude/skills/liftlog/scripts/a11y.js index.html
```

Playwright と Chromium が必要。
