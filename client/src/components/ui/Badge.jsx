const variantClasses = {
  success: 'badge-success',
  warning: 'badge-warning',
  error: 'badge-error',
  info: 'badge-info',
  neutral: 'badge-neutral',
};

export default function Badge({ children, variant = 'neutral', className = '' }) {
  return <span className={['badge', variantClasses[variant] || variantClasses.neutral, className].filter(Boolean).join(' ')}>{children}</span>;
}
