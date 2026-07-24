import { useState } from 'react';
import Input from '../ui/Input';
import Button from '../ui/Button';

export default function PasswordField({ label = 'Password', name = 'password', helperText, error, ...props }) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="space-y-2">
      <Input
        label={label}
        type={visible ? 'text' : 'password'}
        name={name}
        helperText={helperText}
        error={error}
        inputClassName="pr-24"
        autoComplete={props.autoComplete || 'current-password'}
        {...props}
      />
      <div className="-mt-14 flex justify-end pr-3">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="relative z-10"
          onClick={() => setVisible((value) => !value)}
          aria-pressed={visible}
          aria-label={visible ? 'Hide password' : 'Show password'}
        >
          {visible ? 'Hide' : 'Show'}
        </Button>
      </div>
    </div>
  );
}
