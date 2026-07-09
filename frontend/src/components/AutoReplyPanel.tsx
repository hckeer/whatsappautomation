import { useState } from 'preact/hooks';
import FixedReplyForm from './FixedReplyForm';
import KeywordTable from './KeywordTable';

interface Props {
  accountId: number;
}

type Tab = 'fixed' | 'keywords';

export default function AutoReplyPanel({ accountId }: Props) {
  const [tab, setTab] = useState<Tab>('fixed');

  return (
    <div>
      <div style={{ display: 'flex', gap: '8px', marginBottom: '24px' }}>
        {(['fixed', 'keywords'] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            style={{
              padding: '6px 14px',
              borderRadius: '100px', border: 'none', cursor: 'pointer',
              fontSize: '13px', fontWeight: 500,
              background: tab === t ? '#1c1c1c' : '#090909',
              color: tab === t ? '#fff' : '#999',
            }}
          >
            {t === 'fixed' ? 'Fixed Reply' : 'Keyword Rules'}
          </button>
        ))}
      </div>

      {tab === 'fixed' && <FixedReplyForm accountId={accountId} />}
      {tab === 'keywords' && <KeywordTable accountId={accountId} />}
    </div>
  );
}
