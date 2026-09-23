import { useRef, useState } from 'react';
import Button from '../ui/Button';
import Badge from '../ui/Badge';

export default function FileDropzone({ accept, onFileSelect, disabled = false }) {
  const inputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);

  const openPicker = () => {
    inputRef.current?.click();
  };

  const handleFiles = (files) => {
    const file = files?.[0];
    if (file) {
      onFileSelect(file);
    }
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
        onChange={(event) => handleFiles(event.target.files)}
        disabled={disabled}
      />
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-outline-variant/30 bg-surface-container-low text-primary shadow-xs" aria-hidden="true">
          <span className="material-symbols-outlined text-[22px]">cloud_upload</span>
        </div>
        <div className="space-y-1">
          <p className="text-sm font-bold text-on-surface">Drag and drop your dataset</p>
          <p className="max-w-sm text-xs text-on-surface-variant">
            Upload CSV or Excel files to automatically infer schema, profile quality, and synthesize visual models.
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
      </div>
    </div>
  );
}
