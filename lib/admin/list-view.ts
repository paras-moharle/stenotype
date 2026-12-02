import { ADMIN_PAGE_SIZE, parsePageNumber } from '@/lib/pagination';

type SearchParams = Record<string, string | string[] | undefined>;

export function readAdminListView(params: SearchParams | Pick<URLSearchParams, 'get'>) {
  const first = (name: string) => {
    if (typeof params.get === 'function') return params.get(name) ?? undefined;
    const value = (params as SearchParams)[name];
    return Array.isArray(value) ? value[0] : value;
  };
  return {
    query: (first('q') ?? '').trim().slice(0, 200),
    status: first('status') ?? '',
    category: first('category') ?? '',
    page: Math.min(400, parsePageNumber(first('page'))),
  };
}

export function adminListRequest(view: ReturnType<typeof readAdminListView>) {
  return new URLSearchParams({
    q: view.query, status: view.status, category: view.category,
    limit: String(ADMIN_PAGE_SIZE), offset: String((view.page - 1) * ADMIN_PAGE_SIZE),
  });
}
