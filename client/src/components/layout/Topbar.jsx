export default function Topbar({ onMenuClick, onCollapseToggle, theme, onThemeToggle }) {
  return (
    <header className="sticky top-0 z-30 border-b border-base-300 bg-base-100/90 backdrop-blur">
      <div className="flex items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <button type="button" className="btn btn-ghost btn-sm lg:hidden" onClick={onMenuClick}>
            Menu
          </button>
          <button type="button" className="btn btn-ghost btn-sm hidden lg:inline-flex" onClick={onCollapseToggle}>
            Sidebar
          </button>
          <div>
            <h1 className="text-lg font-semibold">Smart Meter Platform</h1>
            <p className="text-sm text-base-content/60">Application shell</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-outline btn-sm" onClick={onThemeToggle}>
            {theme === 'light' ? 'Dark mode' : 'Light mode'}
          </button>
        </div>
      </div>
    </header>
  );
}
