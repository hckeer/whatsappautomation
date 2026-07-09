import { useState, useRef } from 'preact/hooks';
import { apiFetch } from '../lib/api';

interface Props {
  currentUrl?: string | null;
  currentType?: 'image' | 'audio' | 'video' | null;
  onUploaded: (url: string, type: 'image' | 'audio' | 'video') => void;
}

export default function MediaUploader({ currentUrl, currentType, onUploaded }: Props) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  async function handleFile(file: File) {
    setError('');
    setUploading(true);

    try {
      const form = new FormData();
      form.append('file', file);

      const token = localStorage.getItem('wa_access_token');
      const BASE_URL = (window as any).__PUBLIC_API_URL__ || 'http://localhost:3001';

      const res = await fetch(`${BASE_URL}/api/media/upload`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form,
      });

      if (!res.ok) throw new Error('Upload failed');
      const { url, type } = await res.json();
      onUploaded(url, type);
    } catch (err: any) {
      setError(err.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div>
      <div
        style={{
          border: '1px dashed #262626',
          borderRadius: '10px',
          padding: '20px',
          textAlign: 'center',
          cursor: 'pointer',
          transition: 'border-color 0.15s',
        }}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const file = e.dataTransfer?.files[0];
          if (file) handleFile(file);
        }}
      >
        {uploading ? (
          <p style={{ color: '#999', fontSize: '14px' }}>Uploading…</p>
        ) : (
          <p style={{ color: '#999', fontSize: '14px' }}>
            Drag & drop or click to upload image, audio, or video
          </p>
        )}
        <input
          ref={inputRef}
          type="file"
          accept="image/*,audio/*,video/*"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = (e.target as HTMLInputElement).files?.[0];
            if (file) handleFile(file);
          }}
        />
      </div>

      {error && <p style={{ color: '#ef4444', fontSize: '13px', marginTop: '8px' }}>{error}</p>}

      {currentUrl && (
        <div style={{ marginTop: '12px' }}>
          {currentType === 'image' && (
            <img src={currentUrl} alt="preview" style={{ maxWidth: '200px', borderRadius: '8px' }} />
          )}
          {currentType === 'audio' && (
            <audio controls src={currentUrl} style={{ width: '100%' }} />
          )}
          {currentType === 'video' && (
            <video controls src={currentUrl} style={{ maxWidth: '300px', borderRadius: '8px' }} />
          )}
        </div>
      )}
    </div>
  );
}
