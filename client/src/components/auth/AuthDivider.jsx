export default function AuthDivider({ label = 'or' }) {
  return (
    <div className="flex items-center gap-3">
      <div className="h-px flex-1 bg-base-300" />
      <span className="text-xs uppercase tracking-[0.2em] text-base-content/40">{label}</span>
      <div className="h-px flex-1 bg-base-300" />
    </div>
  );
}
