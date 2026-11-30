'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';

export function DeleteResult({ id, revision, student, dictation }: {
  id: string; revision: string; student: string; dictation: string;
}) {
  const router = useRouter();
  const inFlight = useRef(false);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [needsReview, setNeedsReview] = useState(false);

  async function remove() {
    if (inFlight.current || needsReview) return;
    inFlight.current = true;
    setPending(true);
    setMessage('');
    try {
      const response = await fetch(`/api/admin/results/${encodeURIComponent(id)}`, {
        method: 'DELETE', headers: { 'If-Match': `"${revision}"` }, signal: AbortSignal.timeout(30_000),
      });
      if (response.ok) {
        setMessage('Result deleted.');
        setNeedsReview(true);
        router.refresh();
        return;
      }
      const payload = await response.json().catch(() => null);
      setMessage(payload?.error ?? 'Deletion could not be confirmed. Check the results list.');
      setNeedsReview(true);
    } catch {
      setNeedsReview(true);
      setMessage('The connection ended before deletion could be confirmed. Check the results list.');
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return <>
    <Button variant="outline" size="sm" onClick={() => setOpen(true)}>Delete result</Button>
    {open && <Modal title="Delete saved result" onClose={() => { if (!inFlight.current && !needsReview) setOpen(false); }}>
      <div className="space-y-4 p-5">
        <h2 className="text-lg font-semibold">Delete saved result?</h2>
        <p>Permanently delete the saved result for <strong>{student}</strong> on <strong>{dictation}</strong>? It will disappear from student and admin results. The dictation and shared transcript are preserved. The student can save a result from a new practice.</p>
        <p role="status" className="empty:hidden">{message || (pending ? 'Deleting result…' : '')}</p>
        <div className="flex flex-wrap justify-end gap-2">
          {needsReview ? <Button variant="outline" onClick={() => { setOpen(false); router.refresh(); }}>Check results list</Button> : <>
            <Button variant="outline" disabled={pending} onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="destructive" disabled={pending} onClick={() => void remove()}>{pending ? 'Deleting…' : 'Delete result'}</Button>
          </>}
        </div>
      </div>
    </Modal>}
  </>;
}
