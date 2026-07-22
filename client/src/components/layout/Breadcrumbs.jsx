import { Link } from 'react-router-dom';

export default function Breadcrumbs({ items }) {
  return (
    <nav className="text-sm text-base-content/60" aria-label="Breadcrumb">
      <ol className="flex flex-wrap items-center gap-2">
        <li>
          <Link to="/dashboard" className="hover:text-base-content">
            Home
          </Link>
        </li>
        {items.map((item) => (
          <li key={item.to} className="flex items-center gap-2">
            <span>/</span>
            {item.current ? (
              <span className="font-medium text-base-content">{item.label}</span>
            ) : (
              <Link to={item.to} className="hover:text-base-content">
                {item.label}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
