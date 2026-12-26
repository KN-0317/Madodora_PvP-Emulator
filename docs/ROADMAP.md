# まどドラ プレイヤーマッチ（PvP）エミュレータ ロードマップ

## 現状サマリ

| データ / コンポーネント | 状態 | 備考 |
|---|---|---|
| キオク生データ（`data/raw_wiki/kioku/`） | 完了 | ★5 86件 ＋ ★4 17件 ＋ ★3 22件 ＝計 125件。全件整合・内部ID重複なし・折りたたみ全展開済み |
| キオク構造化 JSON（`data/characters/`） | 完了 | 個別 JSON 125 件 ＋ `characters.json` ＋ `docs/dsl_catalog.md` 生成済み（警告 0 件） |
| キオク画像（`data/characters/images/`） | 完了 | `600px` PNG 125/125 → WebP q=0.95 125/125 |
| ポートレイト（`data/portraits/portraits.json`） | 完了（★5） | ★5 216件生成済み。PNG（11.10 MB）→ WebP q=0.95（2.59 MB、-76.6%） |
| 汎用クリスタリス（`data/crystals/crystals.json`） | 完了 | 汎用 29 系統 87 件 ＋ ブースト 10 系統 94 件 ＋ 固有 103/103 照合済み |
| 共通マスターデータ（`data/master/master.json`） | 完了 | 6 属性 / 6 ロール / 12 サポート条件 / 23 統計マップ / 5 Field / 46 Unique State 統合検証済み |
| 編成画面（Party Builder UI） | 完了 | Vite + React + TypeScript 実装済み（味方/相手 10 枠、`data/parties/` 直接保存 API、`localStorage`、JSON DL/UL、重複検証、初期 SPD/行動値プレビュー、Vitest 11 件合格） |
| PvP バトルエンジン・UI | 未着手 | Phase 3-1 以降で設計・実装 |

### 全 103 キオク生データ 検証結果（2026-12-25）

- **件数・整合性**: 125/125 合格（警告 0 件）。`data/list.md` の Name・Character・Element・Role・Rarity と完全一致（★5 86件・★4 17件・★3 22件）
- **内部 ID**: 103/103 ユニーク。★5（`001`–`086`）・★4（`087`–`103`）それぞれで厳密な昇順を確認済み
- **必須項目**: 全 103 件に `Japanese Name`、`ID`、`Break Gauge (PvP)`、`Targeting weight`、`Stats`（`Total` 行）、`Skills` 全 6 種（固有クリスタリス含む）、`Ascensions` 全 5 段が存在
- **展開済みロジック**: 全 103 件で `Skills` 14 行（ヘッダー2 + スキル6 + ロジック6）・`Ascensions` 10 行（ヘッダー2 + 凸5 + ロジック3）、計 9 ブロックの `On / If / Do` ロジックを確認（空欄・折りたたみ漏れ 0 件）
- **抽出済み DSL 規模**:
  - トリガー（`On`）: **6 種**（`BATTLE_START`, `TURN_START`, `ATTACK_END`, `AFTER_PROCESS`, `ATTACK_END & TURN_START`, `TURN_START & ATTACK_END`）
  - エフェクト・オペコード（`Do`）: **110 種**
  - 派生スキル: 追撃（Follow-up）、スイッチスキル（Switch Skill）、エーテルブロー（Ether Blow）を確認

---

## Phase 0: 完了済み（初期収集・検証）

- [x] `data/list.md` の整備（★5 86件 ＋ ★4 17件 ＋ ★3 22件 ＝ 125件、`list.txt` から移行済み）
- [x] `data/` 配下のディレクトリ構造作成（`raw_wiki/kioku/`, `raw_wiki/portraits/`, `raw_wiki/crystals/`, `characters/`）
- [x] 全 103 キオクの Wiki 生データ収集（折りたたみ全展開済み）
- [x] 全 103 キオクの整合性・内部ID重複・構造・展開漏れチェック（警告 0 件）
- [x] ★5 ポートレイト生データ（`data/raw_wiki/portraits/portraits_5star.md`）と変換・画像取得スクリプト（`scripts/build_portraits_data.mjs`, `scripts/download_portraits.mjs`）の整備、`data/portraits/portraits.json`（216件）生成

---

## Phase 1: キオク（キャラクター）データ基盤の整備

