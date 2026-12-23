import { Capacitor } from '@capacitor/core';
import JSZip from 'jszip';
import { AppSettings, Conversation } from '../types/chat';
import { createFullAppBackup } from './storage';

declare global {
  interface Window {
    ArevirAndroidBackup?: {
      saveFileToDownloads: (filename: string, mimeType: string, base64Data: string) => string;
    };
  }
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function stringToBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function triggerDownload(blob: Blob, filename: string): string {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Keep URL alive long enough for slow mobile download managers or manual re-tap
  setTimeout(() => URL.revokeObjectURL(url), 180_000);
  return url;
}

function safeSlug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'conversation'
  );
}

export function stripJsonExtension(filename: string): string {
  return filename.trim().replace(/\.json$/i, '');
}

export function sanitizeJsonFilename(raw: string, fallback = 'export.json'): string {
  const safeFallback = fallback.toLowerCase().endsWith('.json') ? fallback : `${fallback}.json`;
  const withoutExt = raw
    .trim()
    .replace(/\.json$/i, '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
    .slice(0, 80);
  if (!withoutExt) return safeFallback;
  return `${withoutExt}.json`;
}

export function getDefaultConversationJsonName(conv: Conversation): string {
  return `${safeSlug(conv.title)}.json`;
}

export function getDefaultAllChatsJsonName(): string {
  return `arevirvan-ai-backup-${new Date().toISOString().slice(0, 10)}.json`;
}

export function getDefaultFullBackupJsonName(): string {
  return `arevirvan-full-backup-${new Date().toISOString().slice(0, 10)}.json`;
}

export function exportConversationAsJson(conv: Conversation, customFilename?: string): string {
  const fallback = getDefaultConversationJsonName(conv);
  const filename = customFilename ? sanitizeJsonFilename(customFilename, fallback) : fallback;
  const json = JSON.stringify(
    {
      app: 'ArevirVan Ai App',
      exportedAt: new Date().toISOString(),
      conversation: conv,
    },
    null,
    2
  );
  triggerDownload(
    new Blob([json], { type: 'application/json;charset=utf-8' }),
    filename
  );
  return filename;
}

export function exportAllConversationsAsJson(
  conversations: Conversation[],
  customFilename?: string
): string {
  const fallback = getDefaultAllChatsJsonName();
  const filename = customFilename ? sanitizeJsonFilename(customFilename, fallback) : fallback;
  const json = JSON.stringify(
    {
      app: 'ArevirVan Ai App',
      exportedAt: new Date().toISOString(),
      totalConversations: conversations.length,
      conversations,
    },
    null,
    2
  );
  triggerDownload(
    new Blob([json], { type: 'application/json;charset=utf-8' }),
    filename
  );
  return filename;
}

export interface SavedBackupResult {
  status: 'saved-android' | 'saved-picker' | 'triggered-download' | 'needs-share-or-copy' | 'cancelled';
  filename: string;
  sizeLabel: string;
  jsonText: string;
  downloadUrl: string;
  locationHint: string;
  isEmbeddedIframe: boolean;
  isNativeApk: boolean;
}

export function exportFullAppBackupAsJson(
  conversations: Conversation[],
  settings: AppSettings,
  customFilename?: string
): string {
  const backup = createFullAppBackup(conversations, settings);
  const json = JSON.stringify(backup, null, 2);
  const fallback = getDefaultFullBackupJsonName();
  const filename = customFilename ? sanitizeJsonFilename(customFilename, fallback) : fallback;
  if (window.ArevirAndroidBackup?.saveFileToDownloads) {
    window.ArevirAndroidBackup.saveFileToDownloads(
      filename,
      'application/json',
      stringToBase64Utf8(json)
    );
    return filename;
  }
  triggerDownload(
    new Blob([json], { type: 'application/json;charset=utf-8' }),
    filename
  );
  return filename;
}

export async function saveFullAppBackupWithFallbacks(
  conversations: Conversation[],
  settings: AppSettings,
  customFilename?: string
): Promise<SavedBackupResult> {
  const backup = createFullAppBackup(conversations, settings);
  const jsonText = JSON.stringify(backup, null, 2);
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const fallback = getDefaultFullBackupJsonName();
  const filename = customFilename ? sanitizeJsonFilename(customFilename, fallback) : fallback;
  const sizeLabel = formatByteSize(blob.size);
  const downloadUrl = URL.createObjectURL(blob);
  setTimeout(() => URL.revokeObjectURL(downloadUrl), 300_000);

  const isEmbeddedIframe = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();
  const isNativeApk = Capacitor.isNativePlatform();

  // 1. Compiled Android APK native MediaStore Downloads bridge
  if (window.ArevirAndroidBackup?.saveFileToDownloads) {
    try {
      const savedPath = window.ArevirAndroidBackup.saveFileToDownloads(
        filename,
        'application/json',
        stringToBase64Utf8(jsonText)
      );
      if (savedPath && !savedPath.startsWith('ERROR:')) {
        return {
          status: 'saved-android',
          filename,
          sizeLabel,
          jsonText,
          downloadUrl,
          locationHint: savedPath || `Downloads/${filename}`,
          isEmbeddedIframe,
          isNativeApk,
        };
      }
    } catch {
      // fall through to browser/share fallbacks
    }
  }

  // 2. Native Save As picker when available outside cross-origin iframes
  const winWithPicker = window as unknown as {
    showSaveFilePicker?: (opts: unknown) => Promise<{
      createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }>;
    }>;
  };
  if (!isNativeApk && !isEmbeddedIframe && typeof winWithPicker.showSaveFilePicker === 'function') {
    try {
      const handle = await winWithPicker.showSaveFilePicker({
        suggestedName: filename,
        types: [
          {
            description: 'JSON Backup File',
            accept: { 'application/json': ['.json'] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return {
        status: 'saved-picker',
        filename,
        sizeLabel,
        jsonText,
        downloadUrl,
        locationHint: `Chosen folder (${filename})`,
        isEmbeddedIframe,
        isNativeApk,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return {
          status: 'cancelled',
          filename,
          sizeLabel,
          jsonText,
          downloadUrl,
          locationHint: '',
          isEmbeddedIframe,
          isNativeApk,
        };
      }
    }
  }

  // 3. Standard browser download trigger
  const a = document.createElement('a');
  a.href = downloadUrl;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  // Older Capacitor APKs without MediaStore bridge cannot save blob: URLs silently; warn honestly & offer Share / Copy
  if (isNativeApk && !window.ArevirAndroidBackup?.saveFileToDownloads) {
    return {
      status: 'needs-share-or-copy',
      filename,
      sizeLabel,
      jsonText,
      downloadUrl,
      locationHint: 'Android APK WebView blocks silent blob downloads — tap Share / Save to Files or Copy JSON below.',
      isEmbeddedIframe,
      isNativeApk,
    };
  }

  return {
    status: 'triggered-download',
    filename,
    sizeLabel,
    jsonText,
    downloadUrl,
    locationHint: isEmbeddedIframe
      ? `Check your browser's Downloads folder for "${filename}". If this preview iframe blocked it, tap "Share / Save to Files" or "Copy JSON" below.`
      : `Saved to your browser's Downloads folder as "${filename}".`,
    isEmbeddedIframe,
    isNativeApk,
  };
}

export async function shareBackupJsonFile(
  jsonText: string,
  filename: string
): Promise<'shared-file' | 'shared-text' | 'unsupported' | 'cancelled'> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return 'unsupported';
  }
  try {
    const file = new File([jsonText], filename, { type: 'application/json' });
    if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: filename,
        files: [file],
      });
      return 'shared-file';
    }
    await navigator.share({
      title: filename,
      text: jsonText,
    });
    return 'shared-text';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'cancelled';
    }
    return 'unsupported';
  }
}

