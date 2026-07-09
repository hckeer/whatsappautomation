import { useState, useEffect, useRef } from 'preact/hooks';
import type { BulkContact } from '../lib/types';
import { apiFetch } from '../lib/api';

interface Props {
  accountId: number;
}

const STATUS_BADGE: Record<string, string> = {
  pending: 'badge-pending',
  sent:    'badge-on',
  failed:  'badge-off',
  sending: 'badge-pending',
};

export default function ContactTable({ accountId }: Props) {
  const [contacts, setContacts] = useState<BulkContact[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function load(cursor?: string) {
    setLoading(true);
    try {
      const url = cursor
        ? `/api/accounts/${accountId}/contacts?cursor=${cursor}&limit=50`
        : `/api/accounts/${accountId}/contacts?limit=50`;
      const data = await apiFetch<{ items: BulkContact[]; nextCursor: string | null }>(url);
      setContacts((prev) => cursor ? [...prev, ...data.items] : data.items);
      setNextCursor(data.nextCursor);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, [accountId]);

  async function handleDelete(id: number) {
    if (!confirm('Remove this contact?')) return;
    await apiFetch(`/api/accounts/${accountId}/contacts/${id}`, { method: 'DELETE' });
    setContacts((prev) => prev.filter((c) => c.id !== id));
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
        <span style={{ fontSize: '14px', color: '#999' }}>{contacts.length} contacts loaded</span>
        <button class="btn-secondary" style={{ fontSize: '13px', padding: '6px 12px' }} onClick={() => load()}>
          Refresh
        </button>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
          <thead>
            <tr style={{ color: '#999', textAlign: 'left' }}>
              <th style={{ padding: '8px 12px', borderBottom: '1px solid #1a1a1a' }}>Phone</th>
              <th style={{ padding: '8px 12px', borderBottom: '1px solid #1a1a1a' }}>Name</th>
              <th style={{ padding: '8px 12px', borderBottom: '1px solid #1a1a1a' }}>Status</th>
              <th style={{ padding: '8px 12px', borderBottom: '1px solid #1a1a1a' }}></th>
            </tr>
          </thead>
          <tbody>
            {contacts.map((c) => (
              <tr key={c.id}>
                <td style={{ padding: '10px 12px', color: '#fff', fontFamily: 'monospace' }}>{c.phoneNumber}</td>
                <td style={{ padding: '10px 12px', color: '#999' }}>{c.name || '—'}</td>
                <td style={{ padding: '10px 12px' }}>
                  <span class={STATUS_BADGE[c.status] || 'badge-off'}>{c.status}</span>
                </td>
                <td style={{ padding: '10px 12px' }}>
                  <button
                    onClick={() => handleDelete(c.id)}
                    style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', fontSize: '13px' }}
                  >
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {nextCursor && (
        <button
          class="btn-secondary"
          onClick={() => load(nextCursor)}
          disabled={loading}
          style={{ marginTop: '16px', width: '100%' }}
        >
          {loading ? 'Loading…' : 'Load More'}
        </button>
      )}

      {!loading && contacts.length === 0 && (
        <p style={{ color: '#999', textAlign: 'center', padding: '24px' }}>
          No contacts yet. Import a CSV file to get started.
        </p>
      )}
    </div>
  );
}
