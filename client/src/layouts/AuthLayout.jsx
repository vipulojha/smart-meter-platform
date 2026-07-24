import { Link, Outlet } from 'react-router-dom';
import BrandLogo from '../components/auth/BrandLogo';

export default function AuthLayout() {
  return (
    <main className="min-h-screen bg-base-200 px-4 py-10 text-base-content sm:px-6 lg:px-8">
      <div className="mx-auto flex min-h-[calc(100vh-5rem)] w-full max-w-6xl items-center justify-center">
        <div className="grid w-full gap-6 lg:grid-cols-[1.1fr_0.9fr] lg:gap-10">
          <section className="flex flex-col justify-center gap-6 rounded-3xl border border-base-300 bg-base-100 p-8 shadow-sm sm:p-10">
            <Link to="/dashboard" className="inline-flex w-fit items-center gap-3">
              <BrandLogo />
              <div>
                <div className="text-xs font-semibold uppercase tracking-[0.24em] text-primary">
                  Smart Meter Platform
                </div>
                <div className="text-sm text-base-content/60">Operations Console</div>
              </div>
            </Link>
            <div className="space-y-3">
              <h1 className="max-w-md text-3xl font-semibold tracking-tight sm:text-4xl">
                Enterprise access for the Smart Meter Platform
              </h1>
              <p className="max-w-xl text-sm leading-6 text-base-content/70 sm:text-base">
                A clean authentication foundation for future login, recovery, and access control flows.
              </p>
            </div>
          </section>

          <section className="flex items-center justify-center">
            <Outlet />
          </section>
        </div>
      </div>
    </main>
  );
}
