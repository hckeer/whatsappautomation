import { useState } from 'preact/hooks';
import { apiFetch } from '../lib/api';
import QRDisplay from './QRDisplay';

interface Props {
  accountId: number;
  onImported: (count: number) => void;
}

type Since = '6m' | '1y' | '2y' | 'all';

const LABELS: Record<Since, string> = {
  '6m': 'Last 6 months',
  '1y': 'Last 1 year',
  '2y': 'Last 2 years',
  'all': 'All time',
};

export default function WAContactsImport({ accountId, onImported }: Props) {
  const [since, setSince] = useState<Since>('1y');
  const [count, setCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [needsQr, setNeedsQr] = useState(false);
  const [result, setResult] = useState<{ imported: number; skipped: number } | null>(null);
  const [error, setError] = useState('');

  async function pollCount(attempts = 12): Promise<number> {
    const qs = since !== 'all' ? `?since=${since}` : '';
    for (let i = 0; i < attempts; i++) {
      await new Promise((r) => setTimeout(r, 2500));
      const data = await apiFetch<{ count: number }>(`/api/accounts/${accountId}/wa-chats/count${qs}`);
      if (data.count > 0) return data.count;
    }
    const data = await apiFetch<{ count: number }>(`/api/accounts/${accountId}/wa-chats/count${qs}`);
    return data.count;
  }

  async function handleSync() {
    if (!confirm(
      'This will log out this WhatsApp session and ask you to scan a new QR code. Chat history only syncs on a fresh link. Continue?',
    )) return;

    setSyncing(true);
    setError('');
    setCount(null);
    setResult(null);
    setNeedsQr(false);
    try {
      await apiFetch(`/api/accounts/${accountId}/wa-chats/sync`, { method: 'POST' });
      // Brief delay so logout + session wipe finish before SSE QR stream attaches
      await new Promise((r) => setTimeout(r, 1500));
      setNeedsQr(true);
    } catch (err: any) {
      setError(err.message);
      setSyncing(false);
    }
  }

  async function handleQrConnected() {
    setNeedsQr(false);
    setError('');
    try {
      // History sync can take several seconds after "connected"
      const n = await pollCount();
      setCount(n);
      if (n === 0) {
        setError('Connected, but no chats synced yet. Wait a bit and click Check count.');
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSyncing(false);
    }
  }

  async function handleCheck() {
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const qs = since !== 'all' ? `?since=${since}` : '';
      const data = await apiFetch<{ count: number }>(`/api/accounts/${accountId}/wa-chats/count${qs}`);
      setCount(data.count);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleImport() {
    if (!confirm(`Import ${count} contacts to bulk messaging list?`)) return;
    setImporting(true);
    setError('');
    try {
      const qs = since !== 'all' ? `?since=${since}` : '';
      const data = await apiFetch<{ imported: number; skipped: number }>(
        `/api/accounts/${accountId}/wa-chats/import${qs}`,
        { method: 'POST' },
      );
      setResult(data);
      onImported(data.imported);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setImporting(false);
    }
  }

  return (
    <div>
      <p style={{ fontSize: '14px', color: '#999', marginTop: 0, marginBottom: '12px' }}>
        Import contacts from your WhatsApp chat history — no CSV export needed.
      </p>
      <div style={{ marginBottom: '20px', padding: '12px 16px', background: '#0d0d0d', borderRadius: '8px', border: '1px solid #1c1c1c' }}>
        <p style={{ fontSize: '13px', color: '#999', margin: '0 0 8px' }}>
          WhatsApp only sends chat history on a fresh link. Sync will log out this session and show a new QR to scan.
        </p>
        <button
          class="btn-secondary"
          onClick={handleSync}
          disabled={syncing || needsQr}
          style={{ fontSize: '13px' }}
        >
          {syncing && !needsQr ? 'Preparing…' : 'Sync chat history'}
        </button>

        {needsQr && (
          <div style={{ marginTop: '16px' }}>
            <p style={{ fontSize: '13px', color: '#25d366', marginBottom: '12px' }}>
              Scan this QR with WhatsApp to re-link. History will sync after connect.
            </p>
            <QRDisplay accountId={accountId} onConnected={handleQrConnected} />
          </div>
        )}
      </div>

      <div style={{ marginBottom: '16px' }}>
        <label style={{ fontSize: '13px', color: '#999', display: 'block', marginBottom: '8px' }}>
          Show contacts active in:
        </label>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {(Object.keys(LABELS) as Since[]).map((s) => (
            <button
              key={s}
              onClick={() => { setSince(s); setCount(null); setResult(null); }}
              style={{
                padding: '6px 14px',
                borderRadius: '100px',
                border: since === s ? '1px solid #25d366' : '1px solid #262626',
                background: since === s ? 'rgba(37,211,102,0.1)' : '#0d0d0d',
                color: since === s ? '#25d366' : '#999',
                cursor: 'pointer',
                fontSize: '13px',
                fontWeight: 500,
              }}
            >
              {LABELS[s]}
            </button>
          ))}
        </div>
      </div>

      {count === null ? (
        <button
          class="btn-primary"
          onClick={handleCheck}
          disabled={loading || needsQr}
          style={{ marginTop: '4px' }}
        >
          {loading ? 'Checking…' : 'Check count'}
        </button>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '4px' }}>
          <span style={{ fontSize: '14px', color: '#fff' }}>
            <strong style={{ color: '#25d366' }}>{count}</strong> contacts found
          </span>
          {count > 0 && (
            <button class="btn-primary" onClick={handleImport} disabled={importing}>
              {importing ? 'Importing…' : 'Import to bulk list'}
            </button>
          )}
          <button
            onClick={() => { setCount(null); setResult(null); }}
            style={{ background: 'none', border: 'none', color: '#666', cursor: 'pointer', fontSize: '13px' }}
          >
            Reset
          </button>
        </div>
      )}

      {result && (
        <p style={{ fontSize: '14px', color: '#22c55e', marginTop: '12px' }}>
          ✓ Imported {result.imported} contacts ({result.skipped} already existed)
        </p>
      )}

      {error && (
        <p style={{ fontSize: '14px', color: '#ef4444', marginTop: '12px' }}>{error}</p>
      )}

      <p style={{ fontSize: '12px', color: '#555', marginTop: '20px' }}>
        Only individual chats are included — group chats are excluded. After a successful sync, new chats keep updating automatically.
      </p>
    </div>
  );
}
