import { Link } from 'react-router-dom';

export default function Breadcrumbs({ items = [] }) {
  if (!items.length) {
    return (
      <nav className="text-xs font-medium text-outline" aria-label="Breadcrumb">
        <ol className="flex flex-wrap items-center gap-2">
          <li>
            <span className="font-semibold text-on-surface" aria-current="page">
              Dashboard
            </span>
          </li>
        </ol>
      </nav>
    );
  }

  return (
    <nav className="text-xs font-medium text-outline" aria-label="Breadcrumb">
      <ol className="flex flex-wrap items-center gap-2">
        <li>
          <Link to="/dashboard" className="hover:text-on-surface transition-colors">
            Dashboard
          </Link>
        </li>
        {items.map((item) => (
          <li key={`${item.to}-${item.label}`} className="flex items-center gap-2">
            <span className="text-outline-variant">/</span>
            {item.current ? (
              <span className="font-semibold text-on-surface" aria-current="page">
                {item.label}
              </span>
            ) : (
              <Link to={item.to} className="hover:text-on-surface transition-colors">
                {item.label}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
