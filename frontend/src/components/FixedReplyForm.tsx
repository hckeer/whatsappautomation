import { useState, useEffect } from 'preact/hooks';
import { apiFetch } from '../lib/api';
import MultiMediaUploader, { type MediaItem } from './MultiMediaUploader';
import FeatureToggle from './FeatureToggle';

interface Props {
  accountId: number;
}

export default function FixedReplyForm({ accountId }: Props) {
  const [text, setText] = useState('');
  const [mediaItems, setMediaItems] = useState<MediaItem[]>([]);
  const [autoReplyOn, setAutoReplyOn] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    Promise.all([
      apiFetch<any>(`/api/accounts/${accountId}/auto-reply/fixed`),
      apiFetch<any[]>(`/api/accounts/${accountId}/features`),
    ]).then(([fixed, features]) => {
      if (fixed.replyText) setText(fixed.replyText);
      if (fixed.mediaItemsJson?.length) setMediaItems(fixed.mediaItemsJson);
      else if (fixed.mediaUrl && fixed.mediaType) setMediaItems([{ url: fixed.mediaUrl, type: fixed.mediaType }]);
      const f = features.find((f: any) => f.featureKey === 'auto_reply');
      if (f) setAutoReplyOn(f.enabled);
    }).catch(() => {});
  }, [accountId]);

  async function toggleAutoReply(v: boolean) {
    setAutoReplyOn(v);
    await apiFetch(`/api/accounts/${accountId}/features/auto_reply`, {
      method: 'PUT',
      body: JSON.stringify({ enabled: v }),
    });
  }

  async function handleSave() {
    setSaving(true);
    setSaved(false);
    try {
      await apiFetch(`/api/accounts/${accountId}/auto-reply/fixed`, {
        method: 'PUT',
        body: JSON.stringify({ replyText: text, mediaItems: mediaItems.length > 0 ? mediaItems : null }),
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <FeatureToggle label="Auto-Reply" checked={autoReplyOn} onChange={toggleAutoReply} />

      <textarea
        class="input-field"
        rows={4}
        placeholder="Fixed reply text (sent on first contact)"
        value={text}
        onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
        style={{ resize: 'vertical', fontFamily: 'inherit' }}
      />

      <MultiMediaUploader items={mediaItems} onChange={setMediaItems} />

      <button class="btn-primary" onClick={handleSave} disabled={saving} style={{ alignSelf: 'flex-start' }}>
        {saving ? 'Saving…' : saved ? 'Saved!' : 'Save'}
      </button>
    </div>
  );
}
