export default function UploadProgress({ progress = 0, label = 'Uploading dataset', message }) {
  const numericProgress = Number(progress);
  const safeProgress = Number.isFinite(numericProgress)
    ? Math.min(100, Math.max(0, numericProgress))
    : 0;
  const roundedProgress = Math.round(safeProgress);

  return (
    <div className="rounded-xl border border-base-300 bg-base-100 p-4 shadow-xs space-y-2">
      <div className="flex items-center justify-between text-xs font-medium text-base-content">
        <span>{label}</span>
        <span className="font-mono font-semibold text-primary" aria-hidden="true">{roundedProgress}%</span>
      </div>
      <progress
        className="h-1.5 w-full overflow-hidden rounded-full bg-base-200 [&::-webkit-progress-bar]:bg-base-200 [&::-webkit-progress-value]:bg-primary [&::-moz-progress-bar]:bg-primary"
        value={safeProgress}
        max="100"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={roundedProgress}
        aria-valuetext={`${roundedProgress}% complete`}
      />
      <p className="text-xs text-base-content/60">
        {message || 'Your file is being prepared for review.'}
      </p>
    </div>
  );
}
