# GEMINI.md — プロジェクト運用・Android APK 対応ガイド

このファイルは、本リポジトリ（`madodora-emulator`）を扱う AI エージェントおよび開発者向けの運用ルールと、Android APK 対応のまとめです。

---

## 0. 最優先ルール（必須）

> **SSH 接続・実機転送・リモート操作を行う前は、必ずユーザーへ明示的に許可を求めること。**
>
> - `ssh fold8` / `ssh g5tab` / `scp` / `~/rish` 経由の `pm install` や権限操作など、実機端末に対する一切のネットワーク・リモート操作を **無断で実行しない**。
> - 「確認のためだけ」「ついでに転送」であっても事前に許可を得ること。
> - また、`.agents/`・`.obsidian/`・`data/parties/`・`data/matchups/`・`data/match-up/`・`無題のファイル.md` など既存の未追跡・個人ファイルは勝手に編集・削除・コミットしないこと。

---

## 1. Android APK 対応の概要（ワンソース運用）

Windows 版と同じ React / Vite ソースコード・マスター JSON・WebP 画像を **Capacitor 7** でラップし、**完全オフライン動作する Android デバッグ APK** を生成する構成です。

- **アプリ名**: `まどドラPvPシミュ`
- **パッケージ ID (`appId`)**: `com.madodora.pvpemulator`
- **出力 APK**: `release/madodora-pvp-emulator-debug.apk`（現在約 17.5 MB）
- **権限**: Capacitor 標準の `INTERNET` のみ（コード自体は外部通信ゼロ）
- **同梱内容**: ビルド済み Web アプリ + マスター JSON 5 種 + サンプル対戦セット + WebP 画像 341 枚（キオク 125 枚・ポートレイト 216 枚）

### 関連ファイルと役割

| パス | 役割 |
|---|---|
| `capacitor.config.ts` | Capacitor 設定（`appId`, `appName`, `webDir: 'dist'`, 背景色 `#0e111a`） |
| `scripts/prepare_android_assets.mjs` | `dist/data/` へ必要な JSON 6 件と `.webp` 画像 341 枚をコピー |
| `scripts/build_android_apk.mjs` | `JAVA_HOME` / `ANDROID_HOME` 自動検出 → ビルド → 資産コピー → `cap sync` → `MainActivity.java` 修正適用 → `gradlew assembleDebug` → `release/` コピー |
| `src/core/runtimeEnv.ts` | `isNativeApp()` 判定（Node/Vitest 環境でも安全に `false` を返す） |
| `src/data/nativeShare.ts` | `@capacitor/filesystem` + `@capacitor/share` を使った Android 標準共有シート書き出しヘルパー |
| `src/App.tsx` / `HeaderBar.tsx` / `PartyPanel.tsx` / `BattleSimulatorView.tsx` | `isNative` による PC ローカル API ボタンと Android 共有ボタンの切替 |
| `src/styles/app.css` | 末尾の `@media (max-width: 768px)` によるスマホ縦画面向け最小レスポンシブ調整 |
| `.gitignore` | `android/`・`release/`・`*.apk` を Git 管理外に除外 |

### PC 版 vs Android 版 UI 差分

| 箇所 | PC 版（`isNative === false`） | Android 版（`isNative === true`） |
|---|---|---|
| ヘッダー | `📷 スクショ取込`、`保存一覧`、`全20枠 保存` | `📦 サンプル読込`、`📤 全20枠 共有` |
| 編成ツールバー | `📷 スクショ取込`、`💾 編成保存`、`💾 対戦セット保存` | `📤 編成共有`、`📤 対戦セット共有` |
| バトル模擬戦 | `💾 ログ保存`（`.local_logs/` 保存） | `📤 ログ共有`（Markdown 共有シート） |
| 共通 | `味方 ↔ 相手 入替`、`JSON 読込`、自動保存（`localStorage`） | 同左（そのまま動作） |

---

## 2. PC 側の Android ビルド環境（Android Studio 不要）

管理者権限を使わず、ユーザー領域に最小構成のみ導入済みです。

