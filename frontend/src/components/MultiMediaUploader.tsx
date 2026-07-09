import { useRef } from 'preact/hooks';

export interface MediaItem {
  url: string;
  type: 'image' | 'audio' | 'video';
}

interface Props {
  items: MediaItem[];
  onChange: (items: MediaItem[]) => void;
}

const BASE_URL = import.meta.env.PUBLIC_API_URL || 'http://localhost:3001';

async function uploadFile(file: File): Promise<MediaItem> {
  const form = new FormData();
  form.append('file', file);
  const token = localStorage.getItem('wa_access_token');
  const res = await fetch(`${BASE_URL}/api/media/upload`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  if (!res.ok) throw new Error('Upload failed');
  return res.json();
}

export default function MultiMediaUploader({ items, onChange }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);

  async function handleFiles(files: FileList) {
    const added: MediaItem[] = [];
    for (const file of Array.from(files)) {
      try {
        const item = await uploadFile(file);
        added.push(item);
      } catch {
        // skip failed uploads silently — user can retry
      }
    }
    if (added.length > 0) onChange([...items, ...added]);
  }

  function remove(index: number) {
    onChange(items.filter((_, i) => i !== index));
  }

  return (
    <div>
      {items.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '12px' }}>
          {items.map((item, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 12px', background: '#0d0d0d', borderRadius: '8px', border: '1px solid #1c1c1c' }}>
              <span style={{ fontSize: '18px' }}>
                {item.type === 'image' ? '🖼' : item.type === 'audio' ? '🎵' : '🎬'}
              </span>
              <span style={{ fontSize: '13px', color: '#999', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {item.type} — {item.url.split('/').pop()}
              </span>
              {item.type === 'image' && (
                <img src={item.url} alt="" style={{ width: '40px', height: '40px', objectFit: 'cover', borderRadius: '4px' }} />
              )}
              <button
                onClick={() => remove(i)}
                style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', fontSize: '16px', padding: '0 4px' }}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      <div
        style={{ border: '1px dashed #262626', borderRadius: '10px', padding: '16px', textAlign: 'center', cursor: 'pointer' }}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (e.dataTransfer?.files.length) handleFiles(e.dataTransfer.files);
        }}
      >
        <p style={{ color: '#999', fontSize: '13px', margin: 0 }}>
          {items.length === 0 ? 'Add images, audio, or video (multiple allowed)' : '+ Add more media'}
        </p>
        <input
          ref={inputRef}
          type="file"
          accept="image/*,audio/*,video/*"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => {
            const files = (e.target as HTMLInputElement).files;
            if (files?.length) handleFiles(files);
            (e.target as HTMLInputElement).value = '';
          }}
        />
      </div>
    </div>
  );
}
