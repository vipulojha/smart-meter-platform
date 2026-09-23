export default function PageHeader({ title, subtitle, actions = null }) {
  return (
    <header className="flex flex-col gap-3 pb-4 border-b border-outline-variant/30 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-0.5">
        <h1 className="text-xl font-bold tracking-tight text-on-surface sm:text-2xl">{title}</h1>
        {subtitle ? <p className="max-w-3xl text-xs sm:text-sm text-on-surface-variant leading-relaxed">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div> : null}
    </header>
  );
}
