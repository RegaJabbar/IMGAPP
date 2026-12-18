import {Download} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {BottomNav} from './components/BottomNav';
import {DownloadPromptModal} from './components/DownloadPromptModal';
import {DownloadsView} from './components/DownloadsView';
import {HomeBrowser} from './components/HomeBrowser';
import {SettingsView} from './components/SettingsView';
import {
  useDownloadManager,
  type FileSystemDirectoryHandleLike,
  type FileSystemFileHandleLike,
} from './hooks/useDownloadManager';
import {translations} from './i18n/translations';
import {
  BUILTIN_HOMEPAGE_URL,
  type AppPreferences,
  type AppTab,
  type GrabbedLink,
  type PendingDownloadRequest,
} from './types/app';
import {suggestFolderForFilename} from './utils/downloadLogic';
import {loadPreferences, savePreferences} from './utils/downloadStore';

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [preferences, setPreferences] = useState<AppPreferences>(() =>
    loadPreferences()
  );
  const [pendingRequest, setPendingRequest] =
    useState<PendingDownloadRequest | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [homePageContext, setHomePageContext] = useState<{
    url: string;
    links: GrabbedLink[];
  }>({url: BUILTIN_HOMEPAGE_URL, links: []});

  const {
    downloads,
    allFolders,
    activeCount,
    totalSpeedBytesPerSec,
    storageStats,
    linkedDirectory,
    setLinkedDirectory,
    startDownload,
    startBatchDownloads,
    importLocalFile,
    pauseDownload,
    resumeDownload,
    pauseAll,
    resumeAll,
    removeDownload,
    removeManyDownloads,
    clearCompleted,
    clearAll,
    createFolder,
    deleteCustomFolder,
    moveToFolder,
    moveManyToFolder,
    renameDownload,
    computeSha256,
    saveCompletedToDevice,
    shareCompletedFile,
  } = useDownloadManager(preferences);

  const t = translations[preferences.language];

  useEffect(() => {
    const root = document.documentElement;
    if (preferences.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.lang = preferences.language === 'ku' ? 'ckb' : 'en';
    root.dir = preferences.language === 'ku' ? 'rtl' : 'ltr';

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute(
        'content',
        preferences.theme === 'dark' ? '#0f172a' : '#0284c7'
      );
    }

    savePreferences(preferences);
  }, [preferences]);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    setTimeout(() => {
      setToastMessage((prev) => (prev === message ? null : prev));
    }, 2800);
  }, []);

  const updatePreferences = useCallback((partial: Partial<AppPreferences>) => {
    setPreferences((prev) => ({...prev, ...partial}));
  }, []);

  const handleInterceptDownload = useCallback(
    (payload: {
      url: string;
      filename: string;
      mimeType?: string;
      sizeBytes?: number | null;
      fromContentDisposition?: boolean;
    }) => {
      const suggestedFolder = suggestFolderForFilename(payload.filename);
      if (preferences.askBeforeDownload) {
        setPendingRequest({
          url: payload.url,
          filename: payload.filename,
          folder: suggestedFolder,
          mimeType: payload.mimeType,
          sizeBytes: payload.sizeBytes,
          fromContentDisposition: payload.fromContentDisposition,
          source: 'browser',
          initialMode: 'single',
        });
        return;
      }

      startDownload({
        url: payload.url,
        filename: payload.filename,
        folder: suggestedFolder,
        mimeType: payload.mimeType,
        totalBytes: payload.sizeBytes ?? null,
        threads: preferences.defaultThreads,
      });
      showToast(t.browser.downloadLinkDetected);
      if (preferences.autoOpenDownloads) {
        setActiveTab('downloads');
      }
    },
    [
      preferences.askBeforeDownload,
      preferences.autoOpenDownloads,
      preferences.defaultThreads,
      startDownload,
      showToast,
      t.browser.downloadLinkDetected,
    ]
  );

  const handleScanPageLinks = useCallback(
    (pageUrl: string, detectedLinks: GrabbedLink[]) => {
      setPendingRequest({
        url: '',
        filename: '',
        folder: 'games',
        source: 'manual',
        initialMode: 'grab',
        grabPageUrl: pageUrl,
        detectedLinks,
      });
    },
    []
  );

  const handleConfirmDownload = useCallback(
    (params: {
      url: string;
      filename: string;
      folder: string;
      totalBytes: number | null;
      mimeType?: string;
      threads: number;
      acceptRanges?: boolean;
      fileHandle?: FileSystemFileHandleLike | null;
      directoryHandle?: FileSystemDirectoryHandleLike | null;
    }) => {
      startDownload({
        url: params.url,
        filename: params.filename,
        folder: params.folder,
        totalBytes: params.totalBytes,
        mimeType: params.mimeType,
        threads: params.threads,
        acceptRanges: params.acceptRanges,
        fileHandle: params.fileHandle,
        directoryHandle: params.directoryHandle,
      });
      showToast(t.browser.downloadLinkDetected);
      if (preferences.autoOpenDownloads || activeTab === 'downloads') {
        setActiveTab('downloads');
      }
    },
    [
      activeTab,
      preferences.autoOpenDownloads,
      showToast,
      startDownload,
      t.browser.downloadLinkDetected,
    ]
  );

  const handleConfirmBatch = useCallback(
    (
      items: Array<{
        url: string;
        filename?: string;
        folder: string;
        threads?: number;
      }>
    ) => {
      startBatchDownloads(items);
      showToast(t.browser.downloadLinkDetected);
      if (preferences.autoOpenDownloads || activeTab === 'downloads') {
        setActiveTab('downloads');
      }
    },
    [
      activeTab,
      preferences.autoOpenDownloads,
      showToast,
      startBatchDownloads,
      t.browser.downloadLinkDetected,
    ]
  );

  const handleOpenManualDownloadModal = useCallback(() => {
    setPendingRequest({
      url: '',
      filename: '',
      folder: 'games',
      source: 'manual',
      initialMode: 'single',
    });
  }, []);

  const handlePageContextChange = useCallback(
    (url: string, links: GrabbedLink[]) => {
      setHomePageContext({url, links});
    },
    []
  );

  return (
    <div
      data-theme={preferences.theme}
      data-lang={preferences.language}
      className="flex min-h-dvh flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100"
    >
      <main
        className={
          activeTab === 'home'
            ? 'fixed inset-x-0 top-0 bottom-16 flex flex-col overflow-hidden'
            : 'min-h-dvh flex-1 overflow-y-auto'
        }
      >
        <HomeBrowser
          isVisible={activeTab === 'home'}
          t={t}
          onInterceptDownload={handleInterceptDownload}
          onScanPageLinks={handleScanPageLinks}
          onPageContextChange={handlePageContextChange}
        />

        {activeTab === 'downloads' && (
          <DownloadsView
            downloads={downloads}
            folders={allFolders}
            storageStats={storageStats}
            totalSpeedBytesPerSec={totalSpeedBytesPerSec}
            t={t}
            onAddNew={handleOpenManualDownloadModal}
            onScanPage={() =>
              handleScanPageLinks(homePageContext.url, homePageContext.links)
            }
            onPause={pauseDownload}
            onResume={resumeDownload}
            onPauseAll={pauseAll}
            onResumeAll={resumeAll}
            onRemove={removeDownload}
            onRemoveMany={removeManyDownloads}
            onSaveToDevice={saveCompletedToDevice}
            onShareFile={shareCompletedFile}
            onClearCompleted={clearCompleted}
            onCreateFolder={createFolder}
            onDeleteFolder={deleteCustomFolder}
            onMoveToFolder={moveToFolder}
            onMoveManyToFolder={moveManyToFolder}
            onRenameDownload={renameDownload}
            onComputeSha256={computeSha256}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            preferences={preferences}
            storageStats={storageStats}
            t={t}
            onUpdatePreferences={updatePreferences}
            onClearCompleted={clearCompleted}
            onClearAllDownloads={clearAll}
          />
        )}
      </main>

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-lg dark:bg-slate-100 dark:text-slate-900"
        >
          <Download className="h-3.5 w-3.5 shrink-0 text-sky-400 dark:text-sky-600" />
          <span>{toastMessage}</span>
        </div>
      )}

      <DownloadPromptModal
        request={pendingRequest}
        askBeforeDownload={preferences.askBeforeDownload}
        defaultThreads={preferences.defaultThreads}
        folders={allFolders}
        linkedDirectory={linkedDirectory}
        t={t}
        onClose={() => setPendingRequest(null)}
        onToggleAskNextTime={(val) =>
          updatePreferences({askBeforeDownload: val})
        }
        onCreateFolder={createFolder}
        onLinkDirectory={setLinkedDirectory}
        onConfirmDownload={handleConfirmDownload}
        onConfirmBatch={handleConfirmBatch}
        onImportLocalFile={importLocalFile}
      />

      <BottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        activeDownloadsCount={activeCount}
        t={t}
      />
    </div>
  );
}
