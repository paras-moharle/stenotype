function SkeletonBlock({ className = '' }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded-xl bg-border/80 motion-reduce:animate-none ${className}`}
      aria-hidden="true"
    />
  );
}

export default function StudentLoading() {
  return (
    <div className="space-y-8" role="status" aria-busy="true" aria-label="Loading student workspace">
      <span className="sr-only">Loading…</span>

      {/* Greeting / page header */}
      <div className="space-y-2.5">
        <SkeletonBlock className="h-8 w-52 rounded-lg" />
        <SkeletonBlock className="h-4 w-80 max-w-full rounded-md" />
      </div>

      {/* Shortcut / card grid */}
      <div className="space-y-3">
        <SkeletonBlock className="h-3.5 w-28 rounded-md" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((card) => (
            <div
              key={card}
              className="space-y-3 rounded-3xl border border-border/70 bg-surface p-5 shadow-card"
            >
              <SkeletonBlock className="size-11 rounded-2xl" />
              <SkeletonBlock className="h-5 w-28 rounded-md" />
              <SkeletonBlock className="h-3.5 w-44 max-w-full rounded-md" />
            </div>
          ))}
        </div>
      </div>

      {/* List / results skeleton */}
      <div className="space-y-3 rounded-3xl border border-border/70 bg-surface p-5 shadow-card sm:p-6">
        <div className="mb-2 flex items-center justify-between">
          <SkeletonBlock className="h-4 w-32 rounded-md" />
          <SkeletonBlock className="h-8 w-24 rounded-full" />
        </div>
        {[0, 1, 2, 3].map((row) => (
          <div
            key={row}
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/50 bg-surface/40 px-4 py-3.5"
          >
            <div className="flex min-w-0 items-center gap-3">
              <SkeletonBlock className="size-9 shrink-0 rounded-full" />
              <div className="space-y-1.5">
                <SkeletonBlock className="h-4 w-36 rounded-md" />
                <SkeletonBlock className="h-3 w-48 max-w-[55vw] rounded-md" />
              </div>
            </div>
            <SkeletonBlock className="h-4 w-20 rounded-md" />
          </div>
        ))}
      </div>
    </div>
  );
}
