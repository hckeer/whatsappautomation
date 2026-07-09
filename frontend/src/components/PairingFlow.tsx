import { useState } from 'preact/hooks';
import { apiFetch } from '../lib/api';

interface Props {
  accountId: number;
  onConnected: () => void;
}

export default function PairingFlow({ accountId, onConnected }: Props) {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleRequest() {
    if (!phone.trim()) return;
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ code: string }>(
        `/api/accounts/${accountId}/pair`,
        { method: 'POST', body: JSON.stringify({ phone }) },
      );
      setCode(res.code);
      // Poll status until connected
      pollStatus();
    } catch (err: any) {
      setError(err.message || 'Failed to get pairing code');
    } finally {
      setLoading(false);
    }
  }

  function pollStatus() {
    const interval = setInterval(async () => {
      try {
        const status = await apiFetch<{ status: string }>(`/api/accounts/${accountId}/status`);
        if (status.status === 'connected') {
          clearInterval(interval);
          onConnected();
        }
      } catch {
        // keep polling
      }
    }, 2000);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', minWidth: '280px' }}>
      <input
        class="input-field"
        type="tel"
        placeholder="Phone number (e.g. 919876543210)"
        value={phone}
        onInput={(e) => setPhone((e.target as HTMLInputElement).value)}
        disabled={loading || !!code}
      />

      {!code && (
        <button class="btn-primary" onClick={handleRequest} disabled={loading || !phone.trim()}>
          {loading ? 'Getting code…' : 'Get Pairing Code'}
        </button>
      )}

      {code && (
        <div style={{ textAlign: 'center' }}>
          <p style={{ color: '#999', fontSize: '13px', margin: '0 0 8px' }}>
            Enter this code in WhatsApp → Linked Devices
          </p>
          <span style={{
            fontFamily: 'monospace',
            fontSize: '28px',
            fontWeight: 700,
            letterSpacing: '4px',
            color: '#fff',
          }}>
            {code}
          </span>
          <p style={{ color: '#999', fontSize: '13px', margin: '12px 0 0' }}>Waiting for connection…</p>
        </div>
      )}

      {error && <p style={{ color: '#ef4444', fontSize: '14px' }}>{error}</p>}
    </div>
  );
}
