import { ADMIN_PAGE_SIZE, parsePageNumber } from '@/lib/pagination';

type SearchParams = Record<string, string | string[] | undefined>;

export function readAdminListView(params: SearchParams) {
  return {
    query: typeof params.q === 'string' ? params.q.trim().slice(0, 200) : '',
    status: typeof params.status === 'string' ? params.status : '',
    category: typeof params.category === 'string' ? params.category : '',
    page: Math.min(400, parsePageNumber(params.page)),
  };
}

export function adminListRequest(view: ReturnType<typeof readAdminListView>) {
  return new URLSearchParams({
    q: view.query, status: view.status, category: view.category,
    limit: String(ADMIN_PAGE_SIZE), offset: String((view.page - 1) * ADMIN_PAGE_SIZE),
  });
}