- [x] **1-1. `data/raw_wiki/kioku/` の命名規則を内部 ID ベースへ一括リネーム＆原本方針決定**
  - `scripts/normalize_raw_kioku.mjs` を作成し、全 103 件を `{rarity}_{id}_{Name}.md`（例: `5_10010101_Lux_Magica.md`, `4_10170101_Purple_Will_o_Wisp.md`）へリネーム済み
  - Wiki ヘッダー/メニュー/フッターを除去し、本文＋1行のメタデータコメント（`<!-- Source / OldID / Last Modified -->`）のみに整形済み（全 103 件エラー 0 件・`img/` 未変更）
- [x] **1-2. 新規追加検出スクリプト `scripts/sync_kioku_list.mjs` の作成**
  - `data/list.md` 更新時に既存ファイルと `Name` 基準で差分比較し、未収録キオク一覧・Wiki URL を出力（`--create-missing` で空ファイル作成対応）
  - 実行確認済み: 103 件一致 / 欠損 0 / 余剰 0 / 不一致 0
- [x] **1-3. キオク JSON 変換パーサー `scripts/build_kioku_data.mjs` の作成**
  - `data/characters/` にキャラ別 JSON 103 件および統合インデックス `data/characters/characters.json` を出力（レアリティ降順・内部 ID 昇順）
  - 基本情報・ステータス・スキル（自然文＋`On / If / Do` ロジックの構造化 AST）・凸効果 A1〜A5・固有クリスタリス・派生スキル 73 件を抽出し、全 103 件エラー・警告 0 件を検証済み
- [x] **1-4. DSL 仕様カタログ `docs/dsl_catalog.md` の自動生成**
  - 全 103 件・効果ブロック 3,234 件から、トリガー 4 種・オペコード 110 種・パラメータキー 45 種・条件式 387 種・`Unique Skill ID` 46 種・`Field ID` 5 種・派生スキル 73 件を集計出力済み
- [x] **1-5. キオク画像ダウンローダー `scripts/download_kioku_images.mjs` の作成・実行**
  - `600px` PNG を `robots.txt` 事前確認なし・2.5〜4.0 秒のランダム待機で逐次取得
  - `data/raw_wiki/kioku/img/` の手動保存済み 10 件を再利用コピーし、残り 93 件をエラー 0 件で取得（計 103/103 完了）
  - [x] 取得した PNG を WebP（品質 `0.95`）へ一括変換する（`scripts/convert_images_to_webp.mjs`）
    - キオク 103 枚: `43.23 MB` → `8.96 MB`（79.3% 削減）
    - ポートレイト 216 枚: `11.10 MB` → `2.59 MB`（76.6% 削減）
    - 合計 319 枚: `54.32 MB` → `11.55 MB`（78.7% 削減）、PNG 原本は保持中・各 JSON に `webpFilename` / `webpPath` を追記済み

---

## Phase 2: 周辺データセットの整備（ポートレイト・晶花・マスターデータ）

- [x] **2-1. ポートレイトデータの確認・補完（★5 分完了）**
  - `data/portraits/portraits.json`（216件）検証・`webpPath` 追記済み
  - `element` の表記を小文字から TitleCase（`Flame/Aqua/Forest/Light/Dark/Void`）に統一し、`characters.json` / `crystals.json` と完全整合化済み
  - PNG 216 枚（11.10 MB）および WebP q=0.95 216 枚（2.59 MB）準備済み
  - [x] ★4 ポートレイトをデータセットに含めるか要否判断（不要・★5 のみで確定）
- [x] **2-2. 汎用クリスタリス（晶花アビリティ）の収集・JSON 化**
  - `data/raw_wiki/crystals/Crystals-Abilities.md` から `scripts/build_crystals_data.mjs` で `data/crystals/crystals.json` を生成（未パース 0 件）
  - 汎用 29 系統 87 件（S/A/B）＋ ブースト 10 系統 94 件 ＋ 装備/増幅ルールを構造化済み（固有 103/103 キオク照合 OK、本体 DSL は `data/characters/*.json` に収録）
- [x] **2-3. 共通マスターデータの定義**
  - `scripts/build_master_data.mjs` で `data/master/master.json` を生成し、3 データセット横断整合性チェック合格（エラー 0 件）
  - 6 属性・6 ロール（`targetingWeights` 分布付き）・12 サポート条件・4 トリガー・23 `statToOpcodeMap`・5 `Field ID`・46 `Unique Skill ID`・状態異常オペコード一覧を定義済み

---

## Phase 3: 編成画面（先行実装）＆ プレイヤーマッチ（PvP）戦闘仕様の設計

> 進め方変更: 先に `docs/PARTY_BUILDER_SPEC.md` で仕様を確定して **編成画面（味方/相手 5 名・晶花最大 3・サポート・ポートレイト・JSON 保存/読込）** を作成し、その後に PvP 戦闘仕様・バトルエンジン実装へ進む。

