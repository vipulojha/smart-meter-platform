import { NavLink } from 'react-router-dom';
import { PERMISSIONS, can } from '../../services/permissions';

const operationalItems = [
  { to: '/dashboard', label: 'Dashboard', icon: 'grid_view' },
  { to: '/upload', label: 'Datasets', icon: 'database' },
  { to: '/upload/combine', label: 'Combine', icon: 'merge', permission: PERMISSIONS.DATASETS_CREATE },
  { to: '/analytics', label: 'Analytics', icon: 'monitoring' },
  { to: '/reports', label: 'Reports', icon: 'summarize' },
];

const systemItems = [
  { to: '/notifications', label: 'Notifications', icon: 'notifications' },
  { to: '/settings', label: 'Settings', icon: 'settings' },
  { to: '/audit-logs', label: 'Audit Logs', icon: 'history', permission: PERMISSIONS.AUDIT_READ },
  { to: '/users', label: 'Users', icon: 'group', permission: PERMISSIONS.USERS_MANAGE },
];

export default function Sidebar({ collapsed, onCollapseToggle }) {
  const isVisible = (item) => !item.permission || can(item.permission);
  const visibleOperationalItems = operationalItems.filter(isVisible);
  const visibleSystemItems = systemItems.filter(isVisible);

  return (
    <aside
      className={[
        'flex min-h-full flex-col border-r border-outline-variant/30 bg-surface-container-lowest py-3 text-on-surface transition-all duration-200 select-none shadow-xs',
        collapsed ? 'w-20 px-2' : 'w-64 px-3',
      ].join(' ')}
    >
      {/* Brand Header */}
      <div className="mb-4 flex h-12 items-center justify-between border-b border-outline-variant/20 px-2 pb-3">
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-content shadow-xs">
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">electric_meter</span>
          </div>
          {!collapsed ? (
            <div className="flex flex-col leading-none">
              <span className="text-xs font-bold tracking-tight text-on-surface uppercase">GridPulse</span>
              <span className="font-mono text-[10px] text-on-surface-variant mt-0.5">SMA-OS v2.4</span>
            </div>
          ) : null}
        </div>
        <button
          type="button"
          className="hidden rounded p-1 text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface lg:inline-flex cursor-pointer"
          onClick={onCollapseToggle}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            {collapsed ? 'dock_to_right' : 'dock_to_left'}
          </span>
        </button>
      </div>

      {/* Operational BI Section */}
      <div className="mb-4 flex-1 overflow-y-auto">
        {!collapsed ? (
          <div className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-outline">
            Operational BI
          </div>
        ) : null}
        <nav className="flex flex-col gap-1" aria-label="Operational navigation">
          {visibleOperationalItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              title={collapsed ? item.label : undefined}
              className={({ isActive }) =>
                [
                  'flex h-9 items-center rounded-lg px-2.5 text-xs transition-colors',
                  collapsed ? 'justify-center' : 'gap-2.5',
                  isActive
                    ? 'bg-primary-container text-on-primary-container font-semibold shadow-sm'
                    : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface font-medium',
                ].join(' ')
              }
            >
              <span className="material-symbols-outlined text-[18px] shrink-0" aria-hidden="true">{item.icon}</span>
              {!collapsed ? <span>{item.label}</span> : null}
            </NavLink>
          ))}
        </nav>

        {/* System & Admin Section */}
        <div className="mt-5">
          {!collapsed ? (
            <div className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-outline">
              System & Admin
            </div>
          ) : null}
          <nav className="flex flex-col gap-1" aria-label="System navigation">
            {visibleSystemItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  [
                    'flex h-9 items-center rounded-lg px-2.5 text-xs transition-colors',
                    collapsed ? 'justify-center' : 'gap-2.5',
                    isActive
                      ? 'bg-primary-container text-on-primary-container font-semibold shadow-sm'
                      : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface font-medium',
                  ].join(' ')
                }
              >
                <span className="material-symbols-outlined text-[18px] shrink-0" aria-hidden="true">{item.icon}</span>
                {!collapsed ? <span>{item.label}</span> : null}
              </NavLink>
            ))}
          </nav>
        </div>
      </div>

      {/* Footer Status */}
      <div className="border-t border-outline-variant/20 pt-3 px-1">
        {!collapsed ? (
          <div className="flex items-center justify-between rounded-lg bg-surface-container-low p-2 text-xs border border-outline-variant/20">
            <div className="flex items-center gap-1.5 font-medium text-on-surface">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              <span className="font-mono text-[11px]">Service Online</span>
            </div>
          </div>
        ) : (
          <div className="flex justify-center py-1">
            <span className="h-2 w-2 rounded-full bg-emerald-500" title="Service Online" />
          </div>
        )}
      </div>
    </aside>
  );
}
