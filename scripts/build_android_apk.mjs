#!/usr/bin/env node
/**
 * Capacitor Android デバッグ APK 自動ビルドスクリプト.
 *
 * 1. JAVA_HOME / ANDROID_HOME を自動検出
 * 2. android/ が無ければ npx cap add android
 * 3. npm run build -> prepare_android_assets.mjs -> npx cap sync android
 * 4. android/local.properties を更新
 * 5. gradlew.bat assembleDebug を実行し、release/madodora-pvp-emulator-debug.apk へコピー
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const ANDROID_DIR = path.join(REPO_ROOT, 'android');
const RELEASE_DIR = path.join(REPO_ROOT, 'release');
const OUT_APK = path.join(RELEASE_DIR, 'madodora-pvp-emulator-debug.apk');

function formatMB(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function findJavaHome() {
  const envJava = process.env.JAVA_HOME?.trim();
  const exeName = process.platform === 'win32' ? 'java.exe' : 'java';
  if (envJava && fs.existsSync(path.join(envJava, 'bin', exeName))) {
    return envJava;
  }

  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const candidates = [
    path.join(localAppData, 'Programs', 'temurin-21'),
    path.join(localAppData, 'Programs', 'temurin-17'),
    'C:\\Program Files\\Eclipse Adoptium',
    'C:\\Program Files\\Android\\Android Studio\\jbr',
  ];

  for (const base of candidates) {
    if (!fs.existsSync(base)) continue;
    if (fs.existsSync(path.join(base, 'bin', exeName))) {
      return base;
    }
    try {
      const entries = fs.readdirSync(base, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const sub = path.join(base, entry.name);
        if (fs.existsSync(path.join(sub, 'bin', exeName))) {
          return sub;
        }
      }
    } catch {
      // ignore unreadable dirs
    }
  }
  return null;
}

function findAndroidHome() {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const candidates = [
    process.env.ANDROID_HOME?.trim(),
    process.env.ANDROID_SDK_ROOT?.trim(),
    path.join(localAppData, 'Android', 'Sdk'),
  ].filter(Boolean);

  for (const dir of candidates) {
    if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
      return dir;
    }
  }
  return null;
}

function runCmd(cmd, args, opts = {}) {
  const isWinCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd);
  if (isWinCmd) {
    execFileSync(process.env.COMSPEC || 'cmd.exe', ['/d', '/s', '/c', cmd, ...args], {
      cwd: REPO_ROOT,
      stdio: 'inherit',
      ...opts,
    });
  } else {
    execFileSync(cmd, args, {
      cwd: REPO_ROOT,
      stdio: 'inherit',
      ...opts,
    });
  }
}

function applyNativeStatusBarFix() {
  const mainActivityPath = path.join(
    ANDROID_DIR,
    'app',
    'src',
    'main',
    'java',
    'com',
    'madodora',
    'pvpemulator',
    'MainActivity.java',
  );
  if (!fs.existsSync(path.dirname(mainActivityPath))) {
    throw new Error(`MainActivity ディレクトリが見つかりません: ${path.dirname(mainActivityPath)}`);
  }

  const javaSource = `package com.madodora.pvpemulator;

import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final int BAR_BG_COLOR = Color.parseColor("#0e111a");

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        WindowCompat.setDecorFitsSystemWindows(window, false);

        View decorView = window.getDecorView();
        decorView.setBackgroundColor(BAR_BG_COLOR);

        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(window, decorView);
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }

        View content = findViewById(android.R.id.content);
        if (content != null) {
            content.setBackgroundColor(BAR_BG_COLOR);
            ViewCompat.setOnApplyWindowInsetsListener(content, (v, windowInsets) -> {
                Insets insets = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                        | WindowInsetsCompat.Type.displayCutout()
                        | WindowInsetsCompat.Type.ime()
                );
                v.setPadding(insets.left, insets.top, insets.right, insets.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(content);
        }
    }
}
`;

  fs.writeFileSync(mainActivityPath, javaSource, 'utf8');
  console.log('MainActivity.java にステータスバー非透過・インセット余白対応を適用しました。');
}

function main() {
  const javaHome = findJavaHome();
  if (!javaHome) {
    throw new Error('JAVA_HOME（JDK 21 / Temurin 21）が見つかりません。');
  }
  const androidHome = findAndroidHome();
  if (!androidHome) {
    throw new Error('ANDROID_HOME（Android SDK）が見つかりません。');
  }

  console.log(`JAVA_HOME   : ${javaHome}`);
  console.log(`ANDROID_HOME: ${androidHome}`);

  const pathSep = process.platform === 'win32' ? ';' : ':';
  const env = {
    ...process.env,
    JAVA_HOME: javaHome,
    ANDROID_HOME: androidHome,
    ANDROID_SDK_ROOT: androidHome,
    PATH: `${path.join(javaHome, 'bin')}${pathSep}${path.join(androidHome, 'platform-tools')}${pathSep}${process.env.PATH || ''}`,
  };

  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const npxBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';

  if (!fs.existsSync(ANDROID_DIR)) {
    console.log('\n[1/5] android/ プロジェクトを作成中...');
    runCmd(npxBin, ['cap', 'add', 'android'], { env });
  } else {
    console.log('\n[1/5] 既存の android/ プロジェクトを使用します。');
  }

  console.log('\n[2/5] Web アプリをビルド中 (npm run build)...');
  runCmd(npmBin, ['run', 'build'], { env });

  console.log('\n[3/5] オフラインデータ・WebP 画像を dist/data/ へコピー中...');
  runCmd(process.execPath, [path.join(REPO_ROOT, 'scripts', 'prepare_android_assets.mjs')], { env });

  console.log('\n[4/5] Capacitor Android へ同期中 (npx cap sync android)...');
  runCmd(npxBin, ['cap', 'sync', 'android'], { env });

  applyNativeStatusBarFix();

  const escapedSdkDir = androidHome.replace(/\\/g, '\\\\').replace(/:/g, '\\:');
  fs.writeFileSync(
    path.join(ANDROID_DIR, 'local.properties'),
    `sdk.dir=${escapedSdkDir}\n`,
    'utf8',
  );

  console.log('\n[5/5] デバッグ APK をビルド中 (gradlew assembleDebug)...');
  const gradlew = process.platform === 'win32'
    ? path.join(ANDROID_DIR, 'gradlew.bat')
    : path.join(ANDROID_DIR, 'gradlew');
  runCmd(gradlew, ['assembleDebug'], { cwd: ANDROID_DIR, env });

  const builtApk = path.join(ANDROID_DIR, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
  if (!fs.existsSync(builtApk)) {
    throw new Error(`APK が見つかりませんでした: ${builtApk}`);
  }

  fs.mkdirSync(RELEASE_DIR, { recursive: true });
  fs.copyFileSync(builtApk, OUT_APK);
  const size = fs.statSync(OUT_APK).size;

  console.log('\n=== Android デバッグ APK ビルド完了 ===');
  console.log(`出力 APK : ${OUT_APK}`);
  console.log(`サイズ   : ${formatMB(size)}`);
}

try {
  main();
} catch (err) {
  console.error(`\n[エラー] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
