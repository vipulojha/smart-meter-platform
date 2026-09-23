import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthCard from '../../components/auth/AuthCard';
import AuthHeader from '../../components/auth/AuthHeader';
import PasswordField from '../../components/auth/PasswordField';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import { register } from '../../services/authService';
import { getApiErrorMessage } from '../../services/apiClient';

export default function RegisterPage() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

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
  }

  return (
    <AuthCard>
      <div className="space-y-6">
        <AuthHeader title="Create your account" description="Create an account to upload datasets and analyze your own data." />
        {errorMessage ? (
          <div role="alert" className="rounded-lg border border-error/30 bg-error/10 p-4 text-sm text-error">{errorMessage}</div>
        ) : null}
        <form className="space-y-4" onSubmit={handleSubmit} noValidate aria-busy={loading}>
          <Input label="Name" name="name" autoComplete="name" maxLength={120} required disabled={loading} value={name} onChange={(event) => setName(event.target.value)} />
          <Input label="Email" name="email" type="email" autoComplete="email" required disabled={loading} value={email} onChange={(event) => setEmail(event.target.value)} />
          <PasswordField label="Password" name="password" autoComplete="new-password" required disabled={loading} value={password} onChange={(event) => setPassword(event.target.value)} helperText="Use at least 8 characters. Maximum 72 bytes; some characters use more than one byte." />
          <PasswordField label="Confirm password" name="confirmPassword" autoComplete="new-password" required disabled={loading} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} error={confirmPassword && confirmPassword !== password ? 'Passwords do not match.' : undefined} />
          <Button type="submit" className="w-full" loading={loading} disabled={loading}>{loading ? 'Creating account…' : 'Create account'}</Button>
        </form>
        <Button as={Link} to="/login" variant="ghost" className="w-full">Back to sign in</Button>
      </div>
    </AuthCard>
  );
}
