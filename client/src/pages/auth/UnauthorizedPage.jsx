import { Link } from 'react-router-dom';
import AuthCard from '../../components/auth/AuthCard';
import AuthHeader from '../../components/auth/AuthHeader';
import Button from '../../components/ui/Button';

export default function UnauthorizedPage() {
  return (
    <AuthCard>
      <div className="space-y-6">
        <AuthHeader
          title="Access Denied"
          description="You don't have access to this dataset."
        />

        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50/80 p-4 text-xs text-rose-900 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200"
        >
          <span className="material-symbols-outlined text-rose-600 text-lg mt-0.5">
            lock
          </span>
          <div className="space-y-1">
            <p className="font-semibold">Restricted Resource</p>
            <p className="text-rose-800 dark:text-rose-300 leading-relaxed">
              This resource is protected by server-side authorization policies. You can only view
              datasets and analytical workspaces created by your account or shared under administrator
              privileges.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-3 pt-2 sm:flex-row">
          <Button as={Link} to="/dashboard" variant="primary" className="flex-1">
            Return to dashboard
          </Button>
          <Button as={Link} to="/login" variant="ghost" className="flex-1">
            Sign in with another account
          </Button>
        </div>
      </div>
    </AuthCard>
  );
}
