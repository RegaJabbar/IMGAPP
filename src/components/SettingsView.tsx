import {
  Check,
  Download,
  HardDrive,
  Languages,
  Moon,
  Smartphone,
  Sun,
  Trash2,
} from 'lucide-react';
import {useState} from 'react';
import {usePWAInstall} from '../hooks/usePWAInstall';
import type {LanguageCode, Translations} from '../i18n/translations';
import type {AppPreferences, ThemeMode} from '../types/app';
import type {AppStorageStats} from '../utils/downloadStore';
import {formatBytes} from '../utils/urlRules';

interface SettingsViewProps {
  preferences: AppPreferences;
  storageStats: AppStorageStats;
  t: Translations;
  onUpdatePreferences: (partial: Partial<AppPreferences>) => void;
  onClearCompleted: () => Promise<void>;
  onClearAllDownloads: () => Promise<void>;
}

export function SettingsView({
  preferences,
  storageStats,
  t,
  onUpdatePreferences,
  onClearCompleted,
  onClearAllDownloads,
}: SettingsViewProps) {
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();

  return (
    <section
      aria-label={t.settings.title}
      className="mx-auto w-full max-w-5xl px-4 pb-24 pt-5 sm:px-6 sm:pt-7"
    >
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          {t.settings.title}
        </h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {t.settings.subtitle}
        </p>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Left Column: Appearance, Language, About */}
        <div className="space-y-5">
          {/* Theme */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.settings.appearanceSection}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {t.settings.themeDesc}
            </p>

            <div className="mt-4 grid grid-cols-2 gap-2.5">
              {(
                [
                  ['light', t.settings.lightMode, Sun],
                  ['dark', t.settings.darkMode, Moon],
                ] as Array<[ThemeMode, string, typeof Sun]>
              ).map(([mode, label, Icon]) => {
                const selected = preferences.theme === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onUpdatePreferences({theme: mode})}
                    className={`flex min-h-[48px] items-center justify-center gap-2 whitespace-nowrap rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors ${
                      selected
                        ? 'border-sky-600 bg-sky-50 text-sky-700 dark:border-sky-400 dark:bg-sky-950/60 dark:text-sky-300'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Language */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <Languages className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t.settings.languageSection}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {t.settings.languageDesc}
            </p>

            <div className="mt-4 grid grid-cols-2 gap-2.5">
              {(
                [
                  ['en', t.settings.english],
                  ['ku', t.settings.kurdish],
                ] as Array<[LanguageCode, string]>
              ).map(([lang, label]) => {
                const selected = preferences.language === lang;
                return (
                  <button
                    key={lang}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onUpdatePreferences({language: lang})}
                    className={`flex min-h-[48px] items-center justify-center gap-2 whitespace-nowrap rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors ${
                      selected
                        ? 'border-sky-600 bg-sky-50 text-sky-700 dark:border-sky-400 dark:bg-sky-950/60 dark:text-sky-300'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* About IMGW */}
          <div className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <img
              src="/assets/aistudio/v95hJh1T_400x400_965b72b6.jpg"
              alt="IMGW app icon"
              referrerPolicy="no-referrer"
              className="h-14 w-14 shrink-0 rounded-2xl object-cover ring-1 ring-slate-200 dark:ring-slate-700"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {t.appName}
                </h2>
                <span aria-hidden="true" className="text-slate-400">
                  ·
                </span>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {t.versionLabel}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                {t.settings.aboutDesc}
              </p>
            </div>
          </div>
        </div>

        {/* Right Column: Download Engine & Permanent Storage Wipe */}
        <div className="space-y-5">
          {/* Download Engine Preferences */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <Download className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t.settings.downloadsSection}
              </h2>
            </div>

            <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
              <div className="flex items-center justify-between gap-4 pb-4">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {t.settings.askBeforeDownloadLabel}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {t.settings.askBeforeDownloadDesc}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={preferences.askBeforeDownload}
                  aria-label={t.settings.askBeforeDownloadLabel}
                  onClick={() =>
                    onUpdatePreferences({
                      askBeforeDownload: !preferences.askBeforeDownload,
                    })
                  }
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                    preferences.askBeforeDownload
                      ? 'bg-sky-600 dark:bg-sky-500'
                      : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                      preferences.askBeforeDownload
                        ? 'ltr:translate-x-6 rtl:-translate-x-6'
                        : 'ltr:translate-x-1 rtl:-translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between gap-4 py-4">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {t.settings.autoOpenDownloadsLabel}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {t.settings.autoOpenDownloadsDesc}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={preferences.autoOpenDownloads}
                  aria-label={t.settings.autoOpenDownloadsLabel}
                  onClick={() =>
                    onUpdatePreferences({
                      autoOpenDownloads: !preferences.autoOpenDownloads,
                    })
                  }
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                    preferences.autoOpenDownloads
                      ? 'bg-sky-600 dark:bg-sky-500'
                      : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                      preferences.autoOpenDownloads
                        ? 'ltr:translate-x-6 rtl:-translate-x-6'
                        : 'ltr:translate-x-1 rtl:-translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between gap-4 pt-4">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {t.settings.autoRetryLabel}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {t.settings.autoRetryDesc}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={preferences.autoRetryFailed}
                  aria-label={t.settings.autoRetryLabel}
                  onClick={() =>
                    onUpdatePreferences({
                      autoRetryFailed: !preferences.autoRetryFailed,
                    })
                  }
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                    preferences.autoRetryFailed
                      ? 'bg-sky-600 dark:bg-sky-500'
                      : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                      preferences.autoRetryFailed
                        ? 'ltr:translate-x-6 rtl:-translate-x-6'
                        : 'ltr:translate-x-1 rtl:-translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>

          {/* App Storage & Permanent Deletion */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <HardDrive className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {t.settings.storageSection}
                </h2>
              </div>
              <span className="font-mono-tabular text-xs font-bold text-slate-700 dark:text-slate-200">
                {storageStats.appBytes === 0
                  ? t.downloads.storageCleanLabel
                  : formatBytes(storageStats.appBytes)}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {t.settings.storageMeterDesc}
            </p>

            <div className="mt-4 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => void onClearCompleted()}
                className="min-h-[44px] flex-1 whitespace-nowrap rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {t.settings.clearCompletedBtn}
              </button>

              {!confirmClearAll ? (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-rose-200 px-4 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{t.settings.clearAllBtn}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={async () => {
                    await onClearAllDownloads();
                    setConfirmClearAll(false);
                  }}
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>{t.settings.confirmPermanentWipeBtn}</span>
                </button>
              )}
            </div>

            <p className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">
              {t.settings.permanentDeleteNote}
            </p>

            {!isInstalled && (isInstallable || isIOS) && (
              <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50/70 p-4 dark:border-sky-900 dark:bg-sky-950/40">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {t.settings.installAppTitle}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                      {isIOS
                        ? t.settings.iosInstallHint
                        : t.settings.installAppDesc}
                    </p>
                  </div>
                  {isInstallable && (
                    <button
                      type="button"
                      onClick={() => void install()}
                      className="flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-sky-500"
                    >
                      <Smartphone className="h-4 w-4" />
                      <span>{t.settings.installAppBtn}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
