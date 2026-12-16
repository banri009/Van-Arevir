import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Download, FileArchive, Package, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { downloadAndroidApkProjectZip } from '../utils/exportUtils';

interface AndroidApkModalProps {
  open: boolean;
  onClose: () => void;
  onOpenApkStudio?: () => void;
}

export const AndroidApkModal: React.FC<AndroidApkModalProps> = ({
  open,
  onClose,
  onOpenApkStudio,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [doneMsg, setDoneMsg] = useState('');

  const handleDownloadProject = async () => {
    setDownloadingZip(true);
    setDoneMsg('');
    try {
      await downloadAndroidApkProjectZip();
      setDoneMsg('Android 15-16 Capacitor APK project ZIP downloaded.');
    } catch (err) {
      setDoneMsg(err instanceof Error ? err.message : 'Failed to generate ZIP.');
    } finally {
      setDownloadingZip(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/45 dark:bg-black/70 backdrop-blur-sm"
          />

          <motion.div
            initial={{ y: '100%', opacity: 0.6 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.1] shadow-2xl p-5 pb-safe max-h-[88dvh] overflow-y-auto"
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mb-4 sm:hidden" />

            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <img
                  src="/pwa-512x512.png"
                  alt="VanArevir AI App Icon"
                  className="w-10 h-10 rounded-xl object-cover border border-slate-200/85 dark:border-white/[0.12] shrink-0 shadow-xs"
                />
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Android 15–16 &amp; APK Setup
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Optimized for Poco X6 Pro &amp; Xiaomi HyperOS
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Android modal"
                className="min-h-[44px] min-w-[44px] rounded-full bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200/80 dark:hover:bg-white/[0.1] flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {doneMsg && (
              <div className="mb-4 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] px-3.5 py-2.5 text-xs text-[var(--accent-text)] font-medium">
                {doneMsg}
              </div>
            )}

            <div className="space-y-4">
              {/* Instant Android WebAPK Install */}
              <div className="rounded-2xl bg-slate-50 dark:bg-[#1A2129] border border-slate-200/85 dark:border-white/[0.08] p-4">
                <div className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
                  1. Instant Install on Poco X6 Pro (WebAPK)
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed mb-3">
                  Chrome and Brave on Android 15–16 package this PWA as a standalone WebAPK with full edge-to-edge display, offline cache, and your VanArevir AI Eye home screen icon.
                </p>

                {isInstalled ? (
                  <div className="flex items-center gap-2 text-xs font-medium text-[var(--accent-text)]">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Running as installed standalone app</span>
                  </div>
                ) : isInstallable ? (
                  <button
                    type="button"
                    onClick={install}
                    className="w-full min-h-[46px] rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-[var(--accent-on-solid)] text-sm font-medium flex items-center justify-center gap-2 transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    <span>Install ArevirVan Ai App</span>
                  </button>
                ) : isIOS ? (
                  <p className="text-xs text-slate-700 dark:text-slate-300 bg-white dark:bg-[#0B0E11] rounded-xl p-3 border border-slate-200/85 dark:border-white/[0.06]">
                    In Safari, tap <strong>Share</strong> and choose{' '}
                    <strong>Add to Home Screen</strong>.
                  </p>
                ) : (
                  <div className="text-xs text-slate-700 dark:text-slate-300 bg-white dark:bg-[#0B0E11] rounded-xl p-3 border border-slate-200/85 dark:border-white/[0.06] space-y-1">
                    <div>1. Open this page in Chrome or Brave on Android 15/16.</div>
                    <div>2. Tap the browser menu (⋮) and select <strong>Add to Home screen</strong> or <strong>Install app</strong>.</div>
                    <div>3. Confirm <strong>Install</strong> to generate the Android app shortcut.</div>
                  </div>
                )}
              </div>

              {/* Download APK Project ZIP */}
              <div className="rounded-2xl bg-slate-50 dark:bg-[#1A2129] border border-slate-200/85 dark:border-white/[0.08] p-4">
                <div className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
                  2. Build Standalone .apk File (API 35 &amp; 36)
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed mb-3">
                  GitHub Actions builds <span className="font-mono text-slate-800 dark:text-slate-200">app-debug.apk</span> using your custom icon from{' '}
                  <span className="font-mono text-slate-800 dark:text-slate-200">public/pwa-512x512.png</span> and{' '}
                  <span className="font-mono text-slate-800 dark:text-slate-200">public/pwa-maskable-512x512.png</span>. You can also download the standalone project ZIP below.
                </p>

                <button
                  type="button"
                  onClick={handleDownloadProject}
                  disabled={downloadingZip}
                  className="w-full min-h-[46px] rounded-xl bg-white dark:bg-white/[0.08] hover:bg-slate-100 dark:hover:bg-white/[0.14] border border-slate-200/85 dark:border-white/[0.1] text-slate-900 dark:text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                >
                  <FileArchive className="w-4 h-4 text-[var(--accent-text)]" />
                  <span>
                    {downloadingZip
                      ? 'Packaging Project...'
                      : 'Download Android 15-16 APK Project (.zip)'}
                  </span>
                </button>
              </div>

              {onOpenApkStudio && (
                <div className="rounded-2xl bg-slate-50 dark:bg-[#1A2129] border border-slate-200/85 dark:border-white/[0.08] p-4">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
                    3. Inspect or Tweak an Existing .APK
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed mb-3">
                    Open any <span className="font-mono text-slate-800 dark:text-slate-200">.apk</span> file to decode its manifest, swap icons, edit assets with AI, and repack it.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenApkStudio();
                    }}
                    className="w-full min-h-[46px] rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-[var(--accent-on-solid)] text-sm font-medium flex items-center justify-center gap-2 transition-colors"
                  >
                    <Package className="w-4 h-4" />
                    <span>Open APK Viewer &amp; Editor</span>
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
