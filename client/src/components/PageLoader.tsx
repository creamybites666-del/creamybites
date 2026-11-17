export function PageLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex min-h-[40vh] items-center justify-center" role="status" aria-live="polite">
      <div className="flex flex-col items-center gap-3 text-muted">
        <span className="h-9 w-9 animate-spin rounded-full border-[3px] border-light-pink border-t-strawberry" aria-hidden="true" />
        <span className="text-[14px]">{label}</span>
      </div>
    </div>
  );
}
