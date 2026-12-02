'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { withBrowserSessionLock } from '@/lib/browser-session-lock';
import { sessionIntentHeader } from '@/lib/session-intent';
import { notifySessionChanged, useAuth } from '@/lib/auth-provider';

export function ChangePassword() {
  const { sessionId } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [outcome, setOutcome] = useState<'changed' | 'unknown' | null>(null);
  const active = useRef(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionId || active.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    if (data.get('newPassword') !== data.get('confirmPassword')) {
      setError('The new passwords do not match.');
      return;
    }
    active.current = true;
    setPending(true);
    setError('');
    setOutcome(null);
    try {
      const response = await withBrowserSessionLock(() => fetch('/api/student/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [sessionIntentHeader]: sessionId },
        body: JSON.stringify({ currentPassword: data.get('currentPassword'), newPassword: data.get('newPassword') }),
        signal: AbortSignal.timeout(30_000),
      }));
      if (response.status >= 500) throw new Error('Unconfirmed password change');
      if (!response.ok) {
        setError((await response.json().catch(() => null))?.error ?? 'Could not change the password.');
        return;
      }
      setOutcome('changed');
      form.reset();
      notifySessionChanged('signed-out');
      window.location.replace('/login');
    } catch {
      setOutcome('unknown');
      form.reset();
    } finally {
      active.current = false;
      setPending(false);
    }
  }

  return <details className="panel p-5">
    <summary className="cursor-pointer font-medium">Change password</summary>
    <form onSubmit={submit} className="mt-4 max-w-md space-y-3">
      <p className="text-sm text-muted-foreground">Changing your password signs you out of all sessions.</p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <label className="block"><span className="field-label">Current password</span>
        <input className="field" name="currentPassword" type="password" autoComplete="current-password" maxLength={128} required />
      </label>
      <label className="block"><span className="field-label">New password</span>
        <input className="field" name="newPassword" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
      </label>
      <label className="block"><span className="field-label">Confirm new password</span>
        <input className="field" name="confirmPassword" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
      </label>
      {outcome === 'changed' && <p role="status">Password changed. Your previous sessions ended.</p>}
      {outcome === 'unknown' && <p role="alert">The password change could not be confirmed. Check which password works before trying again.</p>}
      {outcome && <a href="/login" target="_blank" rel="noopener noreferrer" className="block text-sm underline">Open sign in in a new tab</a>}
      <Button disabled={pending || outcome === 'changed'}>{pending ? 'Changing password…' : 'Change password'}</Button>
    </form>
  </details>;
}
