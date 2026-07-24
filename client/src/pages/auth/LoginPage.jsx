import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthCard from '../../components/auth/AuthCard';
import AuthHeader from '../../components/auth/AuthHeader';
import AuthFooter from '../../components/auth/AuthFooter';
import PasswordField from '../../components/auth/PasswordField';
import RememberMe from '../../components/auth/RememberMe';
import AuthDivider from '../../components/auth/AuthDivider';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import Badge from '../../components/ui/Badge';
import { login } from '../../services/authService';

export default function LoginPage() {
  const [loading, setLoading] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const navigate = useNavigate();

  const handleSubmit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setErrorMessage('');

    const formData = new FormData(event.currentTarget);
    const email = String(formData.get('email') || '');
    const password = String(formData.get('password') || '');

    try {
      await login({ email, password });
      navigate('/dashboard', { replace: true });
    } catch (error) {
      setErrorMessage(
        error?.response?.status === 401
          ? 'Invalid email or password.'
          : 'Unable to sign in right now. Please try again.',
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
          description="Use your enterprise credentials to access the Smart Meter Platform."
        />

        <Badge variant="neutral" className="badge-outline">
          Validation placeholders only
        </Badge>

        {errorMessage ? (
          <div className="rounded-2xl border border-error/20 bg-error/10 px-4 py-3 text-sm text-error">
            {errorMessage}
          </div>
        ) : null}

        <form className="space-y-4" onSubmit={handleSubmit}>
          <Input
            label="Email"
            type="email"
            name="email"
            placeholder="name@company.com"
            autoComplete="email"
            required
          />

          <PasswordField
            label="Password"
            name="password"
            placeholder="Enter your password"
            helperText="Password validation will be connected later."
            autoComplete="current-password"
            required
          />

          <div className="flex items-center justify-between gap-4">
            <RememberMe checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)} />
            <Link to="/forgot-password" className="link link-primary text-sm">
              Forgot Password?
            </Link>
          </div>

          <Button type="submit" className="w-full" loading={loading} disabled={loading}>
            Sign In
          </Button>
        </form>

        <AuthDivider />

        <AuthFooter>
          Need help? <Link to="/unauthorized" className="link link-primary">View access options</Link>
        </AuthFooter>
      </div>
    </AuthCard>
  );
}
