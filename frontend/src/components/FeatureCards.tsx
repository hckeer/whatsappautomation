import type { Account } from '../lib/types';

interface Props {
  account: Account;
}

interface FeatureCardDef {
  key: string;
  title: string;
  description: string;
  href: string;
  gradient: [string, string];
  icon: string;
}

export default function FeatureCards({ account }: Props) {
  const features: FeatureCardDef[] = [
    {
      key: 'auto_reply',
      title: 'Auto-Reply',
      description: 'Fixed reply + keyword rules for inbound messages.',
      href: `/dashboard/auto-reply/${account.id}`,
      gradient: ['#6a4cf5', '#d44df0'],
      icon: '💬',
    },
    {
      key: 'follow_up',
      title: 'Follow-Up',
      description: 'Re-engage silent contacts after a configurable delay.',
      href: `/dashboard/follow-up/${account.id}`,
      gradient: ['#0099ff', '#6a4cf5'],
      icon: '⏰',
    },
    {
      key: 'bulk_message',
      title: 'Bulk Messaging',
      description: 'Drip up to 200 messages/day to your contact list.',
      href: `/dashboard/bulk/${account.id}`,
      gradient: ['#ff7a3d', '#ff5577'],
      icon: '📢',
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      {features.map((f) => (
        <a key={f.key} href={f.href} style={{ textDecoration: 'none' }}>
          <div
            style={{
              position: 'relative',
              background: 'var(--surface)',
              borderRadius: '16px',
              padding: '18px 20px',
              border: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              gap: '16px',
              overflow: 'hidden',
              transition: 'border-color 0.15s, transform 0.12s',
              cursor: 'pointer',
            }}
            onMouseOver={(e) => {
              (e.currentTarget as HTMLElement).style.borderColor = `${f.gradient[0]}50`;
              (e.currentTarget as HTMLElement).style.transform = 'translateY(-1px)';
            }}
            onMouseOut={(e) => {
              (e.currentTarget as HTMLElement).style.borderColor = 'var(--border)';
              (e.currentTarget as HTMLElement).style.transform = 'translateY(0)';
            }}
          >
            {/* Gradient left accent */}
            <div style={{
              position: 'absolute',
              top: 0, left: 0,
              width: '4px', height: '100%',
              background: `linear-gradient(180deg, ${f.gradient[0]}, ${f.gradient[1]})`,
              borderRadius: '16px 0 0 16px',
            }} />

            <span style={{ fontSize: '26px', flexShrink: 0, marginLeft: '8px' }}>{f.icon}</span>

            <div style={{ flex: 1 }}>
              <p style={{ margin: '0 0 3px', fontWeight: 600, fontSize: '14px', color: 'var(--text)' }}>
                {f.title}
              </p>
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)', lineHeight: '1.4' }}>
                {f.description}
              </p>
            </div>

            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style={{ flexShrink: 0 }}>
              <path d="M9 18l6-6-6-6" />
            </svg>
          </div>
        </a>
      ))}
    </div>
  );
}