- [x] **3-0. 編成画面（Party Builder）仕様確定・実装**
  - [x] `docs/PARTY_BUILDER_SPEC.md` の記入・仕様確定（Q1〜Q6 確定済み・未解消事項なし）
  - [x] 編成画面 UI ＋ JSON 保存/読込（味方/相手 10 枠＋`data/parties/` 直接保存 API＋`localStorage`＋ファイル DL/UL）＋ 重複バリデーション＋初期 SPD/行動値プレビュー実装（`npm test` 11/11 合格・`npm run build` 成功）

- [x] **3-1. `docs/PVP_SPEC.md` 作成：進行・リソース・ブレイク**
  - [x] タイムライン・行動順（SPD / AV、32-bit `float`、後発 `HASTE` 優先・敵 `#5→#1` 整列・行動順短縮・遅延）
  - [x] SP / MP 収支（上限6、必殺技割り込み・追加ターン直前割り込み含む）
  - [x] ブレイクゲージ（`Break Gauge (PvP)`、ブレイク倍率、復帰処理、1行動1回トリガー）
- [x] **3-2. ダメージ・回復・バリア・バフ/デバフ計算式の整理**
  - [x] 通常・追加ダメ・継続ダメ（DoT）を実機22数値誤差0で確定（最終端数切り上げ・合計ATK小数保持・PvP 0.25倍・回復/バリア 0.5倍）
  - [x] ターン減算・バフ延長・割り込み必殺技前消費のタイミング仕様
- [x] **3-3. 編成計算仕様の定義**
  - [x] 凸数（A0〜A5）によるステータス計算
  - [x] サポートキオクのステータス継承ルールと `Support Ability` 発動条件（属性 / ロール一致）
  - [x] ポートレイト・晶花アビリティ（汎用＋固有）の合算順序
- [x] **3-4. PvP オート AI 仕様の定義**
  - [x] `Targeting weight` を用いたターゲット選定確率（ブレイク優先・端隣接2体）
  - [x] 戦闘スキル / 通常攻撃 / 必殺技の行動優先度ルール・味方対象選定（葉月/まばゆ/小糸/梨花/ドッペルいろは/真宵）

---

## Phase 4: バトルシミュレータ（コアエンジン）の実装

- [x] **4-1. 開発基盤セットアップ**
  - `package.json`・TypeScript 設定・テストフレームワークの導入
- [x] **4-2. 編成ビルダー＆ユニット初期化ロジック実装**
  - メイン 5 体 ＋ サポート 5 体 ＋ ポートレイト ＋ 晶花 ＋ 凸数の統合計算（`src/core/battle/unitInit.ts`）
- [x] **4-3. イベント駆動バトルループ実装**
  - `BATTLE_START` → `TURN_START` → 行動実行 → `ATTACK_END` → `AFTER_PROCESS`
  - 追撃・反撃・追加ターン（直前の相手割り込み含む）のキュー処理（`src/core/battle/engine.ts`）
- [x] **4-4. DSL オペコード実行エンジンの実装**
  - 選定 40 キオクの 92 オペコード・`condition` / `effectConditions` 評価器を実装（`src/core/battle/conditions.ts`, `engine.ts`）
- [x] **4-5. PvP オート AI・シード固定乱数・モンテカルロ試行**
  - Mulberry32 PRNG、N 回試行の勝率・平均フェイズ・先制率・生存数集計（`src/core/battle/rng.ts`, `ai.ts`, `engine.ts`）
- [ ] **4-6. 自動テスト＆実ゲーム PvP リプレイとの突き合わせ検証**
  - 自動テスト 63/63 合格（実機 22 数値誤差 0・2 回目ブレイク 7 段 HASTE・40 キオク全件スモーク含む）。実ゲーム PvP リプレイとの突き合わせ検証は Phase 5 UI 実装後に実施

---

## Phase 5: エミュレータ UI・運用整備

- [ ] **5-1. 攻撃側・防衛側パーティ編成 UI**
  - キャラ/装備の検索・フィルタ、凸数・サポート・ポートレイト・晶花設定、編成プリセット保存/読込
- [ ] **5-2. シミュレーション実行＆結果ビュー**
  - 1 戦の詳細タイムライン / 戦闘ログ表示、および複数回試行の勝率・統計表示
- [ ] **5-3. データ更新運用マニュアル整備**
  - 新キャラ追加・上方修正・バランス調整時の `list.md` 差分取り込み〜JSON 再生成手順の文書化
