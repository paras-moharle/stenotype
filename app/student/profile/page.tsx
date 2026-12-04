import { ChangePassword } from '@/components/student/change-password';
import { StudentHeader } from '@/components/student/student-header';
import { Mail, User as UserIcon, Shield } from 'lucide-react';
import { requireStudentPage } from '@/lib/student-session';

export default async function StudentProfilePage() {
  const { user } = await requireStudentPage();
  const initials = user?.name
    ?.split(' ')
    .map((n) => n[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <div className="space-y-10">
      <StudentHeader
        title="My profile"
        description="Your account information."
      />

      <div className="panel card-sheen p-6">
        <div className="flex items-start gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-soft text-2xl font-bold text-brand shadow-lg ">
            {initials || <UserIcon className="h-6 w-6" />}
          </div>
          <div>
            <h2 className="text-xl font-semibold text-foreground">
              {user?.name || 'Student'}
            </h2>
            <p className="text-sm text-muted-foreground">Student</p>
          </div>
        </div>
        <dl className="mt-6 grid gap-3 sm:grid-cols-2">
          <Row icon={Mail} label="Email" value={user?.email || '—'} />
          <Row icon={Shield} label="Role" value="Student" />
        </dl>
      </div>

      <ChangePassword />
    </div>
  );
}

function Row({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
}) {
  return (
    <div className="relative min-w-0 pl-7">
      <dt className="text-xs text-muted-foreground">
        <Icon aria-hidden="true" className="absolute left-0 top-1/2 h-4 w-4 -translate-y-1/2" />
        {label}
      </dt>
      <dd className="wrap-anywhere text-sm font-medium">{value}</dd>
    </div>
  );
}
