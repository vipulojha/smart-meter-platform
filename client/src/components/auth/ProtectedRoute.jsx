import { Navigate, Outlet } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { authStorage } from '../../services/authStorage';
import { getCurrentUser, getStoredAuthUser } from '../../services/authService';

export default function ProtectedRoute({ children }) {
  const [isChecking, setIsChecking] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(Boolean(authStorage.getToken()));

  useEffect(() => {
    let active = true;

    async function checkAuth() {
      if (!authStorage.getToken()) {
        if (active) {
          setIsAuthenticated(false);
          setIsChecking(false);
        }
        return;
      }

      try {
        const user = await getCurrentUser();
        if (active) {
          setIsAuthenticated(Boolean(user || getStoredAuthUser()));
        }
      } catch {
        authStorage.clearAll();
        if (active) {
          setIsAuthenticated(false);
        }
      } finally {
        if (active) {
          setIsChecking(false);
        }
      }
    }

    checkAuth();

    return () => {
      active = false;
    };
  }, []);

  if (isChecking) {
    return null;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return children || <Outlet />;
}
