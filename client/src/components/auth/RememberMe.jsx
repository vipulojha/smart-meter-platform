export default function RememberMe({ checked = false, onChange, disabled = false }) {
  return (
    <label className="label cursor-pointer justify-start gap-3 px-0 py-0">
      <input
        type="checkbox"
        className="checkbox checkbox-primary checkbox-sm"
        checked={checked}
        onChange={onChange}
        disabled={disabled}
      />
      <span className="label-text">Remember me</span>
    </label>
  );
}
