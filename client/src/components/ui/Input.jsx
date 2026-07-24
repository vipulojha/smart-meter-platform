export default function Input({
  label,
  helperText,
  error,
  className = '',
  inputClassName = '',
  disabled = false,
  ...props
}) {
  return (
    <label className={['form-control w-full', className].filter(Boolean).join(' ')}>
      {label ? <div className="label px-0"><span className="label-text font-medium">{label}</span></div> : null}
      <input
        className={['input input-bordered w-full', error ? 'input-error' : '', inputClassName].filter(Boolean).join(' ')}
        disabled={disabled}
        {...props}
      />
      {(helperText || error) && (
        <div className="label px-0">
          <span className={['label-text-alt', error ? 'text-error' : 'text-base-content/60'].join(' ')}>
            {error || helperText}
          </span>
        </div>
      )}
    </label>
  );
}
