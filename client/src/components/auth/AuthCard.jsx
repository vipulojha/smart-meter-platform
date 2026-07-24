export default function AuthCard({ children }) {
  return (
    <div className="w-full max-w-md rounded-3xl border border-base-300 bg-base-100 p-6 shadow-sm sm:p-8">
      {children}
    </div>
  );
}
