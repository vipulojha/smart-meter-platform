export default function PageHeader({ title, subtitle, actions = null }) {
  return (
    <div className="flex flex-col gap-4 border-b border-base-300 pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="space-y-1">
        <h2 className="text-2xl font-semibold">{title}</h2>
        {subtitle ? <p className="max-w-2xl text-sm text-base-content/60">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
