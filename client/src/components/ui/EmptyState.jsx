import Button from './Button';

export default function EmptyState({ title, description, actionLabel, onAction, icon = null }) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 rounded-3xl border border-dashed border-base-300 bg-base-100 px-6 py-12 text-center">
      {icon ? <div className="text-4xl text-base-content/40">{icon}</div> : null}
      <div className="space-y-1">
        <h3 className="text-lg font-semibold">{title}</h3>
        <p className="max-w-md text-sm text-base-content/60">{description}</p>
      </div>
      {actionLabel ? (
        <Button variant="secondary" onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </div>
  );
}
