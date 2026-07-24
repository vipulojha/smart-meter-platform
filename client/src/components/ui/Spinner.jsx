const sizeClasses = {
  sm: 'loading-sm',
  md: 'loading-md',
  lg: 'loading-lg',
};

export default function Spinner({ size = 'md', className = '' }) {
  return <span className={['loading loading-spinner', sizeClasses[size] || sizeClasses.md, className].filter(Boolean).join(' ')} aria-label="Loading" />;
}
