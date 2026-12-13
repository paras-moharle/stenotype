'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { formatISTDateTime } from '@/lib/datetime';

type Device = { id: string; createdAt: string; lastUsedAt: string; active: boolean; browser: string | null; operatingSystem: string | null };
type Registry = { limit: number | null; devices: Device[]; nextCursor?: string; hasActiveSession?: boolean };
type Action = { action: 'limit'; limit: number | null; expectedLimit: number | null } | { action: 'remove'; deviceId: string } | { action: 'reset' };

function validRegistry(value: Registry | null): value is Registry {
  return value != null && (value.limit === null || (Number.isInteger(value.limit) && value.limit >= 1 && value.limit <= 10))
    && Array.isArray(value.devices) && value.devices.every(device =>
      typeof device?.id === 'string' && typeof device.active === 'boolean' &&
      Number.isFinite(Date.parse(device.createdAt)) && Number.isFinite(Date.parse(device.lastUsedAt)) &&
      [device.browser, device.operatingSystem].every(label => label == null || typeof label === 'string'));
}

export function StudentDevices({ studentId, onBindingsChanged }: {
  studentId: string;
  onBindingsChanged: (active: boolean) => void;
}) {
  const endpoint = '/api/admin/students/' + encodeURIComponent(studentId) + '/devices';
  const [registry, setRegistry] = useState<Registry | null>(null);
  const [limit, setLimit] = useState<number | null>(2);
  const [trail, setTrail] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [operation, setOperation] = useState<'page' | 'save' | null>(null);
  const pending = operation !== null;
  const active = useRef(false);

  const read = useCallback(async (signal?: AbortSignal, after?: string): Promise<Registry> => {
    const url = after ? endpoint + '?' + new URLSearchParams({ after }) : endpoint;
    const result = await fetch(url, { cache: 'no-store', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000) });
    if (!result.ok) throw new Error('Could not load devices.');
    const data = await result.json();
    if (!validRegistry(data)) throw new TypeError();
    return data;
  }, [endpoint]);

  function show(state: Registry) {
    setRegistry(state);
    setLimit(state.limit);
  }

  useEffect(() => {
    const controller = new AbortController();
    void read(controller.signal).then(state => {
      if (!controller.signal.aborted) show(state);
    }).catch(() => {
      if (!controller.signal.aborted) setError('Could not load devices. Close and reopen the section to try again.');
    });
    return () => controller.abort();
  }, [read]);

  async function page(next: string[]) {
    if (active.current) return;
    active.current = true;
    setOperation('page');
    setError('');
    setStatus('');
    try {
      show(await read(undefined, next.at(-1)));
      setTrail(next);
    } catch {
      setError('Could not load this page of devices. Retry or reopen the section.');
    } finally {
      active.current = false;
      setOperation(null);
    }
  }

  async function update(action: Action) {
    if (active.current) return;
    active.current = true;
    setOperation('save');
    setStatus('');
    setError('');
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action), signal: AbortSignal.timeout(20_000),
      });
      if (response.status >= 500) throw new Error();
      const data = await response.json();
      if (response.ok && (!validRegistry(data) ||
          (action.action !== 'limit' && typeof data.hasActiveSession !== 'boolean'))) throw new TypeError();
      if (!response.ok) {
        setError(typeof data?.error === 'string' ? data.error : 'Device settings could not be saved.');
        if (response.status === 404 || response.status === 409) {
          show(await read());
          setTrail([]);
        }
        return;
      }
      const next = data as Registry;
      setRegistry(next);
      setTrail([]);
      setLimit(next.limit);
      if (action.action !== 'limit') onBindingsChanged(Boolean(next.hasActiveSession));
      setStatus(action.action === 'limit' ? 'Device limit saved.' : action.action === 'remove' ? 'Device removed.' : 'Device registrations reset.');
    } catch {
      setError('Could not confirm the change. Review the current device settings before trying again.');
      setRegistry(null);
      try {
        const current = await read();
        show(current);
        setTrail([]);
        // GET only reports activity on the returned page. Absence on a partial
        // page cannot prove that the student has no session.
        const hasActive = current.devices.some(device => device.active);
        if (hasActive || !current.nextCursor) onBindingsChanged(hasActive);
      } catch {
        setError('Device state unavailable. Reopen this section to refresh before making another change.');
      }
    } finally {
      active.current = false;
      setOperation(null);
    }
  }

  return <section className="space-y-3 rounded-xl border border-border p-3" aria-label="Device settings">
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {pending || status ? <p role="status" className="text-sm">{operation === 'page' ? 'Loading devices…' : operation === 'save' ? 'Saving device settings…' : status}</p> : null}
    {!registry && !error && <p role="status">Loading devices…</p>}
    {registry && <>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block"><span className="field-label">Registered device limit</span>
          <input type="number" className="field w-24" disabled={pending || limit === null} value={limit || ''} min={1} max={10} onChange={event => setLimit(Number(event.target.value))} />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={limit === null} disabled={pending} onChange={event => setLimit(event.target.checked ? null : registry.limit ?? 2)} />
          Unlimited
        </label>
        <Button type="button" variant="outline" disabled={pending || limit === registry.limit || (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 10))}
          onClick={() => void update({ action: 'limit', limit, expectedLimit: registry.limit })}>Save device limit</Button>
      </div>
      {registry.devices.length === 0 ? <p className="text-sm text-muted-foreground">No registered devices.</p> :
        <ul className="space-y-2">
          {registry.devices.map(device => <li key={device.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
            <div className="text-sm">
              <p>{device.browser ?? 'Unknown browser'} · {device.operatingSystem ?? 'Unknown OS'}</p>
              <p className="text-muted-foreground">{device.id.slice(0, 8)}{device.active ? ' · Signed in' : ''}</p>
              <p className="text-muted-foreground">Registered {formatISTDateTime(device.createdAt)}</p>
              <p className="text-muted-foreground">Last sign-in {formatISTDateTime(device.lastUsedAt)}</p>
            </div>
            <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => {
              if (window.confirm('Remove this registered browser and revoke its session?')) void update({ action: 'remove', deviceId: device.id });
            }}>Remove</Button>
          </li>)}
        </ul>}
      {(trail.length > 0 || registry.nextCursor) && <div className="flex gap-2">
        <Button type="button" size="sm" variant="outline" disabled={pending || !trail.length}
          onClick={() => void page(trail.slice(0, -1))}>Previous devices</Button>
        {registry.nextCursor && <Button type="button" size="sm" variant="outline" disabled={pending}
          onClick={() => registry.nextCursor && void page([...trail, registry.nextCursor])}>Next devices</Button>}
      </div>}
      {(registry.devices.length > 0 || trail.length > 0) && <Button type="button" variant="destructive" disabled={pending} onClick={() => {
        if (window.confirm('Reset all registered browsers and revoke their sessions?')) void update({ action: 'reset' });
      }}>Reset devices</Button>}
    </>}
  </section>;
}
