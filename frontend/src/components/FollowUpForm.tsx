import { useState, useEffect } from 'preact/hooks';
import { apiFetch } from '../lib/api';
import MultiMediaUploader, { type MediaItem } from './MultiMediaUploader';
import FeatureToggle from './FeatureToggle';

interface Props {
  accountId: number;
}

export default function FollowUpForm({ accountId }: Props) {
  const [enabled, setEnabled] = useState(false);
  const [text, setText] = useState('');
  const [delayDays, setDelayDays] = useState(14);
  const [mediaItems, setMediaItems] = useState<MediaItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    apiFetch<any>(`/api/accounts/${accountId}/follow-up`).then((data) => {
      setEnabled(data.enabled);
      if (data.config) {
        setText(data.config.messageText || '');
        setDelayDays(data.config.delayDays ?? 14);
        if (data.config.mediaItemsJson?.length) setMediaItems(data.config.mediaItemsJson);
        else if (data.config.mediaUrl && data.config.mediaType) setMediaItems([{ url: data.config.mediaUrl, type: data.config.mediaType }]);
      }
    }).catch(() => {});
  }, [accountId]);

  async function toggleEnabled(v: boolean) {
    setEnabled(v);
    await apiFetch(`/api/accounts/${accountId}/follow-up/toggle`, {
      method: 'PUT',
      body: JSON.stringify({ enabled: v }),
    });
  }

  async function handleSave() {
    setSaving(true);
    setSaved(false);
    try {
      await apiFetch(`/api/accounts/${accountId}/follow-up`, {
        method: 'PUT',
        body: JSON.stringify({ messageText: text, delayDays, mediaItems: mediaItems.length > 0 ? mediaItems : null }),
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '540px' }}>
      <FeatureToggle label="Follow-Up Messages" checked={enabled} onChange={toggleEnabled} />

      <div>
        <label style={{ fontSize: '13px', color: '#999', display: 'block', marginBottom: '8px' }}>
          Follow-up after <strong style={{ color: '#fff' }}>{delayDays} days</strong> of silence
        </label>
        <input
          type="range"
          min={1}
          max={90}
          value={delayDays}
          onInput={(e) => setDelayDays(parseInt((e.target as HTMLInputElement).value, 10))}
          style={{ width: '100%', accentColor: '#0099ff' }}
        />
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#999', marginTop: '4px' }}>
          <span>1 day</span>
          <span>90 days</span>
        </div>
      </div>

      <textarea
        class="input-field"
        rows={4}
        placeholder="Message to send after silence period"
        value={text}
        onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
        style={{ resize: 'vertical', fontFamily: 'inherit' }}
      />

      <MultiMediaUploader items={mediaItems} onChange={setMediaItems} />

      <button
        class="btn-primary"
        onClick={handleSave}
        disabled={saving}
        style={{ alignSelf: 'flex-start' }}
      >
        {saving ? 'Saving…' : saved ? 'Saved!' : 'Save'}
      </button>
    </div>
  );
}
