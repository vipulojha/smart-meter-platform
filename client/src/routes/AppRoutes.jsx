import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import AppShell from '../layouts/AppShell';
import AuthLayout from '../layouts/AuthLayout';
import GuestRoute from '../components/auth/GuestRoute';
import ProtectedRoute from '../components/auth/ProtectedRoute';
import PermissionRoute from '../components/auth/PermissionRoute';
import { PERMISSIONS } from '../services/permissions';
import LoginPage from '../pages/auth/LoginPage';
import RegisterPage from '../pages/auth/RegisterPage';
import ForgotPasswordPage from '../pages/auth/ForgotPasswordPage';
import ResetPasswordPage from '../pages/auth/ResetPasswordPage';
import UnauthorizedPage from '../pages/auth/UnauthorizedPage';
import Spinner from '../components/ui/Spinner';

const DashboardPage = lazy(() => import('../pages/DashboardPage'));
const UploadPage = lazy(() => import('../pages/UploadPage'));
const RecommendationsPage = lazy(() => import('../pages/RecommendationsPage'));
const ReportsPage = lazy(() => import('../pages/ReportsPage'));
const NotificationsPage = lazy(() => import('../pages/NotificationsPage'));
const AuditLogsPage = lazy(() => import('../pages/AuditLogsPage'));
const UsersPage = lazy(() => import('../pages/UsersPage'));
const SettingsPage = lazy(() => import('../pages/SettingsPage'));
const NotFoundPage = lazy(() => import('../pages/NotFoundPage'));
const DatasetPreviewPage = lazy(() => import('../pages/DatasetPreviewPage'));
const DatasetSchemaPage = lazy(() => import('../pages/DatasetSchemaPage'));
const DatasetProfilePage = lazy(() => import('../pages/DatasetProfilePage'));
const DatasetComparePage = lazy(() => import('../pages/DatasetComparePage'));
const CombinePage = lazy(() => import('../pages/CombinePage'));
const AnalyticsPage = lazy(() => import('../pages/AnalyticsPage'));
const GeneratedDashboardPage = lazy(() => import('../pages/GeneratedDashboardPage'));

function LazyPage({ children }) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-48 items-center justify-center gap-3 text-sm text-base-content/60" role="status">
          <Spinner size="sm" /> Loading...
        </div>
      }>
      {children}
    </Suspense>
  );
}

export default function AppRoutes() {
  return (
    <Routes>
      {/* Standalone Auth Layout for unauthorized state (available to both authenticated & guest users) */}
      <Route element={<AuthLayout />}>
        <Route path="/unauthorized" element={<UnauthorizedPage />} />
      </Route>

      {/* Guest only routes (redirect to /dashboard if logged in) */}
      <Route element={<GuestRoute />}>
        <Route element={<AuthLayout />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
        </Route>
      </Route>

      {/* Protected routes */}
      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/upload" element={<UploadPage />} />
          <Route path="/upload/:uploadId/preview" element={<DatasetPreviewPage />} />
          <Route path="/upload/:uploadId/schema" element={<DatasetSchemaPage />} />
          <Route path="/upload/:uploadId/profile" element={<DatasetProfilePage />} />
          <Route path="/upload/compare" element={<DatasetComparePage />} />
          <Route element={<PermissionRoute permission={PERMISSIONS.DATASETS_CREATE} />}>
            <Route path="/upload/combine" element={<CombinePage />} />
          </Route>
          <Route
            path="/analytics"
            element={
              <LazyPage>
                <AnalyticsPage />
              </LazyPage>
            }
          />
          <Route
            path="/analytics/dashboard"
            element={
              <LazyPage>
                <GeneratedDashboardPage />
              </LazyPage>
            }
          />
          <Route path="/recommendations" element={<RecommendationsPage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route element={<PermissionRoute permission={PERMISSIONS.AUDIT_READ} />}>
            <Route path="/audit-logs" element={<AuditLogsPage />} />
          </Route>
          <Route element={<PermissionRoute permission={PERMISSIONS.USERS_MANAGE} />}>
            <Route path="/users" element={<UsersPage />} />
          </Route>
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
