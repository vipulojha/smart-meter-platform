import Badge from '../ui/Badge';

export default function FileCard({ file, onClear }) {
  if (!file) return null;
  const extension = file.name.split('.').pop()?.toUpperCase() || '';
  const fileType = extension === 'XLSX' || extension === 'CSV' ? extension : file.type || 'FILE';

  return (
    <div className="rounded-xl border border-base-300 bg-base-100 p-3.5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary shrink-0">
            <span className="material-symbols-outlined text-[20px]">description</span>
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-base-content">{file.name}</p>
            <p className="font-mono text-[11px] text-base-content/60">
              <span className="font-semibold text-primary">{fileType}</span> · {(file.size / (1024 * 1024)).toFixed(2)} MB
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="info">Ready to upload</Badge>
          <button
            type="button"
            className="text-xs text-base-content/60 hover:text-error transition-colors px-2 py-1 rounded cursor-pointer"
            onClick={onClear}
          >
            Remove file
          </button>
        </div>
      </div>
    </div>
  );
}
