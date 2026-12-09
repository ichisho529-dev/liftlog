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
  version, sessions: [{ id, date, templateId, note, entries: [{ exerciseId, note, sets: [{ w, r, pr? }], warmups?, rir, pain? }] }],
  body: [{ date, weight, bodyFat, waist? }],   // 1日1件
  draft: 記録中のセッション or null,
  customTemplates: null（初期メニューを使う） or テンプレート配列,
  customExercises: [], settings: { restMode, ntfyTopic, barW, plates, syncOwner, syncRepo, ... },
  deleted: { sessions: {id: 時刻}, body: {date: 時刻} },  // 同期用の墓標
  lastExportAt
}
```

`exercises` と `templates` は起動時に `applyMenu` が組み立て直すので保存されない。`customTemplates` が空・壊れている（kind:'main' が無い）ときは `applyMenu` が `null` に戻して初期メニューを使う。初期メニューに戻すときは `null` にする。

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

## 未使用のまま残っている関数

renderStrengthSummary, renderVolumeSummary, renderPlanSummary, renderBodySummary, targetText, rirText, setsText。消してよいかはユーザーに確認してから片付ける。
