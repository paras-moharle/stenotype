function SkeletonBlock({ className = '' }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded-xl bg-border/80 motion-reduce:animate-none ${className}`}
      aria-hidden="true"
    />
  );
}

export default function AdminLoading() {
  return (
    <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading administration view">
      <span className="sr-only">Loading…</span>

      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2.5">
          <SkeletonBlock className="h-8 w-44 rounded-lg" />
          <SkeletonBlock className="h-4 w-72 max-w-full rounded-md" />
        </div>
        <SkeletonBlock className="h-10 w-32 rounded-full" />
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="space-y-3 rounded-2xl border border-border/70 bg-surface p-5 shadow-card"
          >
            <SkeletonBlock className="h-3.5 w-20 rounded-md" />
            <SkeletonBlock className="h-8 w-16 rounded-lg" />
            <SkeletonBlock className="h-3 w-24 max-w-full rounded-md" />
          </div>
        ))}
      </div>

      {/* Primary panel / table skeleton */}
      <div className="rounded-3xl border border-border/70 bg-surface p-5 shadow-card sm:p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <SkeletonBlock className="h-6 w-36 rounded-md" />
          <div className="flex flex-wrap gap-2">
            <SkeletonBlock className="h-9 w-40 rounded-full" />
            <SkeletonBlock className="h-9 w-24 rounded-full" />
          </div>
        </div>

        <div className="space-y-2.5">
          {[0, 1, 2, 3, 4].map((row) => (
            <div
              key={row}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/50 bg-surface/40 px-4 py-3.5"
            >
              <div className="flex min-w-0 items-center gap-3">
                <SkeletonBlock className="size-9 shrink-0 rounded-full" />
                <div className="space-y-1.5">
                  <SkeletonBlock className="h-4 w-40 rounded-md" />
                  <SkeletonBlock className="h-3 w-56 max-w-[60vw] rounded-md" />
                </div>
              </div>
              <div className="flex items-center gap-3">
                <SkeletonBlock className="h-6 w-16 rounded-full" />
                <SkeletonBlock className="h-8 w-20 rounded-full" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
