export default function Section({ children, className = '', ...props }) {
  return <section {...props} className={['page-enter space-y-6', className].filter(Boolean).join(' ')}>{children}</section>;
}
