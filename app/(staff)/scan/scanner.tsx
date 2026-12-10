'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { isOk, RESULT_LABEL, type Direction, type ScanResult } from '@/lib/scan-result';
import { normalizeCode } from '@/lib/normalize';
import { Icon, type IconName } from '@/app/icons';
import * as local from './offline-db';

const RESULT: Record<ScanResult['result'], { icon: IconName; title: string; sub: string }> = {
  VALID: { icon: 'check', title: 'Valid ticket', sub: 'Let them in' },
  USED: { icon: 'alert', title: 'Already inside', sub: 'Do not admit' },
  INVALID: { icon: 'x', title: 'Invalid ticket', sub: 'Not recognised' },
  EXITED: { icon: 'logout', title: 'Exit recorded', sub: 'They can come back in' },
  NOT_INSIDE: { icon: 'alert', title: 'Not inside', sub: "This ticket isn't checked in" },
};

type Shown = ScanResult & { offline: boolean; at: Date };
type Status = { online: boolean; tickets: number; pending: number; lastSync?: string; syncing: boolean; loggedOut: boolean };

class LoggedOut extends Error {}

async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(5000), // a gate with bad wifi shouldn't hang the queue
  });
  if (r.status === 401) throw new LoggedOut();
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

/**
 * Upload queued offline scans, then pull ticket changes. Pull waits for the queue to empty so it can't undo local check-ins.
 * `full` re-downloads everything (drops deleted batches); otherwise only what changed since the last sync.
 */
async function sync(full: boolean) {
  // Oldest first: the server replays them in order, so entry → exit → re-entry lands right
  const pending = (await local.queued()).sort((a, b) => a.scannedAt.localeCompare(b.scannedAt));
  for (let i = 0; i < pending.length; i += 200) {
    const batch = pending.slice(i, i + 200);
    const { results } = await api<{ results: ScanResult[] }>('/api/scanner/scans', batch);
    await local.applyResults(results, batch.map((s) => s.scanId));
  }
  if ((await local.counts()).pending > 0) return;

  const since = full ? undefined : await local.getMeta<string>('lastSync');
  const data = await api<{ now: string; full: boolean; tickets: local.LocalTicket[] }>(
    `/api/scanner/tickets${since ? `?since=${encodeURIComponent(since)}` : ''}`,
  );
  await local.saveTickets(data.tickets, data.full);
  await local.setMeta('lastSync', data.now);
}

/** Cache this page and its scripts so the scanner opens with no connection. */
function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || process.env.NODE_ENV !== 'production') return;
  navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then((reg) => {
    const urls = performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.startsWith(`${location.origin}/_next/static/`));
    reg.active?.postMessage({ type: 'cache', urls: [location.pathname, ...urls] });
  }).catch(() => {});
}

/** Short beep: one high tone = let in, two low tones = refuse. Works where vibrate() doesn't (iPhone). */
let audio: AudioContext | undefined;
function beep(ok: boolean) {
  try {
    audio ??= new AudioContext();
    const tones = ok ? [[880, 0]] : [[220, 0], [220, 0.22]];
    for (const [freq, delay] of tones) {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.frequency.value = freq;
      o.type = 'square';
      g.gain.setValueAtTime(0.08, audio.currentTime + delay);
      g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + delay + 0.18);
      o.connect(g).connect(audio.destination);
      o.start(audio.currentTime + delay);
      o.stop(audio.currentTime + delay + 0.2);
    }
  } catch {}
}

