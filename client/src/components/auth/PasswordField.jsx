import { useState } from 'react';
import Input from '../ui/Input';

export default function PasswordField({
  label = 'Password',
  name = 'password',
  helperText,
  error,
  disabled = false,
  ...props
}) {
  const [visible, setVisible] = useState(false);

  return (
    <Input
      label={label}
      type={visible ? 'text' : 'password'}
      name={name}
      helperText={helperText}
      error={error}
      disabled={disabled}
      autoComplete={props.autoComplete || 'current-password'}
      endAdornment={
        <button
          type="button"
          tabIndex={0}
          disabled={disabled}
          className="flex h-7 items-center justify-center rounded px-2 text-xs font-medium text-primary hover:bg-surface-container hover:text-accent-hover transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-primary disabled:opacity-40"
          onClick={() => setVisible((value) => !value)}
          aria-pressed={visible}
          aria-label={visible ? 'Hide password' : 'Show password'}
        >
          {visible ? 'Hide' : 'Show'}
        </button>
      }
      {...props}
    />
  );
}
