import { useState } from 'react';
import { Link } from 'react-router-dom';
import AuthCard from '../../components/auth/AuthCard';
import AuthHeader from '../../components/auth/AuthHeader';
import PasswordField from '../../components/auth/PasswordField';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';

export default function ResetPasswordPage() {
  const [loading, setLoading] = useState(false);

  const handleSubmit = (event) => {
    event.preventDefault();
    setLoading(true);
    window.setTimeout(() => setLoading(false), 800);
  };

  return (
    <AuthCard>
      <div className="space-y-6">
        <AuthHeader
          title="Reset password"
          description="Choose a new password to complete the reset flow placeholder."
        />
        <Badge variant="warning" className="badge-outline">
          Password strength is a placeholder
        </Badge>

        <form className="space-y-4" onSubmit={handleSubmit}>
          <PasswordField
            label="New password"
            name="newPassword"
            placeholder="Enter a new password"
            helperText="Password strength validation will be added later."
            autoComplete="new-password"
            required
          />
          <PasswordField
            label="Confirm password"
            name="confirmPassword"
            placeholder="Confirm the new password"
            helperText="Matching validation will be connected later."
            autoComplete="new-password"
            required
          />
          <Button type="submit" className="w-full" loading={loading} disabled={loading}>
            Submit
          </Button>
        </form>

        <div className="flex items-center justify-between gap-4 text-sm">
          <Link to="/login" className="link link-hover">
            Cancel
          </Link>
          <Link to="/forgot-password" className="link link-primary">
            Back to recovery
          </Link>
        </div>
      </div>
    </AuthCard>
  );
}
