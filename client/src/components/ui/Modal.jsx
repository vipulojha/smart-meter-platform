export default function Modal({ open, title, children, footer, onClose }) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-base-content/40 px-4" role="presentation">
      <div className="w-full max-w-lg rounded-3xl border border-base-300 bg-base-100 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-base-300 px-6 py-4">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="px-6 py-5">{children}</div>
        {footer ? <div className="flex justify-end gap-2 border-t border-base-300 px-6 py-4">{footer}</div> : null}
      </div>
    </div>
  );
}
