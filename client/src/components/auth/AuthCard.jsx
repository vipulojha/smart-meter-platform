export default function AuthCard({ children }) {
  return (
    <section className="w-full rounded-2xl border border-outline-variant/40 bg-surface-container-lowest p-6 shadow-sm sm:p-8">
      {children}
    </section>
  );
}
