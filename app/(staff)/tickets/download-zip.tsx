'use client';

import { useState } from 'react';
import QRCode from 'qrcode';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { Icon } from '@/app/icons';

type Data = { name: string; price: string; tickets: { id: string; number: number; name: string }[] };

const fileSlug = (name: string) => name.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') || 'tickets';
const csvCell = (v: string) => `"${v.replace(/"/g, '""')}"`;

/**
 * Builds the batch ZIP in the browser (one <code>.png per ticket + tickets.csv) with a progress bar.
 * Runs here rather than on the server because serverless hosts cut off long jobs.
 */
export function DownloadZip({ batchId, quantity, compact }: { batchId: string; quantity: number; compact?: boolean }) {
  const [done, setDone] = useState<number | null>(null);
  const [error, setError] = useState('');

  async function build() {
    setError('');
    setDone(0);
    try {
      const r = await fetch(`/tickets/${batchId}/codes`, { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status === 403 ? 'Log in as an admin to download' : `Server error ${r.status}`);
      const data: Data = await r.json();

      const files: Zippable = {};
      const csv = ['Code,Ticket number,Batch,Name,Price'];
      for (const [i, t] of data.tickets.entries()) {
        const url = await QRCode.toDataURL(t.id, { width: 600, margin: 2 });
        files[`${t.id}.png`] = [Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0)), { level: 0 }]; // PNGs are already compressed
        csv.push([t.id, String(t.number), csvCell(data.name), csvCell(t.name), csvCell(data.price)].join(','));
        if (i % 25 === 24) {
          setDone(i + 1);
          await new Promise((res) => setTimeout(res)); // let the progress bar paint
        }
      }
      files['tickets.csv'] = strToU8('﻿' + csv.join('\r\n')); // BOM + CRLF so Excel reads it right

      const blob = new Blob([zipSync(files) as BlobPart], { type: 'application/zip' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${fileSlug(data.name)}-tickets.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      setDone(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not build the ZIP');
      setDone(null);
    }
  }

  if (done !== null) {
    const pct = Math.round((done / quantity) * 100);
    return (
      <div className="zip-progress" role="status">
        <div className="progress RUNNING"><div style={{ width: `${pct}%` }} /></div>
        <small className="muted">Building ZIP… {done.toLocaleString()} / {quantity.toLocaleString()} ({pct}%). Keep this page open.</small>
      </div>
    );
  }
  return (
    <div className="zip-action">
      <button type="button" className={compact ? 'btn-light' : ''} onClick={build}><Icon name="download" size={18} />Download ZIP</button>
      {error && <small className="error">{error}</small>}
    </div>
  );
}
