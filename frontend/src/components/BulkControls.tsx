import { useState, useEffect } from 'preact/hooks';
import { apiFetch } from '../lib/api';
import FeatureToggle from './FeatureToggle';
import MultiMediaUploader, { type MediaItem } from './MultiMediaUploader';

interface Props {
  accountId: number;
}

export default function BulkControls({ accountId }: Props) {
  const [enabled, setEnabled] = useState(false);
  const [dailyLimit, setDailyLimit] = useState(30);
  const [messageText, setMessageText] = useState('');
  const [mediaItems, setMediaItems] = useState<MediaItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    apiFetch<any>(`/api/accounts/${accountId}/bulk-config`).then((data) => {
      setEnabled(data.enabled);
      const cfg = data.configJson || {};
      setDailyLimit(cfg.daily_limit || 30);
      setMessageText(cfg.message_text || '');
      if (cfg.media_items?.length) setMediaItems(cfg.media_items);
      else if (cfg.media_url && cfg.media_type) setMediaItems([{ url: cfg.media_url, type: cfg.media_type }]);
    }).catch(() => {});
  }, [accountId]);

  async function toggleBulk(v: boolean) {
    setEnabled(v);
    await apiFetch(`/api/accounts/${accountId}/bulk-toggle`, {
      method: 'PUT',
      body: JSON.stringify({ enabled: v }),
    });
  }

  async function handleSave() {
    setSaving(true);
    setSaved(false);
    try {
      await apiFetch(`/api/accounts/${accountId}/bulk-config`, {
        method: 'PUT',
        body: JSON.stringify({ dailyLimit, messageText, mediaItems: mediaItems.length > 0 ? mediaItems : null }),
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '540px' }}>
      <FeatureToggle label="Bulk Messaging" checked={enabled} onChange={toggleBulk} />

      <div>
        <label style={{ fontSize: '13px', color: '#999', display: 'block', marginBottom: '8px' }}>
          Daily limit: <strong style={{ color: '#fff' }}>{dailyLimit}</strong> messages
        </label>
        <input
          type="range" min={1} max={200} value={dailyLimit}
          onInput={(e) => setDailyLimit(parseInt((e.target as HTMLInputElement).value, 10))}
          style={{ width: '100%', accentColor: '#0099ff' }}
        />
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#999', marginTop: '4px' }}>
          <span>1</span><span>200</span>
        </div>
      </div>

      <textarea
        class="input-field"
        rows={4}
        placeholder="Bulk message text"
        value={messageText}
        onInput={(e) => setMessageText((e.target as HTMLTextAreaElement).value)}
        style={{ resize: 'vertical', fontFamily: 'inherit' }}
      />

      <MultiMediaUploader items={mediaItems} onChange={setMediaItems} />

      <button
        class="btn-primary"
        onClick={handleSave}
        disabled={saving}
        style={{ alignSelf: 'flex-start' }}
      >
        {saving ? 'Saving…' : saved ? 'Saved!' : 'Save Settings'}
      </button>
    </div>
  );
}
