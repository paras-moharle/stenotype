import { requireAdminPage } from '@/lib/admin/require-admin';
import { AdminShell } from '@/components/admin/admin-shell';
import { AuthProvider } from '@/lib/auth-provider';
import { SESSION_RENEWAL_SECONDS } from '@/lib/auth-config';

/**
 * Server-side session + role gate (Better Auth). Runs on every
 * request, so a revoked or banned session is caught immediately —
 * no stale cached client state. proxy.ts is the first (presence)
 * gate; this is the authoritative one.
 *
 * See app/student/layout.tsx for why denied sessions go to
 * /login?denied=1 instead of /login.
 */
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const current = await requireAdminPage();

  return (
    <AuthProvider
      key={current.id}
      initialSessionId={current.session.session.id}
      renewSessionAt={current.session.session.updatedAt.getTime() + SESSION_RENEWAL_SECONDS * 1000}
      initialUser={{
        id: current.id,
        name: current.name,
        email: current.email,
        role: 'admin',
      }}
    >
      <div className="flex min-h-screen flex-col">
        <AdminShell>{children}</AdminShell>
      </div>
    </AuthProvider>
  );
}
