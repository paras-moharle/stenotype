import { headers } from 'next/headers';
import { measureWorkspaceRead } from '@/lib/db-timing';
import { workspaceTraceEnabled } from '@/lib/workspace-entry';
import { getStorageCapacity } from '@/lib/db-capacity';
import { requireAdminPage } from '@/lib/admin/require-admin';
import { AdminHeader } from '@/components/admin/admin-header';
import { AdminStat } from '@/components/admin/admin-stat';
import { db } from '@/lib/db';
import { formatISTDateTime } from '@/lib/datetime';
import Link from 'next/link';
import { Suspense } from 'react';
import { Activity } from 'lucide-react';

export const dynamic = 'force-dynamic';

function loadAdminOverview() {
  return db.$queryRaw<{
    students: number; active: number; published: number; results: number;
    recent: { id: string; createdAt: string; wpm: number; accuracy: number; title: string | null; name: string }[];
  }[]>`
    WITH recent AS (
      SELECT id, "createdAt", wpm, accuracy, "dictationId", "studentId"
      FROM "TypingAttempt" ORDER BY "createdAt" DESC, id DESC LIMIT 5
    )
    SELECT count(*)::int AS students,
           count(*) FILTER (WHERE p.status = 'ACTIVE' AND u.banned = false)::int AS active,
           (SELECT count(*)::int FROM "Dictation" WHERE status = 'PUBLISHED') AS published,
           (SELECT count(*)::int FROM "TypingAttempt") AS results,
           COALESCE((
             SELECT jsonb_agg(jsonb_build_object(
               'id', r.id, 'createdAt', r."createdAt", 'wpm', r.wpm, 'accuracy', r.accuracy,
               'title', d.title, 'name', author.name
             ) ORDER BY r."createdAt" DESC, r.id DESC)
             FROM recent r
             JOIN "StudentProfile" student ON student.id = r."studentId"
             JOIN "user" author ON author.id = student."userId"
             LEFT JOIN "Dictation" d ON d.id = r."dictationId"
           ), '[]'::jsonb) AS recent
    FROM "StudentProfile" p JOIN "user" u ON u.id = p."userId"
  `;
}

export default async function AdminDashboardPage() {
  await requireAdminPage();
  const [overview] = workspaceTraceEnabled
    ? await measureWorkspaceRead('admin-dashboard-data', await headers(), loadAdminOverview)
    : await loadAdminOverview();

  return (
    <div className="space-y-6">
      <AdminHeader
        title="Overview"
        description="Students, dictations and the saved dictation results."
      />

      <Suspense fallback={null}>
        <StorageCapacityNotice />
      </Suspense>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <AdminStat
          label="Students"
          value={overview.students}
          hint={`${overview.active} active`}
        />
        <AdminStat label="Dictations" value={overview.published} hint="published" />
        <AdminStat label="Saved results" value={overview.results} hint="dictation only" />
      </div>

      {/* Recent activity */}
      <div className="panel card-sheen p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Recent Activity</h2>
          <Link
            prefetch={false} href="/admin/results"
            className="rounded-full border border-brand/20 bg-brand/10 px-3 py-1.5 text-xs font-medium text-brand transition-colors hover:bg-brand/15"
          >
            View all results
          </Link>
        </div>

        {overview.recent.length === 0 ? (
          <p className="text-muted-foreground">
            No results saved yet. Students will appear here once they
            complete their first dictation.
          </p>
        ) : (
          <div className="space-y-3">
            {overview.recent.map((attempt) => (
              <div
                key={attempt.id}
                className="flex items-center justify-between rounded-2xl border border-border/50 bg-surface/30 px-3 py-3 transition-colors hover:border-brand/20 hover:bg-surface/50"
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand ring-1 ring-brand/15">
                    <Activity className="h-4 w-4" strokeWidth={1.6} />
                  </span>
                  <div>
                    <div className="font-medium">
                      {attempt.name}
                    </div>
                    <div className="text-sm text-muted-foreground">
                      {attempt.title ?? 'Dictation unavailable'} ·{' '}
                      {formatISTDateTime(attempt.createdAt)}
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-mono font-semibold tabular-nums text-foreground">{attempt.wpm} WPM</div>
                  <div className="font-mono text-sm tabular-nums text-muted-foreground">
                    {attempt.accuracy}% accuracy
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}


async function StorageCapacityNotice() {
  const capacity = await getStorageCapacity().catch(() => null);
  if (capacity?.level === 'normal') return null;

  return (
    <p role="status" className="text-sm">
      {capacity
        ? `Storage ${capacity.level} (${capacity.percent.toFixed(1)}% of the configured allowance). Check Neon project usage.`
        : 'Storage capacity could not be checked. Check Neon project usage.'}
    </p>
  );
}
