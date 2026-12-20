import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Upload,
  FolderKanban,
  LayoutDashboard,
  BarChart3,
  MapPin,
  Share2,
  Grid3X3,
  PhoneCall,
  Table2,
  Globe,
  Clock,
  Bot,
  Settings,
  Sun,
  Moon,
  LogOut,
  Menu,
  X,
  Plus,
  Shield,
  ShieldCheck,
} from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { useCases } from '@/context/CaseContext';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Data & Cases',
    items: [
      { to: '/import', label: 'Import Data', icon: Upload },
      { to: '/cases', label: 'Cases', icon: FolderKanban },
      { to: '/evidence', label: 'Evidence Vault', icon: ShieldCheck },
    ],
  },
  {
    title: 'CDR Analysis',
    items: [
      { to: '/overview', label: 'Overview', icon: LayoutDashboard },
      { to: '/analytics', label: 'Analytics', icon: BarChart3 },
      { to: '/map', label: 'Location Map', icon: MapPin },
      { to: '/network', label: 'Network Graph', icon: Share2 },
      { to: '/matrix', label: 'Entity Matrix', icon: Grid3X3 },
      { to: '/trace', label: 'Number Trace', icon: PhoneCall },
      { to: '/records', label: 'Records Table', icon: Table2 },
    ],
  },
  {
    title: 'IPDR & Linking',
    items: [
      { to: '/ipdr', label: 'IPDR Analysis', icon: Globe },
      { to: '/timeline', label: 'Unified Timeline', icon: Clock },
    ],
  },
  {
    title: 'Local AI',
    items: [
      { to: '/ai', label: 'AI Assistant', icon: Bot },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
  },
];

export function AppShell() {
  const { theme, toggleTheme } = useTheme();
  const { username, logout } = useAuth();
  const { cases, activeCaseId, activeCase, selectCase, createNewCase } = useCases();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [creatingQuickCase, setCreatingQuickCase] = useState(false);
  const [quickCaseName, setQuickCaseName] = useState('');
  const navigate = useNavigate();

  const handleQuickCreateCase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickCaseName.trim()) return;
    await createNewCase(quickCaseName.trim());
    setQuickCaseName('');
    setCreatingQuickCase(false);
  };

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-68 shrink-0 flex flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-500">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold leading-tight text-slate-900 dark:text-white">
                CDR / IPDR AI
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Forensic Analyzer
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Active Case Switcher */}
        <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Active Case
            </span>
            <button
              type="button"
              onClick={() => setCreatingQuickCase((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              New Case
            </button>
          </div>

          {creatingQuickCase ? (
            <form onSubmit={handleQuickCreateCase} className="flex gap-1.5">
              <input
                type="text"
                value={quickCaseName}
                onChange={(e) => setQuickCaseName(e.target.value)}
                placeholder="Case name..."
                autoFocus
                className="flex-1 min-w-0 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-sky-500"
              />
              <button
                type="submit"
                className="px-2.5 py-1.5 rounded-md bg-sky-600 text-white text-xs font-medium hover:bg-sky-500 cursor-pointer"
              >
                Add
              </button>
            </form>
          ) : (
            <select
              value={activeCaseId ?? ''}
              onChange={(e) => selectCase(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.cdrCount + c.ipdrCount})
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 overflow-y-auto p-3 space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.title}>
              <div className="px-2.5 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {group.title}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={() => setSidebarOpen(false)}
                      className={({ isActive }) =>
                        `flex items-center justify-between px-2.5 py-2 rounded-lg text-sm font-medium transition ${
                          isActive
                            ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                        }`
                      }
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span>{item.label}</span>
                      </span>
                      {item.badge && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                          {item.badge}
                        </span>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Footer */}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span className="truncate">Analyst: {username}</span>
          <button
            type="button"
            onClick={() => {
              logout();
              navigate('/');
            }}
            className="inline-flex items-center gap-1 text-slate-500 hover:text-rose-500 transition cursor-pointer"
            title="Sign out"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-4 lg:px-6 border-b border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 backdrop-blur flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate text-slate-900 dark:text-white">
                {activeCase?.name ?? 'Loading case...'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {activeCase?.files.length ?? 0} file(s) loaded · Browser IndexedDB
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="hidden sm:flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-sky-500/15 text-sky-600 dark:text-sky-400 border border-sky-500/20">
                {activeCase?.cdrCount.toLocaleString() ?? 0} CDR
              </span>
              <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                {activeCase?.ipdrCount.toLocaleString() ?? 0} IPDR
              </span>
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              title="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 overflow-x-hidden">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
