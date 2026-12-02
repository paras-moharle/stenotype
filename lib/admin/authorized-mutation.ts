import { db } from '@/lib/db';
import type { Prisma } from '@/generated/prisma/client';
import type { AuthorizedAdmin } from './require-admin';

export class AdminSessionEnded extends Error {}

export async function checkAdminAtCommit(tx: Prisma.TransactionClient, actor: AuthorizedAdmin) {
  const [session] = await tx.$queryRaw<{ id: string }[]>`
    SELECT s.id
    FROM "session" s JOIN "user" u ON u.id = s."userId"
    WHERE s.id = ${actor.sessionId} AND u.id = ${actor.userId}
      AND u.role = 'admin' AND u.banned IS DISTINCT FROM true
      AND s."expiresAt" > clock_timestamp()
    FOR SHARE OF s
  `;
  if (!session) throw new AdminSessionEnded();
}

export function authorizedAdminMutation<T>(actor: AuthorizedAdmin, mutate: (tx: Prisma.TransactionClient) => Promise<T>) {
  return db.$transaction(async tx => {
    const result = await mutate(tx);
    // Check after target locks and writes. A revoked session rolls back the
    // entire operation, including audit rows. If we win the session lock,
    // deletion of the session waits for this commit.
    await checkAdminAtCommit(tx, actor);
    return result;
  });
}
