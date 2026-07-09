import { useState, useEffect } from 'preact/hooks';
import type { KeywordRule } from '../lib/types';
import { apiFetch } from '../lib/api';
import FeatureToggle from './FeatureToggle';
import MultiMediaUploader, { type MediaItem } from './MultiMediaUploader';

interface Props {
  accountId: number;
}

export default function KeywordTable({ accountId }: Props) {
  const [rules, setRules] = useState<KeywordRule[]>([]);
  const [keywordOn, setKeywordOn] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newKw, setNewKw] = useState('');
  const [newMatch, setNewMatch] = useState<'exact' | 'contains'>('exact');
  const [newText, setNewText] = useState('');
  const [newMedia, setNewMedia] = useState<MediaItem[]>([]);

  async function load() {
    const [r, features] = await Promise.all([
      apiFetch<KeywordRule[]>(`/api/accounts/${accountId}/keywords`),
      apiFetch<any[]>(`/api/accounts/${accountId}/features`),
    ]);
    setRules(r);
    const f = features.find((f: any) => f.featureKey === 'keyword_reply');
    if (f) setKeywordOn(f.enabled);
  }

  useEffect(() => { load(); }, [accountId]);

  async function toggleKeyword(v: boolean) {
    setKeywordOn(v);
    await apiFetch(`/api/accounts/${accountId}/features/keyword_reply`, {
      method: 'PUT',
      body: JSON.stringify({ enabled: v }),
    });
  }

  async function handleAdd() {
    if (!newKw.trim()) return;
    await apiFetch(`/api/accounts/${accountId}/keywords`, {
      method: 'POST',
      body: JSON.stringify({
        triggerKeyword: newKw,
        matchType: newMatch,
        replyText: newText || undefined,
        mediaItems: newMedia.length > 0 ? newMedia : null,
      }),
    });
    setAdding(false);
    setNewKw(''); setNewText(''); setNewMedia([]);
    load();
  }

  async function handleDelete(id: number) {
    if (!confirm('Delete this keyword rule?')) return;
    await apiFetch(`/api/accounts/${accountId}/keywords/${id}`, { method: 'DELETE' });
    load();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <FeatureToggle label="Keyword Replies" checked={keywordOn} onChange={toggleKeyword} />

      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
          <thead>
            <tr style={{ color: '#999', textAlign: 'left' }}>
              <th style={{ padding: '8px 12px', borderBottom: '1px solid #1a1a1a' }}>Keyword</th>
              <th style={{ padding: '8px 12px', borderBottom: '1px solid #1a1a1a' }}>Match</th>
              <th style={{ padding: '8px 12px', borderBottom: '1px solid #1a1a1a' }}>Reply</th>
              <th style={{ padding: '8px 12px', borderBottom: '1px solid #1a1a1a' }}></th>
            </tr>
          </thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.id}>
                <td style={{ padding: '10px 12px', color: '#fff' }}>{r.triggerKeyword}</td>
                <td style={{ padding: '10px 12px', color: '#999' }}>{r.matchType}</td>
                <td style={{ padding: '10px 12px', color: '#999', maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {r.replyText || ''}
                  {(r as any).mediaItemsJson?.length > 0 && (
                    <span style={{ marginLeft: r.replyText ? '6px' : 0, color: '#555', fontSize: '12px' }}>
                      +{(r as any).mediaItemsJson.length} media
                    </span>
                  )}
                  {!r.replyText && !((r as any).mediaItemsJson?.length) && (r as any).mediaUrl && (
                    <span style={{ color: '#555', fontSize: '12px' }}>1 media</span>
                  )}
                </td>
                <td style={{ padding: '10px 12px' }}>
                  <button
                    onClick={() => handleDelete(r.id)}
                    style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', fontSize: '13px' }}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {adding ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <input class="input-field" style={{ width: '150px' }} placeholder="Keyword" value={newKw}
              onInput={(e) => setNewKw((e.target as HTMLInputElement).value)} />
            <select class="input-field" style={{ width: '120px' }} value={newMatch}
              onChange={(e) => setNewMatch((e.target as HTMLSelectElement).value as any)}>
              <option value="exact">Exact</option>
              <option value="contains">Contains</option>
            </select>
            <input class="input-field" style={{ flex: 1, minWidth: '180px' }} placeholder="Reply text (optional)"
              value={newText} onInput={(e) => setNewText((e.target as HTMLInputElement).value)} />
          </div>
          <MultiMediaUploader items={newMedia} onChange={setNewMedia} />
          <div style={{ display: 'flex', gap: '8px' }}>
            <button class="btn-primary" onClick={handleAdd}>Save</button>
            <button class="btn-secondary" onClick={() => { setAdding(false); setNewMedia([]); }}>Cancel</button>
          </div>
        </div>
      ) : (
        <button class="btn-secondary" onClick={() => setAdding(true)} style={{ alignSelf: 'flex-start' }}>
          + Add Keyword Rule
        </button>
      )}
    </div>
  );
}
