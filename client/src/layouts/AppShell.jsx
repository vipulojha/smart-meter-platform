import { Outlet, useLocation } from 'react-router-dom';
import { useEffect, useMemo, useState } from 'react';
import Sidebar from '../components/layout/Sidebar';
import Topbar from '../components/layout/Topbar';
import Breadcrumbs from '../components/layout/Breadcrumbs';

const routeLabels = {
  dashboard: 'Dashboard',
  upload: 'Upload',
  analytics: 'Analytics',
  reports: 'Reports',
  settings: 'Settings',
};

export default function AppShell() {
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'light');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
  }, [theme]);

  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  const breadcrumbItems = useMemo(() => {
    const segments = location.pathname.split('/').filter(Boolean);
    if (segments.length === 0) {
      return [{ label: 'Dashboard', to: '/dashboard' }];
    }
    return segments.map((segment, index) => ({
      label: routeLabels[segment] || segment,
      to: `/${segments.slice(0, index + 1).join('/')}`,
      current: index === segments.length - 1,
    }));
  }, [location.pathname]);

  return (
    <div className="min-h-screen bg-base-200 text-base-content">
      <div className="drawer lg:drawer-open">
        <input
          id="app-shell-drawer"
          type="checkbox"
          className="drawer-toggle"
          checked={sidebarOpen}
          onChange={(event) => setSidebarOpen(event.target.checked)}
          readOnly
        />
        <div className="drawer-content flex min-h-screen flex-col">
          <Topbar
            onMenuClick={() => setSidebarOpen(true)}
            onCollapseToggle={() => setSidebarCollapsed((value) => !value)}
            theme={theme}
            onThemeToggle={() => setTheme(theme === 'light' ? 'dark' : 'light')}
          />
          <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
            <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
              <Breadcrumbs items={breadcrumbItems} />
              <div className="rounded-3xl border border-base-300 bg-base-100 p-4 shadow-sm sm:p-6">
                <Outlet />
              </div>
            </div>
          </main>
        </div>
        <div className="drawer-side z-40">
          <label htmlFor="app-shell-drawer" className="drawer-overlay" />
          <Sidebar collapsed={sidebarCollapsed} onCollapseToggle={() => setSidebarCollapsed((value) => !value)} />
        </div>
      </div>
    </div>
  );
}
