import { checkAdminAtCommit } from '@/lib/admin/authorized-mutation';
import { timeAdminMutation } from '@/lib/admin/mutation-timing';
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/admin/require-admin';

/**
 * POST /api/admin/users/[id]/revoke-sessions
 *
 * Admin-only: revoke all sessions for a user (force re-login).
 */
async function postRoute(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const gate = await requireAdmin(request);
  if (!gate.ok) return gate.response;

  const { id } = await params;

  const result = await db.$transaction(async tx => {
    // Serialize with account changes and order locks when two admins revoke
    // each other's sessions. Self-revocation is authorized before deletion.
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "user" WHERE id IN (${id}, ${gate.userId}) ORDER BY id FOR UPDATE
    `;
    await checkAdminAtCommit(tx, gate);
    if (!locked.some(row => row.id === id)) return null;
    return tx.session.deleteMany({ where: { userId: id } });
  });

  if (!result) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 });
  }

  return NextResponse.json({
    revoked: result.count,
    message: `Revoked ${result.count} session(s)`,
  });
}


export const POST = timeAdminMutation('student.revoke', postRoute);
