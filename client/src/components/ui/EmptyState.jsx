import Button from './Button';

export default function EmptyState({ title, description, actionLabel, onAction, icon = null }) {
  return (
    <div className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-base-300 bg-base-100 p-8 text-center">
      {icon ? <div className="text-3xl text-base-content/40">{icon}</div> : null}
      <div className="space-y-1">
        <h3 className="text-base font-semibold text-base-content">{title}</h3>
        <p className="max-w-md text-xs sm:text-sm text-base-content/60 leading-normal">{description}</p>
      </div>
      {actionLabel ? (
        <Button variant="primary" size="sm" onClick={onAction} className="mt-2">
          {actionLabel}
        </Button>
      ) : null}
    </div>
  );
}
