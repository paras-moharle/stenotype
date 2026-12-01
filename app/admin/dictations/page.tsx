import { requireAdminPage } from '@/lib/admin/require-admin';
import { listAdminDictations } from '@/lib/admin/list-dictations';
import { adminListRequest, readAdminListView } from '@/lib/admin/list-view';
import { AdminDictationsClient } from './dictations-client';

export default async function AdminDictationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage();
  const view = readAdminListView(await searchParams);
  const result = await listAdminDictations(adminListRequest(view));
  return <AdminDictationsClient initial={{ view, rows: result.dictations, more: result.page.hasMore }} />;
}
