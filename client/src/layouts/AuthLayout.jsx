import { Link, Outlet } from 'react-router-dom';
import BrandLogo from '../components/auth/BrandLogo';

export default function AuthLayout() {
  return (
    <main className="grid min-h-screen place-items-center bg-background px-4 py-10 text-on-surface sm:px-6">
      <div className="page-enter w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center space-y-2">
          <Link
            to="/login"
            className="flex items-center gap-3 rounded-xl p-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            aria-label="Smart Meter Platform"
          >
            <BrandLogo />
            <div className="text-left">
              <div className="text-base font-bold tracking-tight text-on-surface">Smart Meter Platform</div>
              <div className="text-xs font-medium text-on-surface-variant">Operations & Analytical Intelligence</div>
            </div>
          </Link>
        </div>
        <Outlet />
        <footer className="text-center text-xs text-on-surface-variant/70">
          Precision Slate • Enterprise Meter Analytics & Operations
        </footer>
      </div>
    </main>
  );
}
