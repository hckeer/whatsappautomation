import { useState, useEffect } from 'preact/hooks';
import { apiFetch } from '../lib/api';
import type { Account } from '../lib/types';
import StatsGrid from './StatsGrid';
import FeatureCards from './FeatureCards';

export default function DashboardOverview() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [selected, setSelected] = useState<Account | null>(null);
  const [overview, setOverview] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      apiFetch<Account[]>('/api/accounts'),
      apiFetch<any>('/api/accounts/overview'),
    ]).then(([accs, ov]) => {
      setAccounts(accs);
      setOverview(ov);
      if (accs.length > 0) setSelected(accs[0]);
    }).catch(() => {}).finally(() => setLoading(false));
  }, []);

  if (loading) return <p style={{ color: 'var(--text-muted)' }}>Loading…</p>;

  if (accounts.length === 0) {
    return (
      <div>
        <h1 style={{ margin: '0 0 24px', fontSize: '26px', fontWeight: 700, letterSpacing: '-0.8px', color: 'var(--text)' }}>
          Dashboard
        </h1>
        <div class="card" style={{ textAlign: 'center', padding: '48px' }}>
          <p style={{ color: 'var(--text-muted)', fontSize: '15px', margin: '0 0 16px' }}>
            No accounts connected yet.
          </p>
          <a href="/dashboard/accounts" class="btn-primary" style={{ textDecoration: 'none' }}>
            Add Your First Account
          </a>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '28px' }}>
        <h1 style={{ margin: 0, fontSize: '26px', fontWeight: 700, letterSpacing: '-0.8px', color: 'var(--text)' }}>
          Dashboard
        </h1>
        {overview && (
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <span class="badge-on">
              {overview.connected_accounts}/{overview.total_accounts} connected
            </span>
            {overview.total_queue_depth > 0 && (
              <span class="badge-pending">{overview.total_queue_depth} queued</span>
            )}
          </div>
        )}
      </div>

      {/* Account tabs */}
      {accounts.length > 1 && (
        <div style={{ display: 'flex', gap: '6px', marginBottom: '24px', flexWrap: 'wrap' }}>
          {accounts.map((a) => (
            <button
              key={a.id}
              onClick={() => setSelected(a)}
              style={{
                padding: '6px 14px',
                borderRadius: '100px',
                border: '1px solid var(--border)',
                cursor: 'pointer',
                fontSize: '13px',
                fontWeight: 500,
                background: selected?.id === a.id ? 'var(--accent-dim)' : 'var(--surface-raised)',
                color: selected?.id === a.id ? 'var(--accent)' : 'var(--text-muted)',
                transition: 'all 0.15s',
              }}
            >
              {a.phoneLabel}
            </button>
          ))}
        </div>
      )}

      {selected && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '36px' }}>
          <section>
            <p class="section-label">This Account · Today</p>
            <StatsGrid accountId={selected.id} />
          </section>
          <section>
            <p class="section-label">Features</p>
            <FeatureCards account={selected} />
          </section>
        </div>
      )}
    </div>
  );
}
