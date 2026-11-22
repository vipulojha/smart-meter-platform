import { Link } from 'react-router-dom';
import Badge from '../ui/Badge';

const views = [
  ['preview', 'Overview', 'visibility'],
  ['schema', 'Columns', 'view_column'],
  ['profile', 'Data quality', 'bar_chart'],
  ['dashboard', 'Dashboard', 'dashboard'],
  ['analytics', 'Analytics', 'monitoring'],
  ['reports', 'Reports', 'description'],
];

export default function DatasetWorkflow({ uploadId, datasetName, sheetName, sheetCount = 1, currentStep }) {
  const route = (step) => {
    if (step === 'dashboard') return `/analytics/dashboard?dataset=${uploadId}${sheetName ? `&sheet=${encodeURIComponent(sheetName)}` : ''}`;
    if (step === 'analytics') return `/analytics?dataset=${uploadId}${sheetName ? `&sheet=${encodeURIComponent(sheetName)}` : ''}`;
    if (step === 'reports') return `/reports?dataset=${uploadId}`;
    return `/upload/${uploadId}/${step}`;
  };

  const isDashboard = currentStep === 'dashboard';

  return (
    <section className="rounded-lg border border-outline-variant/30 bg-surface-container-lowest p-4 shadow-xs" aria-label="Dataset workflow">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary shrink-0" aria-hidden="true">
            <span className="material-symbols-outlined text-[18px]">database</span>
          </div>
          <div className="min-w-0">
            <p className="truncate font-semibold text-sm text-on-surface" title={datasetName}>
              {datasetName}
            </p>
            <p className="text-on-surface-variant font-mono text-[11px]">
              Sheet: {sheetName || 'Default'}
              {sheetCount > 1 && ['preview', 'schema', 'profile'].includes(currentStep) ? ` (first sheet of ${sheetCount})` : ''}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!isDashboard && (
            <Link
              to={`/analytics/dashboard?dataset=${uploadId}${sheetName ? `&sheet=${encodeURIComponent(sheetName)}` : ''}`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 font-semibold text-on-primary-container shadow-xs hover:bg-primary-container transition-colors text-xs"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">dashboard</span>
              <span>Generate Dashboard</span>
            </Link>
          )}
          <Badge variant="info">
            {views.find(([key]) => key === currentStep)?.[1] || 'Dataset'} Active
          </Badge>
        </div>
      </div>

      {/* Dataset Views Ribbon */}
      <nav className="mt-3.5 overflow-x-auto border-t border-outline-variant/20 pt-2.5" aria-label="Dataset views">
        <div className="flex min-w-max items-center gap-1.5 text-xs">
          {views.map(([key, label, icon]) => {
            const isActive = key === currentStep || (key === 'dashboard' && currentStep === 'analytics_dashboard');
            return (
              <Link
                key={key}
                to={route(key)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors ${
                  isActive
                    ? 'bg-surface-container-high font-semibold text-primary shadow-2xs'
                    : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                }`}
                aria-current={isActive ? 'page' : undefined}
              >
                <span className={`material-symbols-outlined text-[15px] ${isActive ? 'text-primary' : 'text-outline'}`} aria-hidden="true">
                  {icon}
                </span>
                <span>{label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </section>
  );
}
