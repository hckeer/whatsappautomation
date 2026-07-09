import { useState } from 'preact/hooks';
import BulkControls from './BulkControls';
import ContactTable from './ContactTable';
import CSVImport from './CSVImport';
import WAContactsImport from './WAContactsImport';

interface Props {
  accountId: number;
}

type Tab = 'settings' | 'contacts' | 'import' | 'whatsapp';

const TAB_LABELS: Record<Tab, string> = {
  settings: 'Settings',
  contacts: 'Contacts',
  import: 'CSV Import',
  whatsapp: 'WhatsApp History',
};

export default function BulkPanel({ accountId }: Props) {
  const [tab, setTab] = useState<Tab>('settings');
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <div>
      <div style={{ display: 'flex', gap: '8px', marginBottom: '24px', flexWrap: 'wrap' }}>
        {(Object.keys(TAB_LABELS) as Tab[]).map((t) => (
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
            {TAB_LABELS[t]}
          </button>
        ))}
      </div>

      {tab === 'settings' && <BulkControls accountId={accountId} />}
      {tab === 'contacts' && <ContactTable accountId={accountId} key={refreshKey} />}
      {tab === 'import' && (
        <CSVImport
          accountId={accountId}
          onImported={() => { setRefreshKey((k) => k + 1); setTab('contacts'); }}
        />
      )}
      {tab === 'whatsapp' && (
        <WAContactsImport
          accountId={accountId}
          onImported={() => { setRefreshKey((k) => k + 1); setTab('contacts'); }}
        />
      )}
    </div>
  );
}
