const variantClasses = {
  success: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30',
  warning: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/30',
  error: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/30',
  info: 'bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/30',
  neutral: 'bg-surface-container-low text-on-surface-variant border border-outline-variant/40',
};

export default function Badge({ children, variant = 'neutral', className = '', ...props }) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-mono text-[11px] font-medium tracking-tight whitespace-nowrap',
        variantClasses[variant] || variantClasses.neutral,
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      {children}
    </span>
  );
}
