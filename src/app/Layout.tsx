import type { ReactNode } from 'react';
import { Crown, Dumbbell, History, Microscope, Play, Settings } from 'lucide-react';
import { getMessages } from '../i18n';
import { useSettingsStore } from '../stores/settingsStore';
import { OfflineStatusBadge } from '../components/common/OfflineStatusBadge';

export type AppTab = 'play' | 'review' | 'training' | 'analysis' | 'settings';

interface LayoutProps {
  activeTab: AppTab;
  onChangeTab: (tab: AppTab) => void;
  children: ReactNode;
}

export function Layout({ activeTab, onChangeTab, children }: LayoutProps) {
  const settings = useSettingsStore((s) => s.settings);
  const msg = getMessages(settings.language);

  const navItems: Array<{ id: AppTab; label: string; icon: typeof Play }> = [
    { id: 'play', label: msg.nav.play, icon: Play },
    { id: 'review', label: msg.nav.review, icon: History },
    { id: 'training', label: msg.nav.training, icon: Dumbbell },
    { id: 'analysis', label: msg.nav.analysis, icon: Microscope },
    { id: 'settings', label: msg.nav.settings, icon: Settings },
  ];

  const isLight = settings.theme === 'light';

  return (
    <div
      className={`min-h-screen flex flex-col lg:flex-row ${
        isLight ? 'bg-slate-100 text-slate-900' : 'bg-slate-950 text-slate-100'
      }`}
    >
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:border-e ${
          isLight
            ? 'border-slate-200 bg-white'
            : 'border-slate-800/80 bg-slate-900/90'
        }`}
      >
        <div className="flex items-center gap-3 border-b border-slate-800/60 px-5 py-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-emerald-400">
            <Crown className="h-5 w-5" />
          </div>
          <div>
            <div className="text-base font-bold tracking-tight">{msg.appName}</div>
            <div className="text-xs text-slate-400">{msg.appSubtitle}</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`nav-desktop-${item.id}`}
                onClick={() => onChangeTab(item.id)}
                className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-semibold transition-colors ${
                  active
                    ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/20'
                    : isLight
                      ? 'text-slate-700 hover:bg-slate-100'
                      : 'text-slate-300 hover:bg-slate-800/80'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col min-w-0">
        <header
          className={`sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 backdrop-blur ${
            isLight
              ? 'border-slate-200 bg-white/90'
              : 'border-slate-800/80 bg-slate-950/90'
          }`}
        >
          <div className="flex items-center gap-2 lg:hidden">
            <Crown className="h-5 w-5 text-emerald-400" />
            <span className="font-bold text-base">{msg.appName}</span>
          </div>
          <OfflineStatusBadge />
        </header>

        <main className="flex-1 p-4 pb-24 lg:p-6 lg:pb-8">{children}</main>
      </div>

      {/* Mobile Bottom 5-Tab Navigation */}
      <nav
        aria-label="Mobile navigation"
        className={`fixed bottom-0 inset-x-0 z-30 grid grid-cols-5 border-t backdrop-blur lg:hidden ${
          isLight
            ? 'border-slate-200 bg-white/95'
            : 'border-slate-800 bg-slate-950/95'
        }`}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`nav-mobile-${item.id}`}
              onClick={() => onChangeTab(item.id)}
              className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-semibold transition-colors min-h-[56px] ${
                active
                  ? 'text-emerald-400'
                  : isLight
                    ? 'text-slate-500 hover:text-slate-800'
                    : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
