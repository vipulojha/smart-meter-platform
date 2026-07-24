export default function Select({
  label,
  placeholder = 'Select an option',
  error,
  className = '',
  selectClassName = '',
  children,
  disabled = false,
  ...props
}) {
  return (
    <label className={['form-control w-full', className].filter(Boolean).join(' ')}>
      {label ? <div className="label px-0"><span className="label-text font-medium">{label}</span></div> : null}
      <select
        className={['select select-bordered w-full', error ? 'select-error' : '', selectClassName].filter(Boolean).join(' ')}
        disabled={disabled}
        {...props}
      >
        <option value="">{placeholder}</option>
        {children}
      </select>
      {error ? (
        <div className="label px-0">
          <span className="label-text-alt text-error">{error}</span>
        </div>
      ) : null}
    </label>
  );
}
