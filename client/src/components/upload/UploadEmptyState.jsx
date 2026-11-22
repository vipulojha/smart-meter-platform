import Button from '../ui/Button';
import Spinner from '../ui/Spinner';

export default function UploadEmptyState({ onBrowse, loading = false }) {
  if (loading) {
    return (
      <div className="flex min-h-40 items-center justify-center rounded-xl border border-base-300 bg-base-100">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-dashed border-base-300 bg-base-100 p-8 text-center space-y-2">
      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-base-200 text-base-content/40">
        <span className="material-symbols-outlined text-[20px]">inventory_2</span>
      </div>
      <p className="text-base font-semibold text-base-content">No datasets yet</p>
      <p className="max-w-md mx-auto text-xs text-base-content/60 leading-normal">
        {onBrowse
          ? 'Upload your first CSV or Excel file to review its columns, check data quality, and explore useful insights.'
          : 'Datasets that others share with you will appear here.'}
      </p>
      {onBrowse ? (
        <div className="pt-2">
          <Button variant="primary" size="sm" onClick={onBrowse}>
            Browse files
          </Button>
        </div>
      ) : null}
    </div>
  );
}
