export default function ValidationAlert({ type = 'info', message }) {
  if (!message) return null;

  const variantClasses = {
    error: 'alert-error',
    warning: 'alert-warning',
    success: 'alert-success',
    info: 'alert-info',
  };

  return (
    <div className={['alert', variantClasses[type] || variantClasses.info].filter(Boolean).join(' ')}>
      <span>{message}</span>
    </div>
  );
}
