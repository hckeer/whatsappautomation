import { useState, useRef } from 'preact/hooks';

interface Props {
  accountId: number;
  onImported: (count: number) => void;
}

const BASE_URL = import.meta.env.PUBLIC_API_URL || 'http://localhost:3001';

export default function CSVImport({ accountId, onImported }: Props) {
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<{ imported: number; skipped: number } | null>(null);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  async function handleFile(file: File) {
    setError('');
    setResult(null);
    setUploading(true);

    try {
      const form = new FormData();
      form.append('file', file);

      const token = localStorage.getItem('wa_access_token');
      const res = await fetch(`${BASE_URL}/api/accounts/${accountId}/contacts/import`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form,
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || data.error || 'Import failed');

      setResult({ imported: data.imported, skipped: data.skipped });
      onImported(data.imported);
    } catch (err: any) {
      setError(err.message);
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
          padding: '24px',
          textAlign: 'center',
          cursor: 'pointer',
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
          <p style={{ color: '#999', fontSize: '14px' }}>Importing…</p>
        ) : (
          <>
            <p style={{ color: '#fff', fontSize: '14px', margin: '0 0 4px' }}>
              Import CSV or Excel
            </p>
            <p style={{ color: '#999', fontSize: '13px', margin: 0 }}>
              Must have a "phone" column. "name" column optional.
            </p>
          </>
        )}
        <input
          ref={inputRef}
          type="file"
          accept=".csv,.xlsx,.xls"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = (e.target as HTMLInputElement).files?.[0];
            if (file) handleFile(file);
          }}
        />
      </div>

      {result && (
        <p style={{ fontSize: '14px', color: '#22c55e', marginTop: '10px' }}>
          ✓ Imported {result.imported} contacts ({result.skipped} skipped as duplicates)
        </p>
      )}

      {error && (
        <p style={{ fontSize: '14px', color: '#ef4444', marginTop: '10px' }}>{error}</p>
      )}
    </div>
  );
}