export function exportConversationAsText(conv: Conversation): void {
  const lines: string[] = [
    `ArevirVan Ai App — Conversation Export`,
    `Title: ${conv.title}`,
    `Model: ${conv.model}`,
    `Date: ${new Date(conv.updatedAt).toLocaleString()}`,
    `============================================================`,
    '',
  ];

  if (conv.memory?.trim()) {
    lines.push(`[Chat Memory]\n${conv.memory.trim()}`, '', '------------------------------------------------------------', '');
  }

  for (const msg of conv.messages) {
    const roleLabel = msg.role === 'user' ? 'YOU' : `ASSISTANT (${msg.model || conv.model})`;
    const timeLabel = new Date(msg.timestamp).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
    lines.push(`[${roleLabel} · ${timeLabel}]`);

    if (msg.thinking) {
      lines.push(`<thinking>\n${msg.thinking}\n</thinking>`);
    }

    if (msg.content) {
      lines.push(msg.content);
    }

    for (const att of msg.attachments || []) {
      if (att.kind === 'json' || att.kind === 'code' || att.kind === 'pdf' || att.kind === 'excel') {
        lines.push(`\n--- Attachment: ${att.name} ---\n${att.content || ''}\n--- End Attachment ---`);
      } else if (att.kind === 'link' && att.linkMeta) {
        lines.push(`Link: ${att.linkMeta.finalUrl} (${att.linkMeta.title})`);
      } else if (att.kind === 'image') {
        lines.push(`[Image Attachment: ${att.name}]`);
      }
    }

    lines.push('', '------------------------------------------------------------', '');
  }

  triggerDownload(
    new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }),
    `${safeSlug(conv.title)}.txt`
  );
}