| ツール | 配置先 | 備考 |
|---|---|---|
| **Eclipse Temurin JDK 21 (LTS)** | `%LOCALAPPDATA%\Programs\temurin-21\jdk-21.0.13.1+2` | ユーザー環境変数 `JAVA_HOME`・`PATH` に登録済み |
| **Google 公式 `android` CLI** | `%LOCALAPPDATA%\AndroidCLI` | SDK 管理用 CLI |
| **最小 Android SDK** | `%LOCALAPPDATA%\Android\Sdk` | `platforms/android-35`, `build-tools/35.0.0`, `34.0.0`, `platform-tools`（`ANDROID_HOME` 登録済み） |
| **adb** | `C:\Users\Awayuki\platform-tools\adb.exe` | 既存導入済み |
| **Capacitor 7** | `node_modules/` | `@capacitor/core`, `@capacitor/android`, `@capacitor/cli`, `@capacitor/filesystem`, `@capacitor/share` |

---

## 3. 今後のアップデート・再ビルド手順

Windows 版のソースコードやデータを更新した後、節目のタイミングで以下を実行するだけで最新版 APK が出来上がります（2 回目以降は Gradle キャッシュが効くため十数秒〜1 分程度）。

```powershell
npm run android:apk
```

（ビルドと Capacitor 同期だけ行いたい場合は `npm run android:sync`。）

### ビルド時に自動適用されるネイティブ修正

`scripts/build_android_apk.mjs` の `applyNativeStatusBarFix()` が `npx cap sync android` の直後に `android/app/src/main/java/com/madodora/pvpemulator/MainActivity.java` を毎回生成するため、`android/` フォルダを作り直しても以下の修正が保たれます。

- Android 15（API 35）以降の強制 edge-to-edge 対策として、ステータスバー・ナビゲーションバー背景をアプリと同じ不透明 `#0e111a` に固定（バーアイコンは白表示）
- `WindowInsetsCompat.Type.systemBars() | displayCutout() | ime()` の余白をルート領域へ適用し、縦画面・横画面・折りたたみ開閉・ノッチ・キーボード表示時に UI がバーに重ならないように描画

### 上書きアップデートとデータ保持の注意点

- Android 側の編成データ（全 20 枠）はアプリ内の `localStorage` に保存されています。
- **以下の条件を守って上書きインストールすれば、データは消えずに維持されます**：
  1. `capacitor.config.ts` の `appId`（`com.madodora.pvpemulator`）を変更しない
  2. 同じ PC の署名鍵（`C:\Users\Awayuki\.android\debug.keystore`）でビルドし続ける
  3. 旧版をアンインストールせずに上書きインストールする
- 今後 **PC ローカル API（`/api/*` や Python）依存の機能を追加する場合** は、`isNativeApp()` 分岐で Android 版では非表示にするか代替手段（共有シート等）を用意すること。

---

## 4. 実機端末への配布・更新手順

> **※ SSH / SCP / `~/rish` を実行する前に、必ずユーザーへ許可を求めること（セクション 0）。**

### USB 接続で直接インストール（PC から）

```powershell
adb install -r release\madodora-pvp-emulator-debug.apk
```

### `fold8`（スマホ・要事前許可）

- **APK 配置先**: `/sdcard/Download/madodora-pvp-emulator-debug.apk`
- **編成・対戦 JSON 置場**: `/sdcard/Download/madodora_parties/`
- 転送後はスマホ側のファイルアプリから APK をタップして上書きインストール。

### `g5tab`（タブレット・要事前許可）

- **APK 配置先**: `/sdcard/Download/madodora-pvp-emulator-debug.apk`
- **編成・対戦 JSON 置場**: `/sdcard/Download/madodora_parties/`
- Termux（`com.termux`）には `~/rish`（Shizuku 経由 ADB シェル）で `MANAGE_EXTERNAL_STORAGE` を `allow` 付与済み。
- **リモート上書きインストール**（許可取得後）:
  `~/rish` で `/sdcard/Download/` の APK を `/data/local/tmp/` へコピーしてから `pm install -r` を実行し、完了後に `/data/local/tmp/` の一時ファイルを削除する。

---

## 5. 補足（Windows 向け配布 ZIP）

- Windows ユーザー向けの配布 ZIP は以下で生成できます。
  ```powershell
  npm run package:zip
  ```
- `git archive HEAD` で追跡ファイルのみを展開し、WebP 画像 341 枚だけを追加して `release/madodora-pvp-emulator-YYYYMMDD.zip` を生成・自己検証します。
- 追跡ファイルに未コミット変更があると警告が出るため、配布用 ZIP を作るときは先にコミットしてください。
