/** Placeholder wordmark until the real branding arrives. */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`font-display text-xl font-bold tracking-tight ${className}`}>
      SNAX<span className="text-brand"> Lab</span>
    </span>
  );
}