export function exportJsonSnippet(content: string, filename = 'data.json'): string {
  const isSpreadsheet = /\.(xlsx|xls|xlsm|xlsb|ods)$/i.test(filename);
  const outName = isSpreadsheet
    ? `${filename.replace(/\.[^.]+$/, '')}-extracted.txt`
    : /\.json$/i.test(filename) || !/\.[a-z0-9]{1,5}$/i.test(filename.trim())
    ? sanitizeJsonFilename(filename, 'data.json')
    : /\.(txt|csv|md|ts|js|py|log)$/i.test(filename)
    ? filename.trim().replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
    : `${filename.trim().replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')}.txt`;
  triggerDownload(
    new Blob([content], { type: 'text/plain;charset=utf-8' }),
    outName
  );
  return outName;
}

export function exportImageAttachment(dataUrl: string, filename = 'photo.png'): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const result: string[] = [];
  const paragraphs = text.split('\n');
  for (const para of paragraphs) {
    if (!para.trim()) {
      result.push('');
      continue;
    }
    const words = para.split(/(\s+)/);
    let current = '';
    for (const token of words) {
      const test = current + token;
      if (ctx.measureText(test).width > maxWidth && current.length > 0) {
        result.push(current.trimEnd());
        current = token.trimStart();
      } else {
        current = test;
      }
    }
    if (current) result.push(current.trimEnd());
  }
  return result;
}