export function Scanner() {
  const video = useRef<HTMLVideoElement>(null);
  const busy = useRef(false);
  const syncing = useRef(false);
  const [result, setResult] = useState<Shown | null>(null);
  const [flash, setFlash] = useState<Shown | null>(null); // big overlay on the camera
  const flashTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [history, setHistory] = useState<Shown[]>([]);
  const [cameraError, setCameraError] = useState('');
  const [manual, setManual] = useState('');
  const [mode, setModeState] = useState<Direction>('IN');
  const modeRef = useRef<Direction>('IN'); // read by the camera loop without restarting it
  const setMode = (m: Direction) => { modeRef.current = m; setModeState(m); localStorage.setItem('scan-mode', m); };
  useEffect(() => { if (localStorage.getItem('scan-mode') === 'OUT') setMode('OUT'); }, []);
  const [status, setStatus] = useState<Status>({ online: true, tickets: 0, pending: 0, syncing: false, loggedOut: false });

  const refreshStatus = useCallback(async (patch: Partial<Status> = {}) => {
    const c = await local.counts().catch(() => ({ tickets: 0, pending: 0 }));
    const lastSync = await local.getMeta<string>('lastSync').catch(() => undefined);
    setStatus((s) => ({ ...s, ...c, lastSync, online: navigator.onLine, ...patch }));
  }, []);

  const runSync = useCallback(async (full = false) => {
    if (syncing.current || !navigator.onLine) return refreshStatus();
    syncing.current = true;
    setStatus((s) => ({ ...s, syncing: true }));
    try {
      await sync(full);
      await refreshStatus({ loggedOut: false });
    } catch (e) {
      await refreshStatus({ loggedOut: e instanceof LoggedOut });
    } finally {
      syncing.current = false;
      setStatus((s) => ({ ...s, syncing: false }));
    }
  }, [refreshStatus]);

  const check = useCallback(async (raw: string) => {
    const code = normalizeCode(raw);
    if (busy.current || !code) return;
    busy.current = true;
    const scan = { scanId: crypto.randomUUID(), code, scannedAt: new Date().toISOString(), direction: modeRef.current };
    let shown: Shown | undefined;
    try {
      if (navigator.onLine) {
        try {
          const { results: [r] } = await api<{ results: ScanResult[] }>('/api/scanner/scans', [scan]);
          await local.applyResults([r]);
          shown = { ...r, offline: false, at: new Date() };
        } catch (e) {
          if (e instanceof LoggedOut) setStatus((s) => ({ ...s, loggedOut: true }));
          // Network failed: fall through to the offline check. Same scanId, so if the server did get it, the upload is deduplicated.
        }
      }
      shown ??= { ...(await local.checkOffline(scan)), offline: true, at: new Date() };
      setResult(shown);
      setFlash(shown);
      clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => setFlash(null), 2500);
      beep(isOk(shown.result));
      setHistory((h) => [shown!, ...h].slice(0, 8));
      navigator.vibrate?.(isOk(shown.result) ? 80 : [80, 60, 80, 60, 80]);
      refreshStatus();
    } finally {
      setTimeout(() => { busy.current = false; }, 2000); // pause so one QR isn't read repeatedly
    }
  }, [refreshStatus]);

  // Sync on load, every 15s, and as soon as the connection returns
  useEffect(() => {
    registerServiceWorker();
    runSync(true);
    const t = setInterval(() => runSync(), 15000);
    const onOnline = () => runSync();
    const onOffline = () => refreshStatus();
    addEventListener('online', onOnline);
    addEventListener('offline', onOffline);
    return () => { clearInterval(t); removeEventListener('online', onOnline); removeEventListener('offline', onOffline); };
  }, [runSync, refreshStatus]);

  // Camera loop
  useEffect(() => {
    let stream: MediaStream | undefined;
    let frame = 0;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

    const tick = () => {
      const v = video.current;
      if (v && v.readyState === v.HAVE_ENOUGH_DATA && !busy.current) {
        canvas.width = v.videoWidth;
        canvas.height = v.videoHeight;
        ctx.drawImage(v, 0, 0);
        const qr = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' });
        if (qr?.data) check(qr.data);
      }
      frame = requestAnimationFrame(tick);
    };

    if (!navigator.mediaDevices) setCameraError('The camera needs HTTPS (or localhost).');
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'environment' } })
      .then((s) => {
        stream = s;
        if (video.current) { video.current.srcObject = s; video.current.play(); }
        frame = requestAnimationFrame(tick);
      })
      .catch((e) => setCameraError(`Camera unavailable: ${e.message}`));

    return () => { cancelAnimationFrame(frame); stream?.getTracks().forEach((t) => t.stop()); };
  }, [check]);

  return (
    <>
      <div className={`sync-bar ${status.online ? 'on' : 'off'}`}>
        <span className="sync-dot" />
        <b>{status.online ? 'Online' : 'Offline'}</b>
        <span><Icon name="ticket" size={16} />{status.tickets.toLocaleString()} tickets<span className="hide-sm">&nbsp;on this device</span></span>
        {status.pending > 0 && <span className="pending"><Icon name="clock" size={16} />{status.pending} to upload</span>}
        <span className="muted">{status.syncing ? 'Syncing…' : status.lastSync ? `Synced ${new Date(status.lastSync).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Not synced yet'}</span>
        <button className="btn-light" onClick={() => runSync(true)} disabled={status.syncing || !status.online}><Icon name="refresh" size={16} />Sync</button>
      </div>
      {status.loggedOut && <p className="error card">Your session has ended. <a href="/login">Log in again</a> to upload scans and get new tickets. Offline scans are kept on this device.</p>}
      {!status.lastSync && !status.online && <p className="error card">This device hasn&apos;t downloaded the tickets yet. Connect once to scan offline.</p>}

      <div className="scan-grid">
        <div className="card">
          <div className="mode-switch" role="radiogroup" aria-label="Scan mode">
            <button type="button" role="radio" aria-checked={mode === 'IN'} className={mode === 'IN' ? 'on in' : ''} onClick={() => setMode('IN')}>
              <Icon name="door" size={18} />Entry
            </button>
            <button type="button" role="radio" aria-checked={mode === 'OUT'} className={mode === 'OUT' ? 'on out' : ''} onClick={() => setMode('OUT')}>
              <Icon name="logout" size={18} />Exit
            </button>
          </div>
          <div className={`camera mode-${mode}`}>
            <span className="mode-tag">{mode === 'IN' ? 'ENTRY' : 'EXIT'}</span>
            {flash && (
              <div className={`flash ${flash.result}`} role="status" aria-live="assertive" onClick={() => setFlash(null)}>
                <span className="result-icon"><Icon name={RESULT[flash.result].icon} size={40} /></span>
                <b>{RESULT[flash.result].title}</b>
                <span>{RESULT[flash.result].sub}</span>
                {flash.name && <small>{flash.name}</small>}
                {flash.offline && <small className="offline-tag">Checked offline</small>}
              </div>
            )}
            {cameraError ? (
              <div className="camera-off"><Icon name="camera" size={44} /><p>{cameraError}</p><small>Use manual entry below.</small></div>
            ) : (
              <>
                <video ref={video} muted playsInline />
                <div className="frame"><i /><i /><i /><i /></div>
              </>
            )}
          </div>
          <p className="muted center">Point the camera at a ticket&apos;s QR code</p>

          <form className="row" onSubmit={(e) => { e.preventDefault(); busy.current = false; check(manual); setManual(''); }}>
            <label className="grow">Or type the ticket code
              <input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="e.g. K7M3Q9X2PA" autoCapitalize="characters" autoComplete="off" />
            </label>
            <button>{mode === 'IN' ? 'Check in' : 'Check out'}</button>
          </form>
        </div>

        <div>
          <div className={`card result-card ${result?.result ?? 'IDLE'}`}>
            {result ? (
              <>
                <span className="result-icon"><Icon name={RESULT[result.result].icon} size={32} /></span>
                <h2>{RESULT[result.result].title}</h2>
                <p>{RESULT[result.result].sub}</p>
                {result.name && <b>{result.name}</b>}
                <code className="result-code">{result.code}</code>
                {result.result === 'USED' && result.usedAt && <small>First entered {new Date(result.usedAt).toLocaleString()}</small>}
                {result.offline && <span className="offline-tag">Checked offline{result.result === 'INVALID' ? ' · not on this device' : ''}</span>}
              </>
            ) : (
              <>
                <span className="result-icon"><Icon name="scan" size={32} /></span>
                <h2>Ready to scan {mode === 'IN' ? 'entries' : 'exits'}</h2>
                <p>Results appear here</p>
              </>
            )}
          </div>

          <div className="card">
            <h2>This session</h2>
            {history.length === 0 ? <p className="muted">No scans yet.</p> : (
              <ul className="history">
                {history.map((h) => (
                  <li key={h.at.getTime() + h.code}>
                    <span className={`badge ${h.result}`}>{RESULT_LABEL[h.result]}</span>
                    <span className="grow">{h.name ?? h.code}</span>
                    {h.offline && <Icon name="wifiOff" size={14} />}
                    <small className="muted">{h.at.toLocaleTimeString()}</small>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
