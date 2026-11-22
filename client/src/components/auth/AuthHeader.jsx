export default function AuthHeader({ title, description }) {
  return (
    <div className="space-y-2">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {description ? <p className="text-sm leading-6 text-base-content/70">{description}</p> : null}
    </div>
  );
}
