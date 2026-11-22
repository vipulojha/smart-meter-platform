import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import AuthCard from '../../components/auth/AuthCard';
import AuthHeader from '../../components/auth/AuthHeader';
import Button from '../../components/ui/Button';
import PasswordField from '../../components/auth/PasswordField';
import { resetPasswordWithToken } from '../../services/authService';
import { getApiErrorMessage } from '../../services/apiClient';

export default function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token')?.trim() || '';

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMessage('');

    if (!token) {
      setErrorMessage('Missing password reset token. Please request a new recovery link.');
      return;
    }

    if (password.length < 8) {
      setErrorMessage('Password must be at least 8 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match. Please verify both fields.');
      return;
    }

    setLoading(true);

    try {
      await resetPasswordWithToken({ token, newPassword: password });
      setSuccess(true);
    } catch (error) {
      setErrorMessage(
        getApiErrorMessage(error, 'This password reset link is invalid or has expired. Please request a new link.'),
      );
    } finally {
      setLoading(false);
    }
  };

  if (!token && !success) {
    return (
      <AuthCard>
        <div className="space-y-6">
          <AuthHeader title="Invalid reset link" description="The password recovery link is missing or malformed." />

          <div role="alert" className="flex items-start gap-3 rounded-xl border border-warning/30 bg-warning/10 p-4 text-sm text-warning">
            <span className="material-symbols-outlined text-warning text-lg mt-0.5">warning</span>
            <div className="space-y-1">
              <p className="font-semibold">Invalid or missing reset link.</p>
              <p className="text-warning">Reset tokens are single-use and expire after 1 hour. Please request a new link to proceed.</p>
            </div>
          </div>

          <div className="space-y-3 pt-2">
            <Button as={Link} to="/forgot-password" variant="primary" className="w-full">
              Request new link
            </Button>
            <Button as={Link} to="/login" variant="ghost" className="w-full">
              Back to sign in
            </Button>
          </div>
        </div>
      </AuthCard>
    );
  }

  const hasMinLength = password.length >= 8;
  const passwordsMatch = Boolean(password && confirmPassword && password === confirmPassword);
  const isExpiredOrInvalid = errorMessage.toLowerCase().includes('expired') || errorMessage.toLowerCase().includes('invalid');

  return (
    <AuthCard>
      <div className="space-y-6">
        <AuthHeader title="Create new password" description="Choose a strong, unique password to secure your account." />

        {errorMessage ? (
          <div role="alert" className="flex items-start gap-3 rounded-xl border border-error/30 bg-error/10 p-4 text-sm text-error">
            <span className="material-symbols-outlined text-error text-lg mt-0.5">error</span>
            <div className="space-y-1">
              <span className="font-medium">{errorMessage}</span>
              {isExpiredOrInvalid ? (
                <Link to="/forgot-password" className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:text-accent-hover transition-colors underline underline-offset-2 mt-1">
                  <span className="material-symbols-outlined text-[14px]">refresh</span>
                  Request a new recovery link
                </Link>
              ) : null}
            </div>
          </div>
        ) : null}

        {success ? (
          <div className="space-y-6">
            <div role="status" className="flex items-start gap-3 rounded-xl border border-success/30 bg-success/10 p-4 text-sm text-success">
              <span className="material-symbols-outlined text-success text-lg mt-0.5">check_circle</span>
              <div className="space-y-1">
                <p className="font-semibold">Password reset successfully.</p>
                <p className="text-success leading-relaxed">Your password has been updated. You can now sign in to your workspace using your new credentials.</p>
              </div>
            </div>

            <Button as={Link} to="/login" variant="primary" className="w-full">
              Sign in with new password
            </Button>
          </div>
        ) : (
          <form className="space-y-4" onSubmit={handleSubmit} noValidate>
            <PasswordField
              label="New password"
              name="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
              autoComplete="new-password"
              required
              minLength={8}
              disabled={loading}
              helperText="Minimum 8 characters with letters and numbers recommended."
              error={password && !hasMinLength ? 'At least 8 characters required.' : undefined}
            />

            <PasswordField
              label="Confirm new password"
              name="confirmPassword"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter your password"
              autoComplete="new-password"
              required
              minLength={8}
              disabled={loading}
              error={confirmPassword && confirmPassword !== password ? 'Passwords do not match.' : undefined}
            />

            <div className="rounded-lg border border-outline-variant/30 bg-surface-container-low/50 p-3 text-xs space-y-1 text-on-surface-variant">
              <div className="flex items-center gap-1.5 font-medium text-on-surface">
                <span className="material-symbols-outlined text-[15px] text-primary">verified_user</span>
                <span>Password requirements</span>
              </div>
              <ul className="space-y-0.5 pl-5 list-disc text-on-surface-variant/80">
                <li className={hasMinLength ? 'text-success font-medium' : ''}>
                  At least 8 characters ({password.length}/8)
                </li>
                <li className={passwordsMatch ? 'text-success font-medium' : ''}>
                  Both password entries must match exactly
                </li>
              </ul>
            </div>

            <Button type="submit" variant="primary" className="w-full" loading={loading} disabled={loading || !password || !confirmPassword || !hasMinLength || !passwordsMatch}>
              {loading ? 'Resetting password…' : 'Update password'}
            </Button>

            <div className="text-center pt-2">
              <Link to="/login" className="text-xs font-semibold text-on-surface-variant hover:text-primary transition-colors inline-flex items-center gap-1">
                <span className="material-symbols-outlined text-[14px]">arrow_back</span>
                <span>Cancel and back to sign in</span>
              </Link>
            </div>
          </form>
        )}
      </div>
    </AuthCard>
  );
}
