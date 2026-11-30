import { loadDictationPractice } from '@/lib/load-dictation-practice';
import { requireStudent } from '@/lib/api-guard';
import { validDictationId } from '@/lib/dictation-catalog';

export async function GET(request: Request) {
  const gate = await requireStudent();
  if (!gate.ok) return gate.response;

  // The transcript stays server-side. The signed ticket pins the revision.
  const id = new URL(request.url).searchParams.get('id');
  if (!id || !validDictationId(id)) {
    return Response.json({ error: 'Select a dictation from the library.' }, { status: 400 });
  }
  const practice = await loadDictationPractice(id, gate.profileId);
  if (!practice) return Response.json({ error: 'Dictation is unavailable.' }, { status: 404 });
  return Response.json(practice, { headers: { 'Cache-Control': 'private, no-store' } });
}
