import { useId } from 'react';

export default function Input({
  label,
  helperText,
  error,
  className = '',
  inputClassName = '',
  disabled = false,
  id,
  endAdornment,
  ...props
}) {
  const generatedId = useId();
  const inputId = id || generatedId;
  const messageId = `${inputId}-message`;

  return (
    <div className={['flex flex-col w-full gap-1.5', className].filter(Boolean).join(' ')}>
      {label ? (
        <label htmlFor={inputId} className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant">
          {label}
        </label>
      ) : null}
      <div className="relative flex w-full items-center">
        <input
          id={inputId}
          aria-invalid={Boolean(error)}
          aria-describedby={helperText || error ? messageId : undefined}
          className={[
            'h-10 w-full rounded-lg border border-outline-variant/60 bg-surface-container-lowest px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant/40 transition-colors focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50 disabled:bg-surface-container-low',
            error ? 'border-error focus:border-error focus:ring-error' : '',
            endAdornment ? 'pr-16' : '',
            inputClassName,
          ]
            .filter(Boolean)
            .join(' ')}
          disabled={disabled}
          {...props}
        />
        {endAdornment ? (
          <div className="absolute right-2 flex items-center">{endAdornment}</div>
        ) : null}
      </div>
      {(helperText || error) && (
        <div id={messageId} className="px-0 pt-0.5" aria-live={error ? 'polite' : undefined}>
          <span className={['text-xs', error ? 'text-error font-medium' : 'text-on-surface-variant/70'].join(' ')}>
            {error || helperText}
          </span>
        </div>
      )}
    </div>
  );
}
