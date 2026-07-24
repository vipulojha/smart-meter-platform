import Button from '../ui/Button';

export default function UploadEmptyState({ onBrowse }) {
  return (
    <div className="rounded-3xl border border-dashed border-base-300 bg-base-100 p-8 text-center">
      <p className="text-lg font-semibold">No uploads yet</p>
      <p className="mt-2 text-sm text-base-content/60">
        Upload history will appear here after files are sent to the server.
      </p>
      <Button className="mt-5" variant="secondary" onClick={onBrowse}>
        Browse files
      </Button>
    </div>
  );
}
