import { Navigate, Outlet } from 'react-router-dom';
import { getStoredAuthUser } from '../../services/authService';

export default function AdminRoute({ children }) {
  const user = getStoredAuthUser();

  if (user?.role !== 'ADMIN') {
    return <Navigate to="/unauthorized" replace />;
  }

  return children || <Outlet />;
}
