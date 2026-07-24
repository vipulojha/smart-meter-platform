export default function Section({ children, className = '' }) {
  return <section className={['space-y-4', className].filter(Boolean).join(' ')}>{children}</section>;
}
