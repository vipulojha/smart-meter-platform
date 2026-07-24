export default function StatCard({ title, value, icon = null, trend = null }) {
  return (
    <div className="rounded-3xl border border-base-300 bg-base-100 p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-2">
          <p className="text-sm font-medium text-base-content/60">{title}</p>
          <div className="text-3xl font-semibold">{value}</div>
          {trend ? <p className="text-sm text-base-content/60">{trend}</p> : null}
        </div>
        {icon ? <div className="text-2xl text-primary">{icon}</div> : null}
      </div>
    </div>
  );
}
