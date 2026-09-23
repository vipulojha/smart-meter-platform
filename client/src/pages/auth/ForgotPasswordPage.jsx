import { useState } from 'react';
import { Link } from 'react-router-dom';
import AuthCard from '../../components/auth/AuthCard';
import AuthHeader from '../../components/auth/AuthHeader';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import { requestForgotPassword } from '../../services/authService';
import { getApiErrorMessage } from '../../services/apiClient';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMessage('');

    const trimmed = email.trim();
    if (!trimmed) {
      setErrorMessage('Please enter your work email or username.');
      return;
    }

    setLoading(true);

    try {
      await requestForgotPassword(trimmed);
      setSubmitted(true);
    } catch (error) {
      setErrorMessage(
        getApiErrorMessage(
          error,
          'Unable to process password recovery right now. Please try again later or contact an administrator.',
        ),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard>
      <div className="space-y-6">
        <AuthHeader
          title="Reset your password"
          description="Enter your registered work email or username to receive password recovery instructions."
        />

        {errorMessage ? (
          <div
            role="alert"
            className="flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50/80 p-4 text-xs text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300"
          >
            <span className="material-symbols-outlined text-rose-600 text-lg">error</span>
            <span>{errorMessage}</span>
          </div>
        ) : null}

        {submitted ? (
          <div className="space-y-6">
            <div
              role="status"
              className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200"
            >
              <span className="material-symbols-outlined text-emerald-600 text-lg mt-0.5">
                mark_email_read
              </span>
              <div className="space-y-1">
                <p className="font-semibold">Instructions Dispatched</p>
                <p className="text-emerald-800 dark:text-emerald-300 leading-relaxed">
                  If an account exists for this address, password reset instructions have been generated.
                </p>
              </div>
            </div>

            <Button as={Link} to="/login" variant="primary" className="w-full">
              Back to sign in
            </Button>
          </div>
        ) : (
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
              helperText="We will generate a single-use verification link if the account is active."
            />

            <Button
              type="submit"
              variant="primary"
              className="w-full"
              loading={loading}
              disabled={loading || !email.trim()}
            >
              {loading ? 'Sending instructions…' : 'Send reset instructions'}
            </Button>

            <div className="text-center pt-2">
              <Link
                to="/login"
                className="text-xs font-semibold text-on-surface-variant hover:text-primary transition-colors inline-flex items-center gap-1"
              >
                <span className="material-symbols-outlined text-[14px]">arrow_back</span>
                <span>Back to sign in</span>
              </Link>
            </div>
          </form>
        )}
      </div>
    </AuthCard>
  );
}
