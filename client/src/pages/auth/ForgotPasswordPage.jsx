import { useState } from 'react';
import { Link } from 'react-router-dom';
import AuthCard from '../../components/auth/AuthCard';
import AuthHeader from '../../components/auth/AuthHeader';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import Badge from '../../components/ui/Badge';

export default function ForgotPasswordPage() {
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = (event) => {
    event.preventDefault();
    setLoading(true);
    window.setTimeout(() => {
      setLoading(false);
      setSubmitted(true);
    }, 800);
  };

  return (
    <AuthCard>
      <div className="space-y-6">
        <AuthHeader
          title="Forgot password"
          description="Enter your email address and we will prepare a reset flow placeholder."
        />
        <Badge variant="info" className="badge-outline">
          Success message is a placeholder
        </Badge>

        {submitted ? (
          <div className="rounded-2xl border border-success/20 bg-success/10 p-4 text-sm text-success-content">
            If this were connected to the backend, a reset email would be sent here.
          </div>
        ) : null}

        <form className="space-y-4" onSubmit={handleSubmit}>
          <Input label="Email" type="email" name="email" placeholder="name@company.com" required />
          <Button type="submit" className="w-full" loading={loading} disabled={loading}>
            Submit
          </Button>
        </form>

        <div className="flex items-center justify-between gap-4 text-sm">
          <Link to="/login" className="link link-hover">
            Cancel
          </Link>
          <Link to="/reset-password" className="link link-primary">
            Reset flow preview
          </Link>
        </div>
      </div>
    </AuthCard>
  );
}
