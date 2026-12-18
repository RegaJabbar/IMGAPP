import {Download, Home, Settings} from 'lucide-react';
import type {Translations} from '../i18n/translations';
import type {AppTab} from '../types/app';

interface BottomNavProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  activeDownloadsCount: number;
  t: Translations;
}

export function BottomNav({
  activeTab,
  onSelectTab,
  activeDownloadsCount,
  t,
}: BottomNavProps) {
  const items: Array<{
    id: AppTab;
    label: string;
    Icon: typeof Home;
    badgeCount?: number;
  }> = [
    {id: 'home', label: t.tabs.home, Icon: Home},
    {
      id: 'downloads',
      label: t.tabs.downloads,
      Icon: Download,
      badgeCount: activeDownloadsCount > 0 ? activeDownloadsCount : undefined,
    },
    {id: 'settings', label: t.tabs.settings, Icon: Settings},
  ];

  return (
    <nav
      aria-label="Primary navigation"
      dir="ltr"
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 pb-safe"
    >
      <div className="mx-auto grid h-16 max-w-5xl grid-cols-3 items-center px-2">
        {items.map(({id, label, Icon, badgeCount}) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={isActive ? 'page' : undefined}
              className={`group relative flex min-h-[48px] w-full flex-col items-center justify-center rounded-xl px-2 py-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                isActive
                  ? 'text-sky-600 dark:text-sky-400'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <span className="relative flex items-center justify-center">
                <Icon
                  className="h-[22px] w-[22px] transition-transform duration-150 group-active:scale-95"
                  strokeWidth={isActive ? 2.4 : 1.9}
                />
                {badgeCount !== undefined && (
                  <span
                    aria-label={`${badgeCount} active`}
                    className="font-mono-tabular absolute -top-1.5 -right-3 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-sky-600 px-1 text-[10px] font-semibold text-white dark:bg-sky-500"
                  >
                    {badgeCount}
                  </span>
                )}
              </span>
              <span
                className={`mt-1 whitespace-nowrap text-[11px] leading-none tracking-tight ${
                  isActive ? 'font-semibold' : 'font-medium'
                }`}
              >
                {label}
              </span>
              {isActive && (
                <span
                  aria-hidden="true"
                  className="mt-1 h-0.5 w-5 rounded-full bg-sky-600 dark:bg-sky-400"
                />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
