import { createElement } from 'react';

const variantClasses = {
  primary: 'btn-primary',
  secondary: 'btn-secondary',
  outline: 'btn-outline',
  ghost: 'btn-ghost',
  danger: 'btn-error',
};

const sizeClasses = {
  sm: 'btn-sm',
  md: '',
  lg: 'btn-lg',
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
  const classes = ['btn', variantClasses[variant] || variantClasses.primary, sizeClasses[size] || '', className]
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
      loading ? <span className="loading loading-spinner loading-sm" aria-hidden="true" /> : null,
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
      {loading ? <span className="loading loading-spinner loading-sm" aria-hidden="true" /> : null}
      <span>{children}</span>
    </button>
  );
}
