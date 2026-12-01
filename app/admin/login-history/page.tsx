import { requireAdminPage } from '@/lib/admin/require-admin';
import { listLoginHistoryPage } from '@/lib/admin/list-login-history';
import { ADMIN_PAGE_SIZE } from '@/lib/pagination';
import { LoginHistoryClient } from './login-history-client';

export default async function LoginHistoryPage({
  searchParams,
}: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage();
  const raw = await searchParams;
  const filters = {
    student: typeof raw.student === 'string' ? raw.student.slice(0, 128) : '',
    email: typeof raw.email === 'string' ? raw.email.trim().slice(0, 200) : '',
    success: raw.success === 'true' || raw.success === 'false' || raw.success === 'changes' ? raw.success : '',
  };
  const params = new URLSearchParams({ ...filters, limit: String(ADMIN_PAGE_SIZE) });
  if (typeof raw.page === 'string') params.set('page', raw.page);
  const { rows, page, more } = await listLoginHistoryPage(params, ADMIN_PAGE_SIZE);
  return <LoginHistoryClient key={params.toString()} filters={filters} page={page} more={more}
    rows={rows.map(row => ({ ...row, createdAt: row.createdAt.toISOString() }))} />;
}
