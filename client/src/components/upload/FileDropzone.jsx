import { useRef, useState } from 'react';
import Button from '../ui/Button';
import Badge from '../ui/Badge';

export default function FileDropzone({ accept, onFileSelect, disabled = false }) {
  const inputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [notice, setNotice] = useState('');

  const openPicker = () => {
    inputRef.current?.click();
  };

  const handleFiles = (files) => {
    const list = files ? [...files] : [];
    if (!list.length) return;

    // Each upload is a single dataset. Tell the user explicitly instead of
    // silently discarding the extra files.
    setNotice(
      list.length > 1
        ? 'Only the first file was added. Upload datasets one at a time.'
        : '',
    );
    onFileSelect(list[0]);
  };

  return (
    <div
      className={[
        'flex min-h-52 items-center justify-center rounded-lg border border-dashed p-6 transition-colors duration-150 sm:p-8',
        isDragging ? 'border-primary bg-primary/10' : 'border-outline-variant/50 bg-surface-container-lowest',
        disabled ? 'opacity-60 cursor-not-allowed' : '',
      ].join(' ')}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setIsDragging(false);
        if (!disabled) {
          handleFiles(event.dataTransfer.files);
        }
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(event) => {
          handleFiles(event.target.files);
          // Reset so re-picking the same file after a validation error fires
          // onChange again.
          event.target.value = '';
        }}
        disabled={disabled}
      />
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-outline-variant/30 bg-surface-container-low text-primary shadow-xs" aria-hidden="true">
          <span className="material-symbols-outlined text-[22px]">cloud_upload</span>
        </div>
        <div className="space-y-1">
          <p className="text-sm font-bold text-on-surface">Drag and drop your dataset</p>
          <p className="max-w-sm text-xs text-on-surface-variant">
            Upload a CSV or Excel file. We’ll check its columns and data quality, then suggest useful charts.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <Button onClick={openPicker} disabled={disabled} variant="primary" size="sm">
            Browse files
          </Button>
          <Badge variant="neutral">
            CSV · XLSX · up to 25 MB
          </Badge>
        </div>
        {notice ? (
          <p role="status" className="text-xs text-warning">
            {notice}
          </p>
        ) : null}
      </div>
    </div>
  );
}
