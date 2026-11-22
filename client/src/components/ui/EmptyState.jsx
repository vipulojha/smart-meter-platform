import Button from './Button';

export default function EmptyState({ title, description, action = null, actionLabel, onAction, icon = null }) {
  // `action` accepts a ready-made node (e.g. a Link); `actionLabel`/`onAction`
  // remain supported for the common button case.
  const actionContent =
    action ||
    (actionLabel ? (
      <Button variant="primary" size="sm" onClick={onAction} className="mt-2">
        {actionLabel}
      </Button>
    ) : null);

  return (
    <div className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-base-300 bg-base-100 p-8 text-center">
      {icon ? <div className="text-3xl text-base-content/40">{icon}</div> : null}
      <div className="space-y-1">
        <h3 className="text-base font-semibold text-base-content">{title}</h3>
        {description ? (
          <p className="max-w-md text-xs leading-normal text-base-content/60 sm:text-sm">{description}</p>
        ) : null}
      </div>
      {actionContent}
    </div>
  );
}
