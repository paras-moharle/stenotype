import { requireAdminPage } from '@/lib/admin/require-admin';
import { listAdminStudents } from '@/lib/admin/list-students';
import { adminListRequest, readAdminListView } from '@/lib/admin/list-view';
import { AdminStudentsClient } from './students-client';

export default async function AdminStudentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage();
  const view = readAdminListView(await searchParams);
  const result = await listAdminStudents(adminListRequest(view));
  return <AdminStudentsClient initial={{ view, rows: result.students, more: result.page.hasMore }} />;
}
