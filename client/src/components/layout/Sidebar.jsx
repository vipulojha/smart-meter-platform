import { NavLink } from 'react-router-dom';

const items = [
  { to: '/dashboard', label: 'Dashboard' },
  { to: '/upload', label: 'Upload' },
  { to: '/analytics', label: 'Analytics' },
  { to: '/reports', label: 'Reports' },
  { to: '/settings', label: 'Settings' },
];

export default function Sidebar({ collapsed, onCollapseToggle }) {
  return (
    <aside
      className={[
        'min-h-full border-r border-base-300 bg-base-100 py-6 transition-all duration-200',
        collapsed ? 'w-20 px-2' : 'w-72 px-4',
      ].join(' ')}
    >
      <div className="mb-8 px-2">
        {!collapsed ? (
          <>
            <div className="text-xs font-semibold uppercase tracking-[0.24em] text-primary">
              Smart Meter Platform
            </div>
            <div className="mt-2 text-lg font-semibold">Operations Console</div>
          </>
        ) : (
          <div className="text-center text-xs font-semibold uppercase tracking-[0.24em] text-primary">
            SMP
          </div>
        )}
      </div>
      <nav className="menu rounded-box gap-1">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              [
                'rounded-xl py-3 text-sm font-medium transition-colors',
                collapsed ? 'justify-center px-2' : 'px-4',
                isActive ? 'bg-primary text-primary-content' : 'hover:bg-base-200',
              ].join(' ')
            }
          >
            {collapsed ? item.label.slice(0, 1) : item.label}
          </NavLink>
        ))}
      </nav>
      {!collapsed && (
        <div className="mt-8 rounded-2xl bg-base-200 p-4 text-sm text-base-content/70">
          Foundation only. Business features will be added in later milestones.
        </div>
      )}
      <div className="mt-4 px-2">
        <button type="button" className="btn btn-ghost btn-sm w-full hidden lg:inline-flex" onClick={onCollapseToggle}>
          {collapsed ? 'Expand' : 'Collapse'}
        </button>
      </div>
    </aside>
  );
}
