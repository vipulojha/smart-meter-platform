import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthCard from '../../components/auth/AuthCard';
import AuthHeader from '../../components/auth/AuthHeader';
import PasswordField from '../../components/auth/PasswordField';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import { register } from '../../services/authService';
import { getApiErrorMessage } from '../../services/apiClient';
import { useRegistrationEnabled } from '../../hooks/useRegistrationEnabled';

export default function RegisterPage() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const registrationEnabled = useRegistrationEnabled();

  const hasMinLength = password.length >= 8;
  const isWithinByteLimit = new window.Blob([password]).size <= 72;
  const passwordsMatch = Boolean(password && confirmPassword && password === confirmPassword);
  const isFormValid = Boolean(name.trim() && email.trim() && password && confirmPassword && hasMinLength && isWithinByteLimit && passwordsMatch);

  async function handleSubmit(event) {
    event.preventDefault();
    if (loading) return;
    setErrorMessage('');
    if (!name.trim() || !email.trim() || !password || !confirmPassword) {
      setErrorMessage('Please complete all fields.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }
    if (password.length < 8 || new window.Blob([password]).size > 72) {
      setErrorMessage('Password must be at least 8 characters and no more than 72 UTF-8 bytes.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match. Please verify both fields.');
      return;
    }
    setLoading(true);
    try {
      await register({ name: name.trim(), email: email.trim(), password });
      navigate('/login', { replace: true, state: { registered: true } });
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'We could not create your account. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  if (!registrationEnabled) {
    return (
      <AuthCard>
        <div className="space-y-6">
          <AuthHeader title="Registration is turned off" description="Accounts on this installation are created by the administrator. Ask your administrator to create one for you." />
          <Button as={Link} to="/login" variant="ghost" className="w-full">Back to sign in</Button>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard>
      <div className="space-y-6">
        <AuthHeader title="Create your account" description="Create an account to upload datasets and analyze your own data." />
        {errorMessage ? (
          <div role="alert" className="flex items-start gap-3 rounded-xl border border-error/30 bg-error/10 p-4 text-sm text-error">
            <span className="material-symbols-outlined text-error text-lg mt-0.5">error</span>
            <span>{errorMessage}</span>
          </div>
        ) : null}
        <form className="space-y-4" onSubmit={handleSubmit} noValidate aria-busy={loading}>
          <Input label="Name" name="name" autoComplete="name" maxLength={120} required disabled={loading} value={name} onChange={(event) => setName(event.target.value)} />
          <Input label="Email" name="email" type="email" autoComplete="email" required disabled={loading} value={email} onChange={(event) => setEmail(event.target.value)} helperText="We will use this address for password recovery and account notifications." />
          <PasswordField
            label="Password"
            name="password"
            autoComplete="new-password"
            required
            disabled={loading}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            helperText="Use at least 8 characters. Maximum 72 bytes; some characters use more than one byte."
            error={password && !hasMinLength ? 'At least 8 characters required.' : password && !isWithinByteLimit ? 'Password is too long (max 72 bytes).' : undefined}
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
              <li className={isWithinByteLimit ? 'text-success font-medium' : ''}>
                Within 72 UTF-8 bytes
              </li>
            </ul>
          </div>
          <PasswordField
            label="Confirm password"
            name="confirmPassword"
            autoComplete="new-password"
            required
            disabled={loading}
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            error={confirmPassword && confirmPassword !== password ? 'Passwords do not match.' : undefined}
          />
          <Button type="submit" className="w-full" loading={loading} disabled={loading}>{loading ? 'Creating account…' : 'Create account'}</Button>
        </form>
        <Button as={Link} to="/login" variant="ghost" className="w-full">Back to sign in</Button>
      </div>
    </AuthCard>
  );
}
