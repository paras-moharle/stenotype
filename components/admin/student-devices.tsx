'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { formatISTDateTime } from '@/lib/datetime';

type Device = { id: string; createdAt: string; lastUsedAt: string; active: boolean };
type Registry = { limit: number; devices: Device[] };
type Action = { action: 'limit'; limit: number; expectedLimit: number } | { action: 'remove'; deviceId: string } | { action: 'reset' };

export function StudentDevices({ studentId, onBindingsChanged }: {
  studentId: string;
  onBindingsChanged: (active: boolean) => void;
}) {
  const endpoint = '/api/admin/students/' + encodeURIComponent(studentId) + '/devices';
  const [registry, setRegistry] = useState<Registry | null>(null);
  const [limit, setLimit] = useState(2);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState(false);
  const active = useRef(false);

  const read = useCallback(async (signal?: AbortSignal) => {
    const result = await fetch(endpoint, { cache: 'no-store', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000) });
    if (!result.ok) throw new Error('Could not load devices.');
    const state: Registry = await result.json();
    if (signal?.aborted) return;
    setRegistry(state);
    setLimit(state.limit);
  }, [endpoint]);

  useEffect(() => {
    const controller = new AbortController();
    void read(controller.signal).catch(() => {
      if (!controller.signal.aborted) setError('Could not load devices. Close and reopen the section to try again.');
    });
    return () => controller.abort();
  }, [read]);

  async function update(action: Action) {
    if (active.current) return;
    active.current = true;
    setPending(true);
    setStatus('');
    setError('');
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action), signal: AbortSignal.timeout(20_000),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || 'Device settings could not be saved.');
        if (response.status === 404 || response.status === 409) await read();
        return;
      }
      const next = data as Registry;
      setRegistry(next);
      setLimit(next.limit);
      if (action.action !== 'limit') onBindingsChanged(next.devices.some(device => device.active));
      setStatus(action.action === 'limit' ? 'Device limit saved.' : action.action === 'remove' ? 'Device removed.' : 'Device registrations reset.');
    } catch {
      setError('Could not confirm the change. Review the current device settings before trying again.');
      await read().catch(() => undefined);
    } finally {
      active.current = false;
      setPending(false);
    }
  }

  return <section className="space-y-3 rounded-xl border border-border p-3" aria-label="Device settings">
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {pending || status ? <p role="status" className="text-sm">{pending ? 'Saving device settings…' : status}</p> : null}
    {!registry && !error && <p role="status">Loading devices…</p>}
    {registry && <>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block"><span className="field-label">Registered device limit</span>
          <input type="number" className="field w-24" disabled={pending} value={limit || ''} min={1} max={10} onChange={event => setLimit(Number(event.target.value))} />
        </label>
        <Button type="button" variant="outline" disabled={pending || !Number.isInteger(limit) || limit < 1 || limit > 10 || limit === registry.limit}
          onClick={() => void update({ action: 'limit', limit, expectedLimit: registry.limit })}>Save device limit</Button>
      </div>
      {registry.devices.length === 0 ? <p className="text-sm text-muted-foreground">No registered devices.</p> :
        <ul className="space-y-2">
          {registry.devices.map(device => <li key={device.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
            <div className="text-sm">
              <p>Browser {device.id.slice(0, 8)}{device.active ? ' · Signed in' : ''}</p>
              <p className="text-muted-foreground">Registered {formatISTDateTime(device.createdAt)}</p>
              <p className="text-muted-foreground">Last sign-in {formatISTDateTime(device.lastUsedAt)}</p>
            </div>
            <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => {
              if (window.confirm('Remove this registered browser and revoke its session?')) void update({ action: 'remove', deviceId: device.id });
            }}>Remove</Button>
          </li>)}
        </ul>}
      {registry.devices.length > 0 && <Button type="button" variant="destructive" disabled={pending} onClick={() => {
        if (window.confirm('Reset all registered browsers and revoke their sessions?')) void update({ action: 'reset' });
      }}>Reset devices</Button>}
    </>}
  </section>;
}
