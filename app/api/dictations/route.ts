import { loadDictationPractice } from '@/lib/load-dictation-practice';
import { requireStudent } from '@/lib/api-guard';
import { db } from '@/lib/db';
import { parsePageNumber } from '@/lib/pagination';
import { catalogCategories, catalogFields, validDictationId } from '@/lib/dictation-catalog';

export async function GET(request: Request) {
  const gate = await requireStudent();
  if (!gate.ok) return gate.response;

  // The transcript stays server-side. The signed ticket pins the revision.
  const search = new URL(request.url).searchParams;
  const id = search.get('id');
  const query = search.get('q');
  if (id === null && query !== null) {
    const q = query.trim().slice(0, 120);
    const category = catalogCategories.find(value => value === q.toUpperCase());
    const page = parsePageNumber(search.get('page') ?? undefined);
    const size = 20;
    const rows = await db.dictation.findMany({
      where: {
        status: 'PUBLISHED',
        ...(q && { OR: [{ title: { contains: q, mode: 'insensitive' } }, ...(category ? [{ category }] : [])] }),
      },
      select: catalogFields,
      orderBy: [{ publishedAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
      take: size + 1,
      skip: (page - 1) * size,
    });
    return Response.json({ items: rows.slice(0, size), hasMore: rows.length > size },
      { headers: { 'Cache-Control': 'private, no-store' } });
  }
  if (!id || !validDictationId(id)) {
    return Response.json({ error: 'Select a dictation from the library.' }, { status: 400 });
  }
  const practice = await loadDictationPractice(id, gate.profileId);
  if (!practice) return Response.json({ error: 'Dictation is unavailable.' }, { status: 404 });
  return Response.json(practice, { headers: { 'Cache-Control': 'private, no-store' } });
}
