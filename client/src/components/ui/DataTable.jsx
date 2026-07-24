import Spinner from './Spinner';
import EmptyState from './EmptyState';

export default function DataTable({ columns = [], rows = [], loading = false, emptyTitle = 'No data found', emptyDescription = 'There is nothing to display yet.' }) {
  if (loading) {
    return (
      <div className="flex min-h-40 items-center justify-center rounded-3xl border border-base-300 bg-base-100">
        <Spinner />
      </div>
    );
  }

  if (!rows.length) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  return (
    <div className="overflow-x-auto rounded-3xl border border-base-300 bg-base-100">
      <table className="table">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key}>{column.header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={row.id ?? rowIndex}>
              {columns.map((column) => (
                <td key={column.key}>{typeof column.accessor === 'function' ? column.accessor(row) : row[column.accessor]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
