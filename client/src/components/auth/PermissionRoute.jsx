import { Navigate, Outlet } from 'react-router-dom';
import { can } from '../../services/permissions';

/** Hides a route from users whose role lacks `permission`. The API enforces the same rule. */
export default function PermissionRoute({ permission, children }) {
  if (!can(permission)) {
    return <Navigate to="/unauthorized" replace />;
  }

  return children || <Outlet />;
}
