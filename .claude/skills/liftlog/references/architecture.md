# LiftLog のコード構成（index.html）

行番号は目安。変わるので `grep -n "function 名前"` で探すこと。

## 章立て（ファイル内の見出しコメント）

| 章 | 内容 | 主なもの |
|---|---|---|
| 1. メニュー定義 | 種目とテンプレート | `DEFAULT_EXERCISES`（id, 名前, 筋肉）、`DEFAULT_TEMPLATES`（u1/l1/u2/l2 は kind:'main'、x/y は kind:'min'。項目は exerciseId, sets, repMin, repMax, startW） |
| 2. 保存と読み込み | localStorage の JSON 1 つ（キー `liftlog`） | `createInitialData`, `load`, `applyMenu`, `save`, `APP_VERSION`, `DATA_VERSION` |
| 3. 小さな道具 | 計算・表示 | `isHeavy`, `warmupPlan`, `platesFor`, `reachedTop`, `canProgress`, `groupSets`, `shortTarget`, `nextTemplateId`, `toast`, `undoToast` |
| 4. 状態 | `data`（保存する）と `ui`（画面の状態、保存しない） | `ui.screen`, `ui.openIndex`, `ui.editSet`, `ui.bodyMode`, `ui.bodyDate`, `ui.setOpen`, `ui.finishArmed` |
| 5. 描画 | 状態から HTML 文字列を作り、丸ごと差し替える | `render()` が `ui.screen` で各 `renderXxx` を選ぶ |
| 6. 操作 | `actions` オブジェクト。`data-action` の名前 → 処理 | 各処理の最後に `save()` / `render()` |
| 7. イベント | クリックは画面全体で 1 つ受けて `actions` に振り分ける | `DRAFT_ACTIONS`, `scheduleDraftSync`, `visibilitychange` |

## データの形（保存されるもの）

```
data = {
  version, sessions: [{ id, date, templateId, note, entries: [{ exerciseId, note, sets: [{ w, r, pr? }], warmups?, rir, pain? }] }],   // w はいつも kg
  body: [{ date, weight, bodyFat, waist?, sleep?, abs? }],   // 1日1件
  draft: 記録中のセッション or null,
  customTemplates: null（初期メニューを使う） or テンプレート配列,
  customExercises: [], settings: { restMode, ntfyTopic, barW, plates, syncOwner, syncRepo, height,
    plan: { start, goal, goalText, pace },   // plan は個人の情報。コードに書かない
    exUnits?: { 種目id: { unit: 'kg' | 'lb', step } }, ... },   // 種目ごとの重さの単位と刻み（無い種目は kg・初期の刻み）
  deleted: { sessions: {id: 時刻}, body: {date: 時刻} },  // 同期用の墓標
  lastExportAt
}
```

`exercises` と `templates` は起動時に `applyMenu` が組み立て直すので保存されない（`exercises` は `buildExercises` が `settings.exUnits` の単位と刻みを重ねる。変えたら `setExUnit` → `applyMenuExercises`）。

**重さの単位。** 記録の `w` はいつも kg。lb にした種目は、記録中の入力欄 `draft.entries[].input.w`（と `autoUp`・直している途中の控え `ui.editSet.back`）だけ画面の単位（lb）で持つ。kg ↔ 画面の単位は `toKg` / `toDisp`、表示は `fmtU`（数だけ）/ `fmtWU`（単位つき）/ `lbMark`（lb の種目だけ「 lb」）、1段階上は `nextUpW`、目盛り合わせは `snapU`。単位や刻みを変えるのは `changeExUnit`（入力欄・修正画面で打ち直した欄を換算し、自動アップの欄は新しい刻みで上げ直す）。バーベル種目（`BARBELL`）は kg 固定。単位のボタンと選ぶ欄は `unitBtnHtml` / `unitPickHtml` で、記録画面と修正画面の両方に出す（開いている欄は `ui.unitOpen`：記録画面 `'s'+番号`、修正画面 `'e'+番号`）。kg で打っていた端数の記録を lb の目盛りにそろえるのは `snapRecords`（目盛りから 1.2lb 以内だけ。`gridKg` / `recordSetsOf` / `offGridCount`。取り消しできる）。

`customTemplates` が空・壊れている（kind:'main' が無い）ときは `applyMenu` が `null` に戻して初期メニューを使う。初期メニューに戻すときは `null` にする。

GitHub のトークンとオーナーは localStorage の別キー（`liftlog-gh-token`, `liftlog-gh-owner`）に入れ、data には入れない。

## 画面（ui.screen）

home / session（記録中。下タブを隠す）/ history / detail / detailEdit / body（weight と waist は `ui.bodyMode` で切り替え）/ strength / muscles / plan / menu / menuEdit / newEx / settings。
戻るボタンは `subHead(戻り先, タイトル, 右側)` で作る（44pt）。

## 同期（GitHub Contents API）

| 関数 | 役割 |
|---|---|
| `syncPayload()` | 送る JSON を作る（`syncFormat` を入れる） |
| `requestSync(force)` | GET → `mergeRemote` → 変わっていれば PUT。409 なら読み直して再試行する。`{ok, added}` を返す |
| `mergeRemote(remote)` | 合わせる規則の本体。SKILL.md の「同期の安全ルール」を参照 |
| `deletedMarks()` | 墓標を作る |
| `renderSyncBody()` / `syncSummary()` | 設定画面の同期表示 |

記録中の操作（`DRAFT_ACTIONS`）があると 60 秒後に同期する。アプリが背面に回ったら（`visibilitychange` で hidden）すぐ同期する。

## 休憩タイマー

`restMode` で切り替える。`ntfy` は通知アプリに予約送信し、`sendNtfy` / `cancelRestNtfy` を使う。`shortcut` は iOS ショートカットで時計のタイマーを起動する。
