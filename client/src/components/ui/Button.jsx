import { createElement } from 'react';

const variantClasses = {
  primary: 'bg-primary text-primary-content border border-primary hover:brightness-90 shadow-xs',
  accent: 'bg-primary-container text-on-primary-container border border-primary-container hover:bg-primary shadow-xs',
  secondary: 'bg-surface-container-low text-on-surface border border-outline-variant/40 hover:bg-surface-container',
  dark: 'border-neutral bg-neutral text-neutral-content hover:bg-neutral/90',
  light: 'border-outline-variant/40 bg-surface-container-lowest text-on-surface hover:bg-surface-container-low',
  outline: 'border border-outline-variant/40 bg-surface-container-lowest text-on-surface hover:bg-surface-container-low',
  ghost: 'border-transparent bg-transparent text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface',
  danger: 'bg-error text-error-content border border-error hover:brightness-90 shadow-xs',
};

const sizeClasses = {
  sm: 'h-8 px-2.5 text-xs rounded-md',
  md: 'h-9 px-3.5 text-xs rounded-md',
  lg: 'h-10 px-4 text-sm rounded-md',
};

export default function Button({
  children,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  className = '',
  type = 'button',
  href,
  as = 'button',
  ...props
}) {
  const classes = [
    'inline-flex items-center justify-center gap-2 font-medium tracking-normal transition-colors duration-150 select-none disabled:opacity-50 disabled:pointer-events-none cursor-pointer',
    variantClasses[variant] || variantClasses.primary,
    sizeClasses[size] || sizeClasses.md,
    className,
  ]
    .filter(Boolean)
    .join(' ');

  if (as !== 'button') {
    return createElement(
      as,
      {
        className: classes,
        href,
        disabled: disabled || loading,
        ...props,
      },
      loading ? <span className="loading loading-spinner loading-xs" aria-hidden="true" /> : null,
      <span>{children}</span>,
    );
  }

  return (
    <button
      type={type}
      className={classes}
      disabled={disabled || loading}
      {...props}
    >
      {loading ? <span className="loading loading-spinner loading-xs" aria-hidden="true" /> : null}
      <span>{children}</span>
    </button>
  );
}
