export default function AuthHeader({ title, description }) {
  return (
    <div className="space-y-2">
      <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
      {description ? <p className="text-sm leading-6 text-base-content/70">{description}</p> : null}
    </div>
  );
}
