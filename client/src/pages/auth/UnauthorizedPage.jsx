import { Link } from 'react-router-dom';
import AuthCard from '../../components/auth/AuthCard';
import AuthHeader from '../../components/auth/AuthHeader';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';

export default function UnauthorizedPage() {
  return (
    <AuthCard>
      <div className="space-y-6">
        <AuthHeader
          title="403"
          description="You do not have access to this area of the Smart Meter Platform."
        />
        <Badge variant="error" className="badge-outline">
          Access denied
        </Badge>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button as={Link} to="/dashboard" variant="primary" className="flex-1">
            Return to Dashboard
          </Button>
          <Button as={Link} to="/login" variant="outline" className="flex-1">
            Return to Login
          </Button>
        </div>
      </div>
    </AuthCard>
  );
}
