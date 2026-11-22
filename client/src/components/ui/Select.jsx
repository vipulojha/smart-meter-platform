import { useId } from 'react';

export default function Select({
  label,
  placeholder = 'Select an option',
  options,
  error,
  className = '',
  selectClassName = '',
  children,
  disabled = false,
  id,
  ...props
}) {
  const generatedId = useId();
  const selectId = id || generatedId;
  const errorId = `${selectId}-error`;

  return (
    <div className={['flex flex-col w-full gap-1.5', className].filter(Boolean).join(' ')}>
      {label ? (
        <label htmlFor={selectId} className="text-xs font-semibold uppercase tracking-wider text-base-content/70">
          {label}
        </label>
      ) : null}
      <div className="relative">
        <select
          id={selectId}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          className={[
            'h-10 w-full appearance-none rounded-lg border border-base-300 bg-base-100 pl-3 pr-8 py-2 text-sm text-base-content transition-colors focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50 disabled:bg-base-200/50 cursor-pointer',
            error ? 'border-error focus:border-error focus:ring-error' : '',
            selectClassName,
          ]
            .filter(Boolean)
            .join(' ')}
          disabled={disabled}
          {...props}
        >
          {placeholder ? <option value="">{placeholder}</option> : null}
          {Array.isArray(options)
            ? options.map((opt) => {
                const optValue = typeof opt === 'object' && opt !== null ? opt.value : opt;
                const optLabel = typeof opt === 'object' && opt !== null ? opt.label : opt;
                return (
                  <option key={optValue} value={optValue} disabled={Boolean(opt?.disabled)}>
                    {optLabel}
                  </option>
                );
              })
            : children}
        </select>
        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-base-content/40 text-xs">
          ▼
        </span>
      </div>
      {error ? (
        <div id={errorId} className="px-0 pt-0.5" aria-live="polite">
          <span className="text-xs text-error font-medium">{error}</span>
        </div>
      ) : null}
    </div>
  );
}
