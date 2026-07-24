export default function UploadProgress({ progress = 0, label = 'Uploading' }) {
  return (
    <div className="rounded-2xl border border-base-300 bg-base-100 p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-sm text-base-content/60">{Math.round(progress)}%</span>
      </div>
      <progress className="progress progress-primary mt-3 w-full" value={progress} max="100" />
    </div>
  );
}
