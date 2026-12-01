'use client';

import { useRef, useState } from 'react';
import Form from 'next/form';
import { ResultsPagination } from '@/components/ui/results-pagination';
import { AdminHeader } from '@/components/admin/admin-header';
import { AdminFilterToolbar } from '@/components/admin/admin-filter-toolbar';
import { AdminTable } from '@/components/admin/admin-table';
import { ChoiceMenu } from '@/components/ui/choice-menu';
import { Button } from '@/components/ui/button';
import { formatISTDateTime } from '@/lib/datetime';

type Login = { id: string; email: string; createdAt: string; success: boolean; ipAddress: string | null; reason: string | null; deviceId: string | null;
  actorId: string | null; details: string | null; deviceSwitched: boolean; sessionReplaced: boolean;
  recentSuccesses: number; recentBlocks: number };

const deviceEvents: Record<string, string> = {
  DEVICE_NEW: 'New browser registered',
  DEVICE_RECOGNIZED: 'Registered browser',
  DEVICE_LIMIT_REACHED: 'Blocked by device limit',
  DEVICE_STORAGE_UNAVAILABLE: 'Device registration unavailable',
  DEVICE_ADMIN_LIMIT: 'Device limit changed',
  DEVICE_ADMIN_REMOVE: 'Browser removed',
  DEVICE_ADMIN_RESET: 'Registry reset',
};

export function LoginHistoryClient({ filters, rows, page, more }: {
  filters: { student: string; email: string; success: string };
  rows: Login[];
  page: number;
  more: boolean;
}) {
  const outcome = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState(filters.success);
  return (
    <div className="space-y-6">
      <AdminHeader title="Login history" description="Review authentication events recorded for this workspace." />
      <Form action="/admin/login-history" prefetch={false}>
        {filters.student && <input type="hidden" name="student" value={filters.student} />}
        <input ref={outcome} type="hidden" name="success" defaultValue={filters.success} />
        <AdminFilterToolbar>
          <input type="search" className="field" placeholder="Search by email…" aria-label="Search by email" name="email" defaultValue={filters.email} />
          <ChoiceMenu label="Outcome" value={status || 'all'} options={[
            { value: 'all', label: 'All events' }, { value: 'true', label: 'Successful' }, { value: 'changes', label: 'Device changes' }, { value: 'false', label: 'Failed' },
          ]} onChange={value => {
            const next = value === 'all' ? '' : value;
            setStatus(next);
            if (outcome.current) {
              outcome.current.value = next;
              outcome.current.form?.requestSubmit();
            }
          }} />
          <Button type="submit" className="min-h-[46px]">Search</Button>
        </AdminFilterToolbar>
      </Form>
      {rows.length === 0 ? <p role="status" className="panel p-5">No login events match these filters.</p> : (
        <AdminTable rows={rows} rowKey={(row) => row.id} columns={[
          { key: 'email', header: 'Account', render: (row) => row.email },
          { key: 'time', header: 'Date and time', render: (row) => formatISTDateTime(row.createdAt) },
          { key: 'status', header: 'Outcome', render: (row) => <><span className={`badge ${row.actorId ? '' : row.success ? 'badge-success' : 'badge-danger'}`}>{row.actorId ? 'Admin action' : row.success ? 'Successful' : 'Failed'}</span>
            {row.reason && deviceEvents[row.reason] && <p className="mt-1 text-xs text-muted-foreground">
              {deviceEvents[row.reason]}{row.deviceId && ' · ' + row.deviceId.slice(0, 8)}
            </p>}
            {row.details && <p className="text-xs text-muted-foreground">{row.details}</p>}
            {row.actorId && <p className="text-xs text-muted-foreground" title={row.actorId}>Admin {row.actorId.slice(0, 8)}</p>}
            {row.deviceSwitched && <p className="text-xs">Switched browser</p>}
            {row.sessionReplaced && <p className="text-xs">Replaced an active session</p>}
            {row.recentSuccesses >= 3 && <p className="text-xs">Frequent sign-ins · {row.recentSuccesses} in 15 min</p>}
            {row.recentBlocks >= 2 && <p className="text-xs">Repeated blocked attempts · {row.recentBlocks} in 15 min</p>}
          </> },
          { key: 'ip', header: 'IP address', render: (row) => row.ipAddress ?? '—' },
        ]} />
      )}
      <ResultsPagination path="/admin/login-history" label="Login history pages" page={page} hasMore={more} filters={filters} />
    </div>
  );
}
