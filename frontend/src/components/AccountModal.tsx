import { useState } from 'preact/hooks';
import { apiFetch } from '../lib/api';
import QRDisplay from './QRDisplay';
import PairingFlow from './PairingFlow';

interface Props {
  onClose: () => void;
  onAdded: () => void;
}

type Step = 'label' | 'connect';
type ConnectMethod = 'qr' | 'pair';

export default function AccountModal({ onClose, onAdded }: Props) {
  const [step, setStep] = useState<Step>('label');
  const [label, setLabel] = useState('');
  const [accountId, setAccountId] = useState<number | null>(null);
  const [method, setMethod] = useState<ConnectMethod>('qr');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleCreate() {
    if (!label.trim()) return;
    setError('');
    setLoading(true);
    try {
      const account = await apiFetch<{ id: number }>(
        '/api/accounts',
        { method: 'POST', body: JSON.stringify({ phoneLabel: label }) },
      );
      setAccountId(account.id);
      setStep('connect');
    } catch (err: any) {
      setError(err.message || 'Failed to create account');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 100,
        background: 'rgba(0,0,0,0.6)',
        backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: '16px',
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div class="card" style={{ minWidth: '360px', maxWidth: '460px', width: '100%' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
          <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 600, color: 'var(--text)' }}>Add Account</h2>
          <button
            class="btn-ghost"
            style={{ padding: '4px 8px', fontSize: '16px' }}
            onClick={onClose}
          >✕</button>
        </div>

        {step === 'label' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <input
              class="input-field"
              placeholder="Account label (e.g. Sales)"
              value={label}
              onInput={(e) => setLabel((e.target as HTMLInputElement).value)}
              disabled={loading}
              onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
              autoFocus
            />
            {error && (
              <p style={{ color: 'var(--danger)', fontSize: '13px', margin: 0 }}>{error}</p>
            )}
            <button
              class="btn-primary"
              onClick={handleCreate}
              disabled={loading || !label.trim()}
              style={{ alignSelf: 'flex-end' }}
            >
              {loading ? 'Creating…' : 'Continue →'}
            </button>
          </div>
        )}

        {step === 'connect' && accountId && (
          <div>
            <div style={{ display: 'flex', gap: '6px', marginBottom: '20px' }}>
              {(['qr', 'pair'] as ConnectMethod[]).map((m) => (
                <button
                  key={m}
                  onClick={() => setMethod(m)}
                  style={{
                    padding: '6px 14px',
                    borderRadius: '100px',
                    border: '1px solid var(--border)',
                    cursor: 'pointer',
                    fontSize: '13px',
                    fontWeight: 500,
                    background: method === m ? 'var(--accent-dim)' : 'var(--surface-raised)',
                    color: method === m ? 'var(--accent)' : 'var(--text-muted)',
                    transition: 'all 0.15s',
                  }}
                >
                  {m === 'qr' ? 'QR Code' : 'Pairing Code'}
                </button>
              ))}
            </div>
            {method === 'qr' && (
              <QRDisplay accountId={accountId} onConnected={() => { onAdded(); onClose(); }} />
            )}
            {method === 'pair' && (
              <PairingFlow accountId={accountId} onConnected={() => { onAdded(); onClose(); }} />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
