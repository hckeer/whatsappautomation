import { useEffect, useRef, useState } from 'preact/hooks';

interface Props {
  accountId: number;
  onConnected: () => void;
}

const BASE_URL = import.meta.env.PUBLIC_API_URL || 'http://localhost:3001';

export default function QRDisplay({ accountId, onConnected }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<'waiting' | 'connected' | 'error'>('waiting');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const token = localStorage.getItem('wa_access_token');
    // SSE with auth header isn't directly supported in EventSource;
    // we pass the token as a query param for this endpoint only
    const es = new EventSource(
      `${BASE_URL}/api/accounts/${accountId}/qr?token=${encodeURIComponent(token || '')}`,
    );

    es.onmessage = async (e) => {
      const data = JSON.parse(e.data);
      if (data.type === 'qr' && canvasRef.current) {
        const QRCode = await import('qrcode');
        await QRCode.toCanvas(canvasRef.current, data.data, {
          width: 256,
          color: { dark: '#000000', light: '#ffffff' },
        });
      } else if (data.type === 'connected') {
        setStatus('connected');
        es.close();
        onConnected();
      } else if (data.type === 'error') {
        setStatus('error');
        setErrorMsg(data.message || 'Connection error');
        es.close();
      }
    };

    es.onerror = () => {
      setStatus('error');
      setErrorMsg('Lost connection to server');
      es.close();
    };

    return () => es.close();
  }, [accountId]);

  if (status === 'connected') {
    return <p style={{ color: '#22c55e', fontWeight: 500 }}>Connected!</p>;
  }

  if (status === 'error') {
    return <p style={{ color: '#ef4444' }}>{errorMsg}</p>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px' }}>
      <canvas
        ref={canvasRef}
        style={{ borderRadius: '10px', background: '#fff', padding: '8px' }}
      />
      <p style={{ color: '#999', fontSize: '13px' }}>Scan with WhatsApp on your phone</p>
    </div>
  );
}
