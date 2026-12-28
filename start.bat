@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

echo ========================================================
echo   まどドラ PvP 編成ビルダー / シミュレーター 起動中...
echo ========================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
    echo [エラー] Node.js が見つかりません。
    echo.
    echo 公式サイトから Node.js ^(LTS 版・v20 以上^) をインストールしてください:
    echo   https://nodejs.org/
    echo.
    echo インストール後は一度ウィンドウを閉じてから、もう一度 start.bat を実行してください。
    echo.
    pause
    exit /b 1
)

if not exist "node_modules\.bin\vite.cmd" (
    echo [初回セットアップ] 必要なパッケージをインストールしています...
    echo ^(数十秒〜数分かかる場合があります^)
    echo.
    call npm.cmd install
    if errorlevel 1 (
        echo.
        echo [エラー] npm install に失敗しました。インターネット接続などを確認してください。
        echo.
        pause
        exit /b 1
    )
    echo.
)

echo 開発サーバーを起動し、ブラウザを自動で開きます。
echo 終了するときは、このウィンドウを閉じるか Ctrl+C を押してください。
echo.
call npm.cmd run dev -- --open
if errorlevel 1 (
    echo.
    echo [エラー] サーバーが異常終了しました。上のメッセージを確認してください。
    echo.
    pause
    exit /b 1
)
