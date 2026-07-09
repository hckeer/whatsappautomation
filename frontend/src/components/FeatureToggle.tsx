interface Props {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}

export default function FeatureToggle({ label, checked, onChange, disabled = false }: Props) {
  return (
    <label style={{
      display: 'flex', alignItems: 'center', gap: '12px',
      cursor: disabled ? 'not-allowed' : 'pointer',
      opacity: disabled ? 0.5 : 1,
    }}>
      <div
        onClick={() => !disabled && onChange(!checked)}
        style={{
          width: '44px', height: '24px',
          borderRadius: '100px',
          background: checked ? '#0099ff' : '#262626',
          position: 'relative',
          transition: 'background 0.2s',
          flexShrink: 0,
        }}
      >
        <div style={{
          position: 'absolute',
          top: '3px',
          left: checked ? '23px' : '3px',
          width: '18px', height: '18px',
          borderRadius: '50%',
          background: '#fff',
          transition: 'left 0.2s',
        }} />
      </div>
      <span style={{ fontSize: '14px', fontWeight: 500, color: '#fff' }}>{label}</span>
      <span class={checked ? 'badge-on' : 'badge-off'}>{checked ? 'ON' : 'OFF'}</span>
    </label>
  );
}
