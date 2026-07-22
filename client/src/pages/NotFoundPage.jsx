import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <main className="grid min-h-screen place-items-center bg-base-200 px-4">
      <div className="max-w-md rounded-3xl border border-base-300 bg-base-100 p-8 text-center shadow-sm">
        <p className="text-sm font-semibold uppercase tracking-[0.24em] text-primary">404</p>
        <h1 className="mt-3 text-3xl font-semibold">Page not found</h1>
        <p className="mt-3 text-base-content/70">
          The page you requested does not exist in this shell.
        </p>
        <Link to="/dashboard" className="btn btn-primary mt-6">
          Return to Dashboard
        </Link>
      </div>
    </main>
  );
}
