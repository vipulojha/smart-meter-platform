export default function UploadProgress({ progress = 0, label = 'Uploading dataset', message }) {
  return (
    <div className="rounded-xl border border-base-300 bg-base-100 p-4 shadow-xs space-y-2">
      <div className="flex items-center justify-between text-xs font-medium text-base-content">
        <span>{label}</span>
        <span className="font-mono text-primary font-semibold">{Math.round(progress)}%</span>
      </div>
      <progress
        className="h-1.5 w-full overflow-hidden rounded-full bg-base-200 [&::-webkit-progress-bar]:bg-base-200 [&::-webkit-progress-value]:bg-primary [&::-moz-progress-bar]:bg-primary"
        value={progress}
        max="100"
      />
      <p className="text-xs text-base-content/60">
        {message || 'Your file is being prepared for inspection and profiling.'}
      </p>
    </div>
  );
}
