export default function Card({ children, className = '' }) {
  return <div className={['card bg-base-100 shadow-sm border border-base-300', className].filter(Boolean).join(' ')}>{children}</div>;
}

export function CardHeader({ children, className = '' }) {
  return <div className={['card-body pb-0', className].filter(Boolean).join(' ')}>{children}</div>;
}

export function CardBody({ children, className = '' }) {
  return <div className={['card-body', className].filter(Boolean).join(' ')}>{children}</div>;
}

export function CardFooter({ children, className = '' }) {
  return <div className={['card-actions justify-end px-6 pb-6', className].filter(Boolean).join(' ')}>{children}</div>;
}
