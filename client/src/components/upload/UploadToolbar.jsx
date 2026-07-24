import Button from '../ui/Button';

export default function UploadToolbar({ onBrowse, onClear, onUpload, disabled = false, canUpload = false, loading = false }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" onClick={onBrowse} disabled={disabled}>
        Browse
      </Button>
      <Button variant="ghost" onClick={onClear} disabled={disabled}>
        Clear
      </Button>
      <Button onClick={onUpload} disabled={disabled || !canUpload} loading={loading}>
        Upload File
      </Button>
    </div>
  );
}
