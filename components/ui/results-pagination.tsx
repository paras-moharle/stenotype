import { WorkspaceLink } from './workspace-link';
import { Button } from './button';

export function ResultsPagination({ path, page, hasMore, filters, label = 'Results pages' }: { path: string; page: number; hasMore: boolean; filters?: Record<string, string>; label?: string }) {
  const cleanFilters = Object.fromEntries(Object.entries(filters ?? {}).filter(([, value]) => value !== ''));
  const link = (next: number) => `${path}?${new URLSearchParams({ ...cleanFilters, page: String(next) })}`;
  if (page === 1 && !hasMore) return null;
  return (
    <nav aria-label={label} className="flex flex-wrap items-center gap-3 text-sm">
      {page > 1 && <Button asChild variant="outline"><WorkspaceLink href={link(page - 1)}>Previous</WorkspaceLink></Button>}
      <span className="tabular-nums text-muted-foreground">Page {page}</span>
      {hasMore && page < 1_000 && <Button asChild variant="outline"><WorkspaceLink href={link(page + 1)}>Next</WorkspaceLink></Button>}
    </nav>
  );
}
