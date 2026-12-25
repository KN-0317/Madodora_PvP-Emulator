# 別 PC でのセットアップ手順（Google ドライブ経由）

Git 管理外のアセット（画像・ブラウザ保存 HTML 一式）は、Google ドライブ上の次のフォルダにバックアップされています。

- **バックアップ先**: `G:\マイドライブ\Backup\madodora-emulator`
- **含まれる内容**:
  - `data/characters/images/`（キオク 600px PNG ＋ WebP q=0.95）
  - `data/portraits/images/`（ポートレイト PNG ＋ WebP q=0.95）
  - `data/raw_wiki/kioku/img/`（手動保存済みのキオク PNG 10 枚）
  - `data/raw_wiki/portraits/Portraits - Magia Exedra Wiki.html`
  - `data/raw_wiki/portraits/Portraits - Magia Exedra Wiki_files/`
  - `manifest.json`（件数・サイズ検証用）

> ※ Git 追跡済みの `data/raw_wiki/portraits/portraits_5star.md` や各種 JSON・スクリプト類は `git clone` で取得されます。

---

## 手順（コマンドで復元する場合）

1. Google ドライブが `G:\` にマウントされていること、`Backup\madodora-emulator` の同期が完了していることを確認する
2. リポジトリをクローンする
   ```powershell
   git clone https://github.com/KN-0317/Madodora_PvP-Emulator.git
   cd Madodora_PvP-Emulator
   ```
3. 事前確認（ドライラン）
   ```powershell
   node scripts/sync_assets_gdrive.mjs --restore --dry-run
   ```
4. アセットをリポジトリ配下に復元・検証する
   ```powershell
   node scripts/sync_assets_gdrive.mjs --restore
   ```

※ もし別 PC で Google ドライブのルート名が `G:\My Drive` 等の場合も自動検出されます。検出されない場合は `--gdrive-root "G:\任意のパス\Backup\madodora-emulator"` を指定してください。

---

## メイン PC 側でアセットが増えたときの再バックアップ

```powershell
node scripts/sync_assets_gdrive.mjs --backup
```

既存ファイルでバイトサイズが同じものは自動スキップされます（全件上書きしたい場合は `--force`）。

---

## 別 PC の AI エージェントに任せる場合のプロンプト案

以下をそのままコピーして渡してください：

```text
このリポジトリ（madodora-emulator）のセットアップをしてください。
Google ドライブは G:\ にマウントされており、Git 管理外のアセット一式は
`G:\マイドライブ\Backup\madodora-emulator` に保存されています。

1. `node scripts/sync_assets_gdrive.mjs --restore --dry-run` でバックアップ内容と件数を確認してください。
2. 問題なければ `node scripts/sync_assets_gdrive.mjs --restore` を実行し、manifest.json との整合検証まで完了してください。
3. `git status` を確認し、画像や HTML ダンプが未追跡ファイルとして出ていないこと（.gitignore が効いていること）を報告してください。
```
