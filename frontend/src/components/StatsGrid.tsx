import { useState, useEffect } from 'preact/hooks';
import { apiFetch } from '../lib/api';
import type { AccountStats } from '../lib/types';

interface Props {
  accountId: number;
}

interface StatCard {
  label: string;
  value: number | string;
  sub?: string;
  gradient: [string, string];
}

export default function StatsGrid({ accountId }: Props) {
  const [stats, setStats] = useState<AccountStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<AccountStats>(`/api/accounts/${accountId}/stats`)
      .then(setStats)
      .finally(() => setLoading(false));

    const id = setInterval(() => {
      apiFetch<AccountStats>(`/api/accounts/${accountId}/stats`)
        .then(setStats)
        .catch(() => {});
    }, 30_000);
    return () => clearInterval(id);
  }, [accountId]);

  if (loading) return <p style={{ color: 'var(--text-muted)' }}>Loading stats…</p>;
  if (!stats) return null;

  const cards: StatCard[] = [
    {
      label: 'Inbound Today',
      value: stats.messages_today,
      sub: 'messages received',
      gradient: ['#6a4cf5', '#d44df0'],
    },
    {
      label: 'Bulk Sent Today',
      value: `${stats.bulk_sent_today} / ${stats.bulk_daily_limit}`,
      sub: `${stats.bulk_pending} contacts pending`,
      gradient: ['#ff7a3d', '#ff5577'],
    },
    {
      label: 'Follow-Ups',
      value: stats.followups_sent,
      sub: 'sent all time',
      gradient: ['#0099ff', '#6a4cf5'],
    },
    {
      label: 'Queue Depth',
      value: stats.queue_depth,
      sub: 'messages pending send',
      gradient: ['#d44df0', '#ff7a3d'],
    },
  ];

  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
      gap: '14px',
    }}>
      {cards.map((card) => (
        <SpotlightCard key={card.label} {...card} />
      ))}
    </div>
  );
}

function SpotlightCard({ label, value, sub, gradient }: StatCard) {
  return (
    <div style={{
      position: 'relative',
      background: 'var(--surface)',
      borderRadius: '18px',
      padding: '22px',
      border: '1px solid var(--border)',
      overflow: 'hidden',
    }}>
      {/* Spotlight glow */}
      <div style={{
        position: 'absolute',
        top: '-30px',
        left: '-20px',
        width: '180px',
        height: '180px',
        background: `radial-gradient(circle, ${gradient[0]}22 0%, transparent 70%)`,
        pointerEvents: 'none',
      }} />

      <p style={{
        color: 'var(--text-muted)',
        fontSize: '11px',
        margin: '0 0 14px',
        textTransform: 'uppercase',
        letterSpacing: '0.08em',
        fontWeight: 600,
      }}>
        {label}
      </p>
      <p style={{
        margin: '0 0 6px',
        fontSize: '30px',
        fontWeight: 700,
        letterSpacing: '-1px',
        background: `linear-gradient(135deg, ${gradient[0]}, ${gradient[1]})`,
        WebkitBackgroundClip: 'text',
        WebkitTextFillColor: 'transparent',
        lineHeight: 1.1,
      }}>
        {value}
      </p>
      {sub && (
        <p style={{ color: 'var(--text-muted)', fontSize: '12px', margin: 0 }}>
          {sub}
        </p>
      )}
    </div>
  );
}
