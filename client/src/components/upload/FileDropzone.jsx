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
        'rounded-3xl border-2 border-dashed bg-base-100 p-6 transition-colors sm:p-8',
        isDragging ? 'border-primary bg-primary/5' : 'border-base-300',
        disabled ? 'opacity-60' : '',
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
      <div className="flex flex-col items-center gap-4 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-base-200 text-primary">
          <span className="text-2xl">⇪</span>
        </div>
        <div className="space-y-1">
          <p className="text-lg font-semibold">Drag and drop a file here</p>
          <p className="text-sm text-base-content/60">CSV and XLSX files only, up to 25 MB.</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button onClick={openPicker} disabled={disabled} variant="primary">
            Browse files
          </Button>
          <Badge variant="info" className="badge-outline">
            Supported: CSV, XLSX
          </Badge>
        </div>
      </div>
    </div>
  );
}
