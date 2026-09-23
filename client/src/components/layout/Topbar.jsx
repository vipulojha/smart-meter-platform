import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { fetchUnreadNotificationCount } from '../../services/notificationService';
import { getStoredAuthUser, logout } from '../../services/authService';
import Badge from '../ui/Badge';

function roleVariant(role) {
  if (role === 'ADMIN') return 'error';
  if (role === 'MANAGER') return 'warning';
  if (role === 'ANALYST') return 'info';
  return 'neutral';
}

export default function Topbar({ onMenuClick, onCollapseToggle, theme, onThemeToggle }) {
  const [unreadCount, setUnreadCount] = useState(0);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const menuRef = useRef(null);
  const navigate = useNavigate();
  const user = getStoredAuthUser();

  useEffect(() => {
    let active = true;

    async function loadUnreadCount() {
      try {
        const count = await fetchUnreadNotificationCount();
        if (active) {
          setUnreadCount(count);
        }
      } catch {
        if (active) {
          setUnreadCount(0);
        }
      }
    }

    loadUnreadCount();

    return () => {
      active = false;
    };
  }, []);

  // Close account menu on click outside or Escape
  useEffect(() => {
    if (!accountMenuOpen) return undefined;

    function handleClickOutside(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setAccountMenuOpen(false);
      }
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setAccountMenuOpen(false);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [accountMenuOpen]);

  async function handleLogout() {
    setAccountMenuOpen(false);
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <header className="sticky top-0 z-30 h-14 border-b border-outline-variant/30 bg-surface-container-lowest/90 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-shell items-center justify-between gap-3 px-4 sm:px-6">
        {/* Left Side: Navigation triggers & Workspace badge */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="rounded p-1 text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface lg:hidden cursor-pointer"
            onClick={onMenuClick}
            aria-label="Open navigation"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">menu</span>
          </button>
          <button
            type="button"
            className="hidden rounded p-1 text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface lg:inline-flex cursor-pointer"
            onClick={onCollapseToggle}
            aria-label="Toggle sidebar rail"
            title="Toggle sidebar"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">menu_open</span>
          </button>
          <div className="flex items-center gap-1.5 text-xs text-on-surface-variant">
            <span className="material-symbols-outlined text-[16px] text-primary" aria-hidden="true">bolt</span>
            <span className="font-semibold text-on-surface hidden sm:inline">Operations workspace</span>
            <span className="text-outline hidden sm:inline">•</span>
            <span className="font-mono text-[11px] text-on-surface-variant hidden md:inline">Grid Analytics</span>
          </div>
        </div>

        {/* Right Side: Quick Actions, Theme, Account & Logout */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Notifications */}
          <Link
            to="/notifications"
            className="relative flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-colors"
            aria-label={unreadCount ? `${unreadCount} unread notifications` : 'Notifications'}
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">notifications</span>
            <span className="hidden sm:inline">Alerts</span>
            {unreadCount > 0 ? (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-error px-1 font-mono text-[10px] font-bold text-white">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            ) : null}
          </Link>

          {/* Theme Toggle */}
          <button
            type="button"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-colors cursor-pointer"
            onClick={onThemeToggle}
            aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
            title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              {theme === 'light' ? 'dark_mode' : 'light_mode'}
            </span>
          </button>

          <div className="h-4 w-px bg-outline-variant/40 hidden sm:block" />

          {/* Account Dropdown Menu */}
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              className="flex items-center gap-2 rounded-lg p-1 hover:bg-surface-container-low transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              onClick={() => setAccountMenuOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={accountMenuOpen}
              aria-label="User account menu"
            >
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/15 text-primary text-xs font-semibold ring-1 ring-primary/25">
                <span className="text-[11px] font-bold uppercase" aria-hidden="true">
                  {(user?.name || user?.email || 'U').charAt(0)}
                </span>
              </div>
              <div className="hidden flex-col text-left leading-tight sm:flex">
                <span className="max-w-28 truncate text-xs font-semibold text-on-surface">
                  {user?.name || 'Account'}
                </span>
                <span className="text-[9px] font-mono font-semibold text-outline uppercase tracking-wider">
                  {user?.role || 'User'}
                </span>
              </div>
              <span className="material-symbols-outlined text-[16px] text-on-surface-variant hidden sm:inline" aria-hidden="true">
                {accountMenuOpen ? 'expand_less' : 'expand_more'}
              </span>
            </button>

            {accountMenuOpen ? (
              <div
                role="menu"
                className="absolute right-0 top-full mt-2 w-64 rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-2 shadow-lg z-50 animate-in fade-in zoom-in-95 duration-100"
              >
                {/* Account Header */}
                <div className="flex items-start gap-3 p-2.5 border-b border-outline-variant/20 mb-1">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/15 text-primary text-sm font-bold ring-1 ring-primary/25 flex-shrink-0">
                    {(user?.name || user?.email || 'U').charAt(0).toUpperCase()}
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="truncate text-xs font-bold text-on-surface">
                      {user?.name || 'Account'}
                    </span>
                    <span className="truncate font-mono text-[11px] text-on-surface-variant/80">
                      {user?.email || ''}
                    </span>
                    <div className="mt-1">
                      <Badge variant={roleVariant(user?.role)} size="xs">
                        {user?.role || 'USER'}
                      </Badge>
                    </div>
                  </div>
                </div>

                {/* Quick Navigation Links */}
                <div className="space-y-0.5 py-1">
                  <Link
                    to="/dashboard"
                    role="menuitem"
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container-low transition-colors"
                    onClick={() => setAccountMenuOpen(false)}
                  >
                    <span className="material-symbols-outlined text-[16px] text-on-surface-variant">dashboard</span>
                    <span>Dashboard</span>
                  </Link>
                  {user?.role === 'ADMIN' ? (
                    <>
                      <Link
                        to="/users"
                        role="menuitem"
                        className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container-low transition-colors"
                        onClick={() => setAccountMenuOpen(false)}
                      >
                        <span className="material-symbols-outlined text-[16px] text-on-surface-variant">group</span>
                        <span>User management</span>
                      </Link>
                      <Link
                        to="/audit-logs"
                        role="menuitem"
                        className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container-low transition-colors"
                        onClick={() => setAccountMenuOpen(false)}
                      >
                        <span className="material-symbols-outlined text-[16px] text-on-surface-variant">receipt_long</span>
                        <span>Audit logs</span>
                      </Link>
                    </>
                  ) : null}
                  <Link
                    to="/settings"
                    role="menuitem"
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container-low transition-colors"
                    onClick={() => setAccountMenuOpen(false)}
                  >
                    <span className="material-symbols-outlined text-[16px] text-on-surface-variant">settings</span>
                    <span>Settings</span>
                  </Link>
                </div>

                <div className="border-t border-outline-variant/20 my-1" />

                {/* Sign Out Action in Menu */}
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                  onClick={handleLogout}
                >
                  <span className="material-symbols-outlined text-[16px]">logout</span>
                  <span>Sign out</span>
                </button>
              </div>
            ) : null}
          </div>

          {/* Quick Sign Out Button */}
          <button
            type="button"
            className="flex h-8 items-center gap-1.5 rounded-lg border border-outline-variant/40 bg-surface-container-lowest px-2.5 text-xs font-medium text-on-surface hover:bg-surface-container-low hover:border-outline-variant/70 transition-colors cursor-pointer"
            onClick={handleLogout}
            aria-label="Sign out of your account"
            title="Sign out"
          >
            <span className="material-symbols-outlined text-[16px] text-on-surface-variant" aria-hidden="true">logout</span>
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </div>
    </header>
  );
}
