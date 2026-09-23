import { Navigate, Outlet } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { authStorage } from '../../services/authStorage';
import { getCurrentUser, getStoredAuthUser } from '../../services/authService';
import Spinner from '../ui/Spinner';

export default function ProtectedRoute({ children }) {
  const [isChecking, setIsChecking] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(Boolean(authStorage.getToken()));

  useEffect(() => {
    let active = true;

    function handleUnauthorized() {
      if (active) {
        setIsAuthenticated(false);
        setIsChecking(false);
      }
    }

    window.addEventListener('smart-meter-platform:unauthorized', handleUnauthorized);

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
      window.removeEventListener('smart-meter-platform:unauthorized', handleUnauthorized);
    };
  }, []);

  if (isChecking) {
    return (
      <main className="grid min-h-screen place-items-center bg-base-200" role="status" aria-label="Checking account access">
        <div className="flex items-center gap-3 text-sm text-base-content/60"><Spinner size="sm" /> Checking access…</div>
      </main>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return children || <Outlet />;
}
