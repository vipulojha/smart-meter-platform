import { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import AuthCard from '../../components/auth/AuthCard';
import AuthHeader from '../../components/auth/AuthHeader';
import PasswordField from '../../components/auth/PasswordField';
import RememberMe from '../../components/auth/RememberMe';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import { login } from '../../services/authService';
import { getApiErrorMessage } from '../../services/apiClient';
import { useRegistrationEnabled } from '../../hooks/useRegistrationEnabled';

export default function LoginPage() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const sessionExpired = searchParams.get('reason') === 'expired' || searchParams.get('expired') === 'true';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const registrationEnabled = useRegistrationEnabled();
  const [errorMessage, setErrorMessage] = useState('');
  const navigate = useNavigate();

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMessage('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMessage('Please enter your work email or username.');
      return;
    }

    if (!password) {
      setErrorMessage('Please enter your password.');
      return;
    }

    setLoading(true);

    try {
      await login({ email: trimmedEmail, password, rememberMe });
      navigate('/dashboard', { replace: true });
    } catch (error) {
      setErrorMessage(
        error?.response?.status === 401
          ? 'The email or password you entered is incorrect. Please try again.'
          : getApiErrorMessage(error, 'We could not sign you in right now. Please try again in a moment.'),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard>
      <div className="space-y-6">
        <AuthHeader
          title="Sign in"
          description="Access your Smart Meter Platform workspace with your work credentials."
        />

        {location.state?.registered && !errorMessage ? (
          <div role="status" className="flex items-start gap-3 rounded-xl border border-success/30 bg-success/10 p-4 text-sm text-success">
            <span className="material-symbols-outlined text-success text-lg mt-0.5">check_circle</span>
            <div className="space-y-1">
              <p className="text-success">Account created successfully. Please sign in.</p>
            </div>
          </div>
        ) : null}

        {sessionExpired && !errorMessage ? (
          <div className="flex items-start gap-3 rounded-xl border border-warning/30 bg-warning/10 p-4 text-sm text-warning">
            <span className="material-symbols-outlined text-warning text-lg mt-0.5">info</span>
            <div className="space-y-1">
              <p className="font-semibold">Session expired.</p>
              <p className="text-warning">Your session has expired. Please sign in again to continue.</p>
            </div>
          </div>
        ) : null}

        {errorMessage ? (
          <div role="alert" className="flex items-start gap-3 rounded-xl border border-error/30 bg-error/10 p-4 text-sm text-error">
            <span className="material-symbols-outlined text-error text-lg mt-0.5">error</span>
            <span>{errorMessage}</span>
          </div>
        ) : null}

        <form className="space-y-4" onSubmit={handleSubmit} noValidate>
          <Input
            label="Work email or username"
            type="text"
            name="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@company.com"
            autoComplete="username"
            required
            disabled={loading}
          />

          <PasswordField
            label="Password"
            name="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
            helperText="Use the password assigned to your account."
            autoComplete="current-password"
            required
            disabled={loading}
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <RememberMe checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} disabled={loading} />
            </div>
            <Link to="/forgot-password" className="text-xs font-semibold text-primary hover:text-accent-hover transition-colors underline underline-offset-2">
              Forgot password?
            </Link>
          </div>

          <Button type="submit" className="w-full" loading={loading} disabled={loading || !email.trim() || !password}>
            {loading ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>
        {registrationEnabled ? (
          <p className="text-center text-xs text-on-surface-variant">
            Don't have an account?{' '}
            <Link to="/register" className="rounded font-semibold text-primary hover:text-accent-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary">
              Create an account
            </Link>
          </p>
        ) : (
          <p className="text-center text-xs text-on-surface-variant">Need an account? Ask your administrator.</p>
        )}
      </div>
    </AuthCard>
  );
}
