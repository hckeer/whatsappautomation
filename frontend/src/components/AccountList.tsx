import { useState, useEffect } from 'preact/hooks';
import type { Account } from '../lib/types';
import { apiFetch } from '../lib/api';
import AccountModal from './AccountModal';

export default function AccountList() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    try {
      const data = await apiFetch<Account[]>('/api/accounts');
      setAccounts(data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  async function handleDisconnect(id: number) {
    if (!confirm('Disconnect this account?')) return;
    await apiFetch(`/api/accounts/${id}`, { method: 'DELETE' }).catch(() => {});
    load();
  }

  async function handleDelete(id: number, label: string) {
    if (!confirm(`Permanently delete "${label}"?\n\nThis removes all contacts, messages, and session data. This cannot be undone.`)) return;
    await apiFetch(`/api/accounts/${id}/purge`, { method: 'DELETE' }).catch(() => {});
    load();
  }

  const statusColors: Record<string, string> = {
    connected: 'var(--wa-green)',
    pending:   '#ff7a3d',
    disconnected: 'var(--text-muted)',
    banned:    'var(--danger)',
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
        <h1 style={{ margin: 0, fontSize: '26px', fontWeight: 700, letterSpacing: '-0.8px', color: 'var(--text)' }}>
          Accounts
        </h1>
        <button class="btn-primary" onClick={() => setShowModal(true)}>+ Add Account</button>
      </div>

      {loading && <p style={{ color: 'var(--text-muted)' }}>Loading…</p>}
      {error && <p style={{ color: 'var(--danger)', fontSize: '14px' }}>{error}</p>}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {accounts.map((a) => (
          <div key={a.id} class="card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span class={`status-dot ${a.status}`} />
              <div>
                <p style={{ margin: '0 0 2px', fontWeight: 500, fontSize: '15px', color: 'var(--text)' }}>
                  {a.phoneLabel}
                </p>
                <span style={{
                  fontSize: '12px',
                  color: statusColors[a.status] || 'var(--text-muted)',
                  fontWeight: 500,
                }}>
                  {a.status.charAt(0).toUpperCase() + a.status.slice(1)}
                </span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
              <a
                href={`/dashboard/auto-reply/${a.id}`}
                class="btn-secondary"
                style={{ fontSize: '13px', padding: '6px 14px', textDecoration: 'none' }}
              >
                Configure
              </a>
              <button
                class="btn-secondary"
                style={{ fontSize: '13px', padding: '6px 14px', color: 'var(--text-muted)', borderColor: 'transparent' }}
                onClick={() => handleDisconnect(a.id)}
              >
                Disconnect
              </button>
              <button
                class="btn-secondary"
                style={{ fontSize: '13px', padding: '6px 14px', color: 'var(--danger)', borderColor: 'transparent' }}
                onClick={() => handleDelete(a.id, a.phoneLabel)}
              >
                Delete
              </button>
            </div>
          </div>
        ))}

        {!loading && accounts.length === 0 && (
          <div class="card" style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>
            <p style={{ margin: '0 0 12px' }}>No accounts yet. Add your first WhatsApp account.</p>
            <button class="btn-primary" onClick={() => setShowModal(true)}>+ Add Account</button>
          </div>
        )}
      </div>

      {showModal && (
        <AccountModal
          onClose={() => setShowModal(false)}
          onAdded={() => { setShowModal(false); load(); }}
        />
      )}
    </div>
  );
}