export async function exportConversationAsPng(conv: Conversation): Promise<void> {
  const width = 1080;
  const padX = 56;
  const contentWidth = width - padX * 2;
  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) throw new Error('Canvas unavailable');

  interface Block {
    role: 'user' | 'assistant';
    header: string;
    lines: string[];
    boxHeight: number;
  }

  const blocks: Block[] = [];
  mCtx.font = '400 22px "Plus Jakarta Sans", sans-serif';

  for (const msg of conv.messages) {
    const header =
      (msg.role === 'user' ? 'You' : msg.model || conv.model) +
      ' · ' +
      new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const textParts: string[] = [];
    if (msg.content) textParts.push(msg.content);
    for (const att of msg.attachments || []) {
      if (att.kind === 'json' || att.kind === 'code') {
        const preview = (att.content || '').split('\n').slice(0, 8).join('\n');
        textParts.push(`[${att.name}]\n${preview}`);
      } else if (att.kind === 'image') {
        textParts.push(`[Photo: ${att.name}]`);
      } else if (att.kind === 'link') {
        textParts.push(`[Link: ${att.linkMeta?.url || att.name}]`);
      }
    }

    const lines = wrapCanvasText(mCtx, textParts.join('\n\n').slice(0, 2800), contentWidth - 48);
    const boxHeight = 52 + lines.length * 32 + 24;
    blocks.push({
      role: msg.role === 'user' ? 'user' : 'assistant',
      header,
      lines,
      boxHeight,
    });
  }

  const headerHeight = 148;
  const footerHeight = 76;
  const totalHeight = Math.min(
    14000,
    Math.max(520, headerHeight + blocks.reduce((acc, b) => acc + b.boxHeight + 24, 0) + footerHeight)
  );

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable');

  // Background
  ctx.fillStyle = '#0B0E11';
  ctx.fillRect(0, 0, width, totalHeight);

  // Header bar
  ctx.fillStyle = '#13181E';
  ctx.fillRect(0, 0, width, headerHeight);
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, headerHeight);
  ctx.lineTo(width, headerHeight);
  ctx.stroke();

  ctx.fillStyle = '#10B981';
  ctx.font = '700 18px "Outfit", sans-serif';
  ctx.fillText('AREVIRVAN AI APP', padX, 46);

  ctx.fillStyle = '#F1F5F9';
  ctx.font = '600 30px "Outfit", sans-serif';
  ctx.fillText(conv.title.slice(0, 48), padX, 88);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '400 18px "JetBrains Mono", monospace';
  ctx.fillText(`${conv.model}  ·  ${new Date(conv.updatedAt).toLocaleDateString()}`, padX, 122);

  // Messages
  let y = headerHeight + 32;
  for (const block of blocks) {
    if (y + block.boxHeight > totalHeight - footerHeight) break;

    const isUser = block.role === 'user';
    ctx.fillStyle = isUser ? '#0D5C43' : '#13181E';
    ctx.strokeStyle = isUser ? 'rgba(16,185,129,0.35)' : 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 2;

    const r = 20;
    const x = padX;
    const w = contentWidth;
    const h = block.boxHeight;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isUser ? '#A7F3D0' : '#94A3B8';
    ctx.font = '600 17px "Outfit", sans-serif';
    ctx.fillText(block.header, x + 24, y + 34);

    ctx.fillStyle = '#F1F5F9';
    ctx.font = '400 22px "Plus Jakarta Sans", sans-serif';
    let lineY = y + 70;
    for (const line of block.lines) {
      ctx.fillText(line, x + 24, lineY);
      lineY += 32;
    }

    y += block.boxHeight + 24;
  }

  // Footer
  ctx.fillStyle = '#64748B';
  ctx.font = '400 16px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Exported from ArevirVan Ai App', padX, totalHeight - 30);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!blob) throw new Error('Failed to render PNG image.');
  triggerDownload(blob, `${safeSlug(conv.title)}.png`);
}

