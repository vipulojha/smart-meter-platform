export default function AuthCard({ children }) {
  return (
    <section className="w-full max-w-md mx-auto px-4 py-8 sm:px-6 sm:py-12">
      <section className="rounded-2xl border border-outline-variant/30 bg-surface-container-lowest p-6 shadow-sm sm:p-8">
        {children}
      </section>
    </section>
  );
}
