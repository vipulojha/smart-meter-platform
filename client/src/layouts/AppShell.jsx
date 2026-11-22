import { Outlet, useLocation } from 'react-router-dom';
import { useEffect, useMemo, useState } from 'react';
import Sidebar from '../components/layout/Sidebar';
import Topbar from '../components/layout/Topbar';
import Breadcrumbs from '../components/layout/Breadcrumbs';

const routeLabels = {
  dashboard: 'Dashboard',
  upload: 'Datasets',
  compare: 'Compare',
  combine: 'Combine',
  schema: 'Columns',
  profile: 'Profile',
  analytics: 'Analytics',
  recommendations: 'Recommendations',
  reports: 'Reports',
  notifications: 'Notifications',
  'audit-logs': 'Audit Logs',
  users: 'Users',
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
    if (segments.length === 0 || segments[0] === 'dashboard') {
      return [];
    }

    const searchParams = new window.URLSearchParams(location.search);

    // Bounded dataset inspection workflows
    if (segments[0] === 'upload' && segments[1] && ['preview', 'schema', 'profile'].includes(segments[2])) {
      return [
        { label: 'Datasets', to: '/upload' },
        { label: 'Dataset', to: `/upload/${segments[1]}/preview` },
        { label: routeLabels[segments[2]], to: location.pathname, current: true },
      ];
    }

    // Schema comparison
    if (segments[0] === 'upload' && segments[1] === 'compare') {
      return [
        { label: 'Datasets', to: '/upload' },
        { label: 'Compare', to: location.pathname + location.search, current: true },
      ];
    }

    // Analytics with active dataset context
    if (segments[0] === 'analytics' && searchParams.has('dataset')) {
      const uploadId = searchParams.get('dataset');
      if (segments[1] === 'dashboard') {
        return [
          { label: 'Datasets', to: '/upload' },
          { label: 'Dataset', to: `/upload/${uploadId}/preview` },
          { label: 'Analytics', to: `/analytics?dataset=${uploadId}` },
          { label: 'Generated Dashboard', to: location.pathname + location.search, current: true },
        ];
      }
      return [
        { label: 'Datasets', to: '/upload' },
        { label: 'Dataset', to: `/upload/${uploadId}/preview` },
        { label: 'Analytics', to: location.pathname + location.search, current: true },
      ];
    }

    // Reports with active dataset context
    if (segments[0] === 'reports' && searchParams.has('dataset')) {
      const uploadId = searchParams.get('dataset');
      return [
        { label: 'Datasets', to: '/upload' },
        { label: 'Dataset', to: `/upload/${uploadId}/preview` },
        { label: 'Reports', to: location.pathname + location.search, current: true },
      ];
    }

    return segments.map((segment, index) => ({
      label: routeLabels[segment] || segment,
      to: `/${segments.slice(0, index + 1).join('/')}`,
      current: index === segments.length - 1,
    }));
  }, [location.pathname, location.search]);

  return (
    <div className="min-h-screen bg-surface text-on-surface antialiased">
      <a
        href="#main-content"
        className="sr-only z-[100] rounded-lg bg-primary px-4 py-2 text-primary-content focus:not-sr-only focus:fixed focus:left-4 focus:top-4 shadow-md"
      >
        Skip to main content
      </a>
      <div className="drawer lg:drawer-open">
        <input
          id="app-shell-drawer"
          type="checkbox"
          className="drawer-toggle"
          checked={sidebarOpen}
          onChange={(event) => setSidebarOpen(event.target.checked)}
          readOnly
        />
        <div className="drawer-content flex min-h-screen flex-col bg-surface">
          <Topbar
            onMenuClick={() => setSidebarOpen(true)}
            onCollapseToggle={() => setSidebarCollapsed((value) => !value)}
            theme={theme}
            onThemeToggle={() => setTheme(theme === 'light' ? 'dark' : 'light')}
          />
          <main id="main-content" className="flex-1 px-4 py-5 sm:px-6 lg:px-8">
            <div className="mx-auto flex w-full max-w-shell flex-col gap-4">
              <Breadcrumbs items={breadcrumbItems} />
              <div>
                <Outlet />
              </div>
            </div>
          </main>
        </div>
        <div className="drawer-side z-40">
          <label htmlFor="app-shell-drawer" className="drawer-overlay" />
          <Sidebar
            collapsed={sidebarCollapsed}
            onCollapseToggle={() => setSidebarCollapsed((value) => !value)}
          />
        </div>
      </div>
    </div>
  );
}