export async function downloadAndroidApkProjectZip(): Promise<void> {
  const zip = new JSZip();
  const appUrl = typeof window !== 'undefined' ? window.location.origin : 'https://localhost';

  zip.file(
    'README.md',
    `# ArevirVan Ai App — Android 15 & 16 APK Project

Target Devices: Xiaomi Poco X6 Pro (HyperOS), Android 15 (API 35), Android 16 (API 36), minSdk 26 (Android 8.0+).

## Option A: Build APK Automatically on GitHub (No Android Studio Needed)
1. Create a new GitHub repository and upload the contents of this folder.
2. Push to \`main\` — the included \`.github/workflows/build-apk.yml\` workflow will automatically install Capacitor, sync Android, and compile \`app-debug.apk\`.
3. Open **Actions -> Build Android 15-16 APK -> Artifacts** to download your \`.apk\` and install it on your Poco X6 Pro!

## Option B: Build Locally with Android Studio
\`\`\`bash
npm install
npx cap add android
npx cap sync android
cd android && ./gradlew assembleDebug
\`\`\`
APK output: \`android/app/build/outputs/apk/debug/app-debug.apk\`
`
  );

  zip.file(
    'package.json',
    JSON.stringify(
      {
        name: 'arevirvan-ai-android',
        version: '1.0.0',
        private: true,
        scripts: {
          sync: 'npx cap sync android',
          'build:apk': 'cd android && ./gradlew assembleDebug',
        },
        dependencies: {
          '@capacitor/android': '^7.0.0',
          '@capacitor/core': '^7.0.0',
        },
        devDependencies: {
          '@capacitor/cli': '^7.0.0',
        },
      },
      null,
      2
    )
  );

  zip.file(
    'capacitor.config.json',
    JSON.stringify(
      {
        appId: 'com.arevirvan.aiapp',
        appName: 'ArevirVan Ai App',
        webDir: 'www',
        server: {
          url: appUrl,
          cleartext: false,
          androidScheme: 'https',
        },
        android: {
          backgroundColor: '#0B0E11',
          allowMixedContent: true,
          captureInput: true,
        },
      },
      null,
      2
    )
  );

  zip.file(
    'www/index.html',
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>ArevirVan Ai App</title></head><body style="background:#0B0E11;color:#F1F5F9;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">Loading ArevirVan Ai App...</body></html>`
  );

  zip.file(
    'android-overrides/build.gradle',
    `// Copy into android/app/build.gradle after running npx cap add android
android {
    namespace "com.arevirvan.aiapp"
    compileSdk 36
    defaultConfig {
        applicationId "com.arevirvan.aiapp"
        minSdk 26
        targetSdk 36
        versionCode 1
        versionName "1.0.0"
    }
    buildTypes {
        release {
            minifyEnabled false
        }
    }
}
`
  );

  zip.file(
    'android-overrides/MainActivity.java',
    `package com.arevirvan.aiapp;

import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

public class MainActivity extends BridgeActivity {
    private class AndroidBackupBridge {
        @JavascriptInterface
        public String saveFileToDownloads(String filename, String mimeType, String base64Data) {
            try {
                byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                String safeName = (filename == null || filename.trim().isEmpty())
                    ? "arevirvan-backup.json"
                    : filename.replaceAll("[^a-zA-Z0-9._-]", "_");
                String safeMime = (mimeType == null || mimeType.trim().isEmpty())
                    ? "application/json"
                    : mimeType;

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, safeMime);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) return "ERROR:Could not create download entry";
                    try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                        if (out == null) return "ERROR:Could not open download stream";
                        out.write(bytes);
                    }
                } else {
                    File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                    if (!dir.exists()) dir.mkdirs();
                    File outFile = new File(dir, safeName);
                    try (FileOutputStream out = new FileOutputStream(outFile)) {
                        out.write(bytes);
                    }
                }
                final String msg = "Saved to Downloads/" + safeName;
                runOnUiThread(() -> Toast.makeText(MainActivity.this, msg, Toast.LENGTH_LONG).show());
                return "Downloads/" + safeName;
            } catch (Exception e) {
                return "ERROR:" + e.getMessage();
            }
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Android 15 & 16 (API 35/36) Edge-to-Edge support for Xiaomi HyperOS
        EdgeToEdge.enable(this);
        super.onCreate(savedInstanceState);

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.addJavascriptInterface(new AndroidBackupBridge(), "ArevirAndroidBackup");
            webView.setDownloadListener(new DownloadListener() {
                @Override
                public void onDownloadStart(String url, String userAgent, String contentDisposition, String mimetype, long contentLength) {
                    if (url != null && url.startsWith("blob:")) {
                        String fallbackName = "arevirvan-download.json";
                        if (contentDisposition != null && contentDisposition.contains("filename=")) {
                            fallbackName = contentDisposition.replaceAll(".*filename=\"?([^\";]+)\"?.*", "$1");
                        }
                        final String fn = fallbackName;
                        final String mt = (mimetype != null && !mimetype.isEmpty()) ? mimetype : "application/json";
                        String js = "(async function(){try{var r=await fetch('" + url.replace("'", "\\'") + "');var b=await r.blob();var fr=new FileReader();fr.onloadend=function(){var res=String(fr.result||'');var idx=res.indexOf(',');if(idx>0&&window.ArevirAndroidBackup){window.ArevirAndroidBackup.saveFileToDownloads('" + fn.replace("'", "\\'") + "','" + mt.replace("'", "\\'") + "',res.slice(idx+1));}};fr.readAsDataURL(b);}catch(e){}})();";
                        webView.post(() -> webView.evaluateJavascript(js, null));
                    }
                }
            });
        }
    }
}
`
  );

  try {
    const [iconRes, maskRes] = await Promise.all([
      fetch('/pwa-512x512.png'),
      fetch('/pwa-maskable-512x512.png'),
    ]);
    if (iconRes.ok) {
      zip.file('public/pwa-512x512.png', await iconRes.blob());
    }
    if (maskRes.ok) {
      zip.file('public/pwa-maskable-512x512.png', await maskRes.blob());
    }
  } catch {
    // ignore icon fetch issues offline
  }

  zip.file(
    '.github/workflows/build-apk.yml',
    `name: Build Android 15-16 APK
