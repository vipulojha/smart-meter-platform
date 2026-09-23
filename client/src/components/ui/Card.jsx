const variants = {
  default: 'border-outline-variant/30 bg-surface-container-lowest',
  surface: 'border-outline-variant/30 bg-surface-container-low',
  dark: 'border-neutral bg-neutral text-neutral-content',
  success: 'border-emerald-500/30 bg-emerald-500/10',
  warning: 'border-amber-500/30 bg-amber-500/10',
  error: 'border-error/30 bg-error/10',
};

export default function Card({ children, className = '', variant = 'default' }) {
  return (
    <div
      className={[
        'rounded-lg border shadow-xs transition-colors duration-150',
        variants[variant] || variants.default,
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {children}
    </div>
  );
}

export function CardHeader({ children, className = '' }) {
  return <div className={['p-5 pb-0 flex flex-col gap-1', className].filter(Boolean).join(' ')}>{children}</div>;
}

export function CardBody({ children, className = '' }) {
  return <div className={['p-5', className].filter(Boolean).join(' ')}>{children}</div>;
}

export function CardFooter({ children, className = '' }) {
  return <div className={['px-5 pb-5 pt-0 flex items-center justify-end', className].filter(Boolean).join(' ')}>{children}</div>;
}
