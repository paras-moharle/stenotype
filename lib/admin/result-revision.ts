import { createHash } from 'node:crypto';

export function resultRevision(result: { id: string; createdAt: Date; submissionKey: string | null }) {
  return createHash('sha256').update(JSON.stringify([result.id, result.createdAt.toISOString(), result.submissionKey])).digest('hex');
}
