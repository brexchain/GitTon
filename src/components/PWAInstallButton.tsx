import React, { useState } from 'react';
import { CheckCircle2, Download, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const isOnline = useOnlineStatus();
  const [showGuide, setShowGuide] = useState(false);

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        setShowGuide(true);
      }
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <div className="flex items-center gap-1.5 shrink-0">
        {!isOnline && (
          <span
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 whitespace-nowrap"
            title="Running offline from local PWA cache"
          >
            <WifiOff className="w-3 h-3" />
            <span className="hidden sm:inline">Offline</span>
          </span>
        )}

        {!isInstalled && (
          <button
            type="button"
            onClick={() => void handleClick()}
            className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#1E2536] dark:text-slate-100 dark:hover:bg-[#273046] transition-colors whitespace-nowrap shrink-0"
            title="Install LuthierLab for offline use"
          >
            <Download className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
            <span>Install</span>
          </button>
        )}
      </div>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 p-0 sm:p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white text-slate-900 dark:border-[#2C354A] dark:bg-[#1B2130] dark:text-slate-100 p-5 flex flex-col gap-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-300 dark:bg-slate-600 rounded-full mx-auto sm:hidden" />

            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                  <Smartphone className="w-4.5 h-4.5 text-amber-600 dark:text-amber-400" />
                </div>
                <div>
                  <h3 className="font-display text-base font-semibold">
                    Install LuthierLab
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Use offline anytime on your phone or desktop
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="rounded-xl bg-slate-50 dark:bg-[#131722] border border-slate-200 dark:border-slate-700/60 p-3.5 text-xs space-y-2 text-slate-700 dark:text-slate-300">
                <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                  <Share className="w-4 h-4 text-sky-500 shrink-0" />
                  <span>Safari on iPhone / iPad</span>
                </div>
                <p>1. Tap the <strong>Share</strong> button in your Safari toolbar.</p>
                <p>2. Scroll down and tap <strong>Add to Home Screen</strong>.</p>
                <p>3. Launch <strong>LuthierLab</strong> from your home screen to tune offline.</p>
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 dark:bg-[#131722] border border-slate-200 dark:border-slate-700/60 p-3.5 text-xs space-y-2 text-slate-700 dark:text-slate-300">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  Add to Home Screen / Desktop
                </p>
                <p>1. Open your browser menu (<strong>⋮</strong> or address-bar install icon).</p>
                <p>2. Tap <strong>Install LuthierLab</strong> or <strong>Add to Home Screen</strong>.</p>
                <p>3. All pitch detection, 3D visuals, and chord wheels run 100% locally offline.</p>
              </div>
            )}

            <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Offline audio DSP &amp; assets cached locally</span>
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};