on:
  push:
    branches: [ main ]
  workflow_dispatch:

jobs:
  build-apk:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - uses: actions/setup-java@v4
        with:
          distribution: 'temurin'
          java-version: '21'
      - name: Install Capacitor & Generate Android Project
        run: |
          npm install
          npx cap add android
          cp android-overrides/MainActivity.java android/app/src/main/java/com/arevirvan/aiapp/MainActivity.java
          if [ -f "android/app/src/main/AndroidManifest.xml" ]; then
            sed -i 's/android:allowBackup="true"/android:allowBackup="false"/g' android/app/src/main/AndroidManifest.xml
          fi
          npx cap sync android
      - name: Apply VanArevir AI App Icon
        run: |
          if [ -f "public/pwa-512x512.png" ]; then
            if ! command -v convert >/dev/null 2>&1; then
              sudo apt-get update && sudo apt-get install -y imagemagick
            fi
            RES_DIR="android/app/src/main/res"
            mkdir -p "$RES_DIR/values"
            printf '<?xml version="1.0" encoding="utf-8"?>\\n<resources>\\n    <color name="ic_launcher_background">#0B0E11</color>\\n</resources>\\n' > "$RES_DIR/values/ic_launcher_background.xml"
            declare -A LAUNCHER_SIZES=( [mdpi]=48 [hdpi]=72 [xhdpi]=96 [xxhdpi]=144 [xxxhdpi]=192 )
            declare -A FG_SIZES=( [mdpi]=108 [hdpi]=162 [xhdpi]=216 [xxhdpi]=324 [xxxhdpi]=432 )
            for density in mdpi hdpi xhdpi xxhdpi xxxhdpi; do
              mkdir -p "$RES_DIR/mipmap-$density"
              convert public/pwa-512x512.png -resize "\${LAUNCHER_SIZES[$density]}x\${LAUNCHER_SIZES[$density]}" "$RES_DIR/mipmap-$density/ic_launcher.png"
              convert public/pwa-maskable-512x512.png -resize "\${LAUNCHER_SIZES[$density]}x\${LAUNCHER_SIZES[$density]}" "$RES_DIR/mipmap-$density/ic_launcher_round.png"
              convert public/pwa-maskable-512x512.png -resize "\${FG_SIZES[$density]}x\${FG_SIZES[$density]}" "$RES_DIR/mipmap-$density/ic_launcher_foreground.png"
            done
          fi
      - name: Build Debug APK (Android 15-16)
        run: |
          cd android
          chmod +x gradlew
          ./gradlew assembleDebug
      - name: Upload APK Artifact
        uses: actions/upload-artifact@v4
        with:
          name: ArevirVan-Ai-App-debug.apk
          path: android/app/build/outputs/apk/debug/app-debug.apk
`
  );

  const blob = await zip.generateAsync({ type: 'blob' });
  triggerDownload(blob, 'ArevirVan-Ai-App-Android-15-16-APK-Project.zip');
}
