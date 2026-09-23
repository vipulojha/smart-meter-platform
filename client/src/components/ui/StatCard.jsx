export default function StatCard({ title, value, icon = null, trend = null }) {
  return (
    <div className="rounded-lg border border-outline-variant/30 bg-surface-container-lowest p-4 shadow-xs transition-colors duration-150 flex flex-col justify-between">
      <div className="flex items-start justify-between gap-3">
        <span className="text-[11px] font-bold uppercase tracking-wider text-outline">{title}</span>
        {icon ? <div className="text-primary text-base" aria-hidden="true">{icon}</div> : null}
      </div>
      <div className="mt-2">
        <div className="font-mono text-2xl font-bold tracking-tight text-on-surface tabular-nums">{value ?? '—'}</div>
        {trend ? <div className="mt-1 text-xs text-on-surface-variant">{trend}</div> : null}
      </div>
    </div>
  );
}
