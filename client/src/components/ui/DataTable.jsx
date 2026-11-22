import Spinner from './Spinner';
import EmptyState from './EmptyState';

export default function DataTable({
  columns = [],
  rows = [],
  loading = false,
  error = '',
  emptyTitle = 'No data found',
  emptyDescription = 'There is nothing to display yet.',
}) {
  if (loading) {
    return (
      <div className="overflow-hidden rounded-lg border border-outline-variant/30 bg-surface-container-lowest" role="status" aria-label="Loading table">
        <div className="flex items-center gap-3 border-b border-outline-variant/30 bg-surface-container-low px-4 py-3">
          <Spinner size="sm" />
          <span className="text-xs font-medium text-on-surface-variant">Loading data…</span>
        </div>
        <div className="space-y-2 p-4">
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="h-8 animate-pulse rounded bg-surface-container-low" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return <EmptyState title="Something went wrong" description={error} />;
  }

  // A successful response can still carry a null body; treat it as an empty
  // table instead of crashing on `rows.length`.
  const safeRows = Array.isArray(rows) ? rows : [];

  if (!safeRows.length) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  return (
    <div className="w-full min-w-0 max-w-full overflow-x-auto rounded-lg border border-outline-variant/30 bg-surface-container-lowest shadow-xs">
      <table className="table w-full text-left text-xs">
        <thead>
          <tr className="border-b border-outline-variant/30 bg-surface-container-low">
            {columns.map((column) => (
              <th
                key={column.key}
                className={[
                  'whitespace-nowrap px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-outline',
                  column.align === 'right' ? 'text-right' : 'text-left',
                ].join(' ')}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-outline-variant/20 text-on-surface">
          {safeRows.map((row, rowIndex) => (
            <tr
              key={row.id ?? rowIndex}
              className="transition-colors hover:bg-surface-container-low/50"
            >
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={[
                    'px-4 py-2.5 align-middle',
                    column.align === 'right' ? 'text-right tabular-nums' : 'text-left',
                  ].join(' ')}
                >
                  {typeof column.accessor === 'function'
                    ? column.accessor(row)
                    : row[column.accessor]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
