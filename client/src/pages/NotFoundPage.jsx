import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <main className="grid min-h-screen place-items-center bg-surface-container-lowest px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-outline-variant/30 bg-surface-container-lowest p-8 text-center shadow-lg sm:p-10">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary mb-4">
          <span className="material-symbols-outlined text-2xl" aria-hidden="true">error_outline</span>
        </div>
        <p className="text-xs font-mono font-bold uppercase tracking-widest text-primary">404 · Not Found</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-on-surface">Page not found</h1>
        <p className="mt-3 text-xs leading-relaxed text-on-surface-variant">
          The address you entered is no longer available or may have been moved. Return to the dashboard to continue.
        </p>
        <Link
          to="/dashboard"
          className="mt-6 inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-xs font-medium text-on-primary shadow-sm hover:bg-primary-hover focus:outline-none focus:ring-2 focus:ring-primary/20 transition-colors"
        >
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">arrow_back</span>
          <span>Return to dashboard</span>
        </Link>
      </div>
    </main>
  );
}
