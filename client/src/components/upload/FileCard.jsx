import Badge from '../ui/Badge';

export default function FileCard({ file, onClear }) {
  if (!file) return null;

  return (
    <div className="rounded-2xl border border-base-300 bg-base-100 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-medium">{file.name}</p>
          <p className="text-sm text-base-content/60">
            {(file.size / (1024 * 1024)).toFixed(2)} MB
          </p>
        </div>
        <Badge variant="neutral" className="badge-outline">
          Ready to upload
        </Badge>
      </div>
      <div className="mt-3 flex justify-end">
        <button type="button" className="link link-hover text-sm" onClick={onClear}>
          Remove file
        </button>
      </div>
    </div>
  );
}
