import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Home,
  Lock,
  RotateCw,
  ScanSearch,
  Search,
  WifiOff,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import type {Translations} from '../i18n/translations';
import {useOnlineStatus} from '../hooks/useOnlineStatus';
import {BUILTIN_HOMEPAGE_URL, type GrabbedLink} from '../types/app';
import {
  addRecentSearch,
  buildHomeSiteSearchUrl,
  extractFilenameFromUrl,
  extractHomeSearchQuery,
  isAllowedHomeSiteUrl,
  removeRecentSearch,
} from '../utils/urlRules';

const RECENT_SEARCHES_KEY = 'imgw_recent_searches';

function loadRecentSearches(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, 6);
  } catch {
    return [];
  }
}

interface HomeBrowserProps {
  isVisible: boolean;
  t: Translations;
  onInterceptDownload: (payload: {
    url: string;
    filename: string;
    mimeType?: string;
    sizeBytes?: number | null;
    fromContentDisposition?: boolean;
  }) => void;
  onScanPageLinks: (pageUrl: string, detectedLinks: GrabbedLink[]) => void;
  onPageContextChange?: (pageUrl: string, detectedLinks: GrabbedLink[]) => void;
}

interface NavState {
  history: string[];
  index: number;
}

export function HomeBrowser({
  isVisible,
  t,
  onInterceptDownload,
  onScanPageLinks,
  onPageContextChange,
}: HomeBrowserProps) {
  const isOnline = useOnlineStatus();
  const [navState, setNavState] = useState<NavState>({
    history: [BUILTIN_HOMEPAGE_URL],
    index: 0,
  });
  const [pageTitle, setPageTitle] = useState('iMobile Gaming');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    typeof window !== 'undefined' ? loadRecentSearches() : []
  );
  const [detectedLinks, setDetectedLinks] = useState<GrabbedLink[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [restrictedNotice, setRestrictedNotice] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchContainerRef = useRef<HTMLFormElement | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const currentUrl =
    navState.history[navState.index] || BUILTIN_HOMEPAGE_URL;

  useEffect(() => {
    setSearchQuery(extractHomeSearchQuery(currentUrl));
  }, [currentUrl]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        RECENT_SEARCHES_KEY,
        JSON.stringify(recentSearches)
      );
    } catch {
      // ignore storage quota errors
    }
  }, [recentSearches]);

  useEffect(() => {
    if (!isSearchFocused) return;
    const handleOutsideClick = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (
        target &&
        searchContainerRef.current &&
        !searchContainerRef.current.contains(target)
      ) {
        setIsSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick, {passive: true});
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
    };
  }, [isSearchFocused]);

  const proxiedSrc = useMemo(() => {
    const separator = reloadNonce > 0 ? `&_r=${reloadNonce}` : '';
    return `/api/browser/proxy?url=${encodeURIComponent(currentUrl)}${separator}`;
  }, [currentUrl, reloadNonce]);

  const showRestrictedNotice = useCallback(() => {
    setRestrictedNotice(true);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setRestrictedNotice(false);
      noticeTimerRef.current = null;
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const navigateTo = useCallback(
    (rawTarget: string) => {
      if (!isAllowedHomeSiteUrl(rawTarget)) {
        setIsLoading(false);
        showRestrictedNotice();
        return;
      }
      setLoadError(false);
      setIsLoading(true);
      setDetectedLinks([]);
      setNavState((prev) => {
        const sliced = prev.history.slice(0, prev.index + 1);
        if (sliced[sliced.length - 1] === rawTarget) {
          return {history: sliced, index: prev.index};
        }
        const nextHistory = [...sliced, rawTarget];
        return {history: nextHistory, index: nextHistory.length - 1};
      });
    },
    [showRestrictedNotice]
  );

  useEffect(() => {
    onPageContextChange?.(currentUrl, detectedLinks);
  }, [currentUrl, detectedLinks, onPageContextChange]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'IMGW_NAVIGATE' && typeof data.url === 'string') {
        navigateTo(data.url);
      } else if (data.type === 'IMGW_PAGE_LOADED') {
        setIsLoading(false);
        setLoadError(false);
        if (typeof data.title === 'string' && data.title.trim()) {
          setPageTitle(data.title.trim());
        }
        if (Array.isArray(data.detectedLinks)) {
          const validLinks: GrabbedLink[] = data.detectedLinks
            .filter(
              (item: unknown): item is {url: string; label?: string; filename?: string} =>
                Boolean(item) &&
                typeof item === 'object' &&
                typeof (item as {url?: unknown}).url === 'string'
            )
            .map((item: {url: string; label?: string; filename?: string}) => ({
              url: item.url,
              filename: item.filename || extractFilenameFromUrl(item.url),
              label: item.label || extractFilenameFromUrl(item.url),
            }));
          setDetectedLinks(validLinks);
        }
      } else if (
        data.type === 'IMGW_DOWNLOAD_REQUEST' &&
        typeof data.url === 'string'
      ) {
        setIsLoading(false);
        const filename =
          typeof data.filename === 'string' && data.filename.trim()
            ? data.filename.trim()
            : extractFilenameFromUrl(data.url);
        onInterceptDownload({
          url: data.url,
          filename,
          mimeType:
            typeof data.contentType === 'string' ? data.contentType : undefined,
          sizeBytes:
            typeof data.sizeBytes === 'number' ? data.sizeBytes : undefined,
          fromContentDisposition: Boolean(data.fromContentDisposition),
        });

        // If a page redirect landed directly on a file download URL, step back so the iframe stays on the webpage
        if (data.fromRedirect) {
          setNavState((prev) => {
            if (prev.index > 0) {
              return {...prev, index: prev.index - 1};
            }
            return prev;
          });
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [navigateTo, onInterceptDownload]);

  const canGoBack = navState.index > 0;
  const canGoForward = navState.index < navState.history.length - 1;

  const handleBack = () => {
    if (!canGoBack) return;
    setLoadError(false);
    setIsLoading(true);
    setNavState((prev) => ({
      ...prev,
      index: Math.max(0, prev.index - 1),
    }));
  };

  const handleForward = () => {
    if (!canGoForward) return;
    setLoadError(false);
    setIsLoading(true);
    setNavState((prev) => ({
      ...prev,
      index: Math.min(prev.history.length - 1, prev.index + 1),
    }));
  };

  const handleReload = () => {
    setLoadError(false);
    setIsLoading(true);
    setReloadNonce((n) => n + 1);
  };

  const runSiteSearch = (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (trimmed) {
      setRecentSearches((prev) => addRecentSearch(prev, trimmed));
    }
    setSearchQuery(trimmed);
    setIsSearchFocused(false);
    // Dismiss Android soft keyboard so results are immediately visible
    searchInputRef.current?.blur();

    const targetUrl = buildHomeSiteSearchUrl(trimmed);
    if (targetUrl === currentUrl) {
      handleReload();
    } else {
      navigateTo(targetUrl);
    }
  };

  const handleGoHome = () => {
    setSearchQuery('');
    setIsSearchFocused(false);
    searchInputRef.current?.blur();
    if (currentUrl === BUILTIN_HOMEPAGE_URL) {
      handleReload();
    } else {
      navigateTo(BUILTIN_HOMEPAGE_URL);
    }
  };

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    runSiteSearch(searchQuery);
  };

  const handleClearSearch = () => {
    const activeQuery = extractHomeSearchQuery(currentUrl);
    const shouldReturnHome =
      Boolean(activeQuery) &&
      searchQuery.trim().toLowerCase() === activeQuery.toLowerCase();
    setSearchQuery('');
    if (shouldReturnHome) {
      setIsSearchFocused(false);
      searchInputRef.current?.blur();
      navigateTo(BUILTIN_HOMEPAGE_URL);
    } else {
      searchInputRef.current?.focus();
    }
  };

  const handleRemoveRecent = (item: string) => {
    setRecentSearches((prev) => removeRecentSearch(prev, item));
  };

  const handleClearAllRecent = () => {
    setRecentSearches([]);
  };

  const showRecentDropdown = isSearchFocused && recentSearches.length > 0;

  return (
    <section
      aria-label={t.tabs.home}
      className={`${
        isVisible ? 'flex' : 'hidden'
      } min-h-0 flex-1 w-full flex-col bg-white dark:bg-slate-950`}
    >
      {/* Responsive sticky toolbar: two roomy rows on mobile Android, single row on desktop */}
      <header className="sticky top-0 z-30 flex shrink-0 flex-wrap items-center gap-x-1.5 gap-y-2 border-b border-slate-200 bg-white/95 px-2.5 py-2 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 sm:h-[58px] sm:flex-nowrap sm:gap-2.5 sm:px-4 sm:py-0">
        <div className="order-1 flex min-w-0 flex-1 items-center gap-1 sm:flex-none sm:shrink-0">
          <img
            src="/assets/aistudio/v95hJh1T_400x400_965b72b6.jpg"
            alt="IMGW icon"
            referrerPolicy="no-referrer"
            className="h-8 w-8 shrink-0 rounded-lg object-cover ring-1 ring-slate-200 dark:ring-slate-700"
          />
          <button
            type="button"
            onClick={handleBack}
            disabled={!canGoBack}
            aria-label={t.browser.back}
            className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800 sm:min-w-[38px]"
          >
            <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
          </button>
          <button
            type="button"
            onClick={handleForward}
            disabled={!canGoForward}
            aria-label={t.browser.forward}
            className="hidden min-h-[40px] min-w-[38px] shrink-0 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-35 sm:flex dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ArrowRight className="h-4 w-4 rtl:rotate-180" />
          </button>
          <div
            dir="ltr"
            className="flex min-w-0 items-center gap-1 ps-0.5 sm:hidden"
          >
            <Lock className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span className="truncate text-xs font-semibold text-slate-700 dark:text-slate-200">
              imgytb.blogspot.com
            </span>
          </div>
        </div>

        <form
          ref={searchContainerRef}
          onSubmit={handleSearchSubmit}
          role="search"
          className="relative order-3 w-full basis-full sm:order-2 sm:mx-auto sm:w-auto sm:max-w-xl sm:flex-1 sm:basis-auto"
        >
          <div className="flex h-[46px] w-full min-w-0 items-center rounded-xl border border-slate-300/90 bg-slate-50 ps-2.5 pe-1.5 shadow-sm transition-all focus-within:border-sky-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-sky-500/20 dark:border-slate-700 dark:bg-slate-800/95 dark:focus-within:border-sky-400 dark:focus-within:bg-slate-900 sm:h-[40px] sm:ps-2 sm:pe-1 sm:shadow-none">
            <Search
              aria-hidden="true"
              className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-400"
            />
            <input
              ref={searchInputRef}
              type="search"
              inputMode="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              onFocus={() => setIsSearchFocused(true)}
              enterKeyHint="search"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder={t.browser.searchPlaceholder}
              aria-label={t.browser.searchPlaceholder}
              data-testid="home-site-search-input"
              className="min-w-0 flex-1 bg-transparent px-2 text-[16px] font-medium text-slate-900 placeholder:text-slate-500 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-400 sm:text-[13px] [&::-webkit-search-cancel-button]:hidden"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={handleClearSearch}
                aria-label={t.browser.clearSearch}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100 sm:h-7 sm:w-7"
              >
                <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              </button>
            )}
            <button
              type="submit"
              aria-label={t.browser.searchSubmit}
              data-testid="home-site-search-submit"
              className="ms-1 flex h-[34px] shrink-0 items-center justify-center whitespace-nowrap rounded-lg bg-sky-600 px-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-sky-700 active:bg-sky-800 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 sm:h-[30px] sm:px-3 sm:text-xs"
            >
              {t.browser.searchButton}
            </button>
          </div>

          {showRecentDropdown && (
            <div
              role="region"
              aria-label={t.browser.recentSearches}
              data-testid="home-recent-searches"
              className="absolute inset-x-0 top-[calc(100%+6px)] z-40 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2 dark:border-slate-800">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  {t.browser.recentSearches}
                </span>
                <button
                  type="button"
                  onClick={handleClearAllRecent}
                  className="rounded-md px-2 py-1 text-xs font-semibold text-sky-600 transition-colors hover:bg-sky-50 dark:text-sky-400 dark:hover:bg-sky-950/60"
                >
                  {t.browser.clearRecent}
                </button>
              </div>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {recentSearches.map((item) => (
                  <li key={item} className="flex items-center">
                    <button
                      type="button"
                      onClick={() => runSiteSearch(item)}
                      className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 px-3 text-start text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 active:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
                    >
                      <Clock className="h-4 w-4 shrink-0 text-slate-400" />
                      <span className="truncate">{item}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveRecent(item)}
                      aria-label={`${t.browser.removeRecent}: ${item}`}
                      className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </form>

        <div className="order-2 ms-auto flex shrink-0 items-center gap-0.5 sm:order-3 sm:ms-0">
          <button
            type="button"
            onClick={() => onScanPageLinks(currentUrl, detectedLinks)}
            aria-label={t.browser.scanPageFiles}
            title={t.browser.scanPageFiles}
            className="relative flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 sm:min-w-[38px]"
          >
            <ScanSearch className="h-4 w-4" />
            {detectedLinks.length > 0 && (
              <span className="absolute top-1 end-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-sky-600 px-1 text-[9px] font-bold text-white">
                {detectedLinks.length > 9 ? '9+' : detectedLinks.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={handleReload}
            aria-label={t.browser.reload}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 sm:min-w-[38px]"
          >
            <RotateCw
              className={`h-4 w-4 ${isLoading ? 'animate-spin text-sky-600 dark:text-sky-400' : ''}`}
            />
          </button>
          <button
            type="button"
            onClick={handleGoHome}
            aria-label={t.browser.goHome}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 sm:min-w-[38px]"
          >
            <Home className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Thin top loading bar */}
      {isLoading && (
        <div
          role="progressbar"
          aria-label={t.browser.loading}
          className="h-0.5 w-full overflow-hidden bg-slate-200 dark:bg-slate-800"
        >
          <div className="h-full w-2/5 animate-pulse bg-sky-600 dark:bg-sky-400" />
        </div>
      )}

      {/* Embedded in-app viewport */}
      <div className="relative min-h-0 flex-1 overflow-hidden bg-white dark:bg-slate-950">
        {restrictedNotice && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none absolute inset-x-3 top-3 z-20 flex justify-center"
          >
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white/95 px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-lg backdrop-blur-md dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100">
              <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>{t.browser.restrictedSiteNotice}</span>
            </div>
          </div>
        )}
        {!isOnline ? (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
              <WifiOff className="h-7 w-7" />
            </div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {t.browser.offlineTitle}
            </h2>
            <p className="mt-1.5 max-w-sm text-sm text-slate-600 dark:text-slate-400">
              {t.browser.offlineDesc}
            </p>
            <button
              type="button"
              onClick={handleReload}
              className="mt-5 min-h-[44px] whitespace-nowrap rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-700"
            >
              {t.browser.retry}
            </button>
          </div>
        ) : loadError ? (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {t.browser.errorTitle}
            </h2>
            <p className="mt-1.5 max-w-sm text-sm text-slate-600 dark:text-slate-400">
              {t.browser.errorDesc}
            </p>
            <div className="mt-5 flex items-center gap-3">
              <button
                type="button"
                onClick={handleReload}
                className="min-h-[44px] whitespace-nowrap rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-700"
              >
                {t.browser.retry}
              </button>
              <button
                type="button"
                onClick={handleGoHome}
                className="min-h-[44px] whitespace-nowrap rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {t.browser.openHome}
              </button>
            </div>
          </div>
        ) : (
          <iframe
            ref={iframeRef}
            title={pageTitle || 'IMGW Browser'}
            src={proxiedSrc}
            onLoad={() => setIsLoading(false)}
            onError={() => {
              setIsLoading(false);
              setLoadError(true);
            }}
            data-testid="imgw-browser-frame"
            className="absolute inset-0 h-full w-full border-0 bg-white"
            sandbox="allow-scripts allow-forms allow-same-origin allow-popups-to-escape-sandbox"
          />
        )}
      </div>
    </section>
  );
}
