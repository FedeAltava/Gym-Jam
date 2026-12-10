import { ArrowDown, Flame, Plus, Trophy, X } from 'lucide-react';
import type { ProgressionHint, ProgressionKind } from '../../lib/progression';

// Fire only for adding weight; reps in green like the fields they mark.
const TONES: Record<ProgressionKind, { color: string; title: string; background: string; border: string }> = {
  'add-weight': {
    color: '#FF9A3D',
    title: '#FFB37A',
    background: 'rgba(255,110,40,0.10)',
    border: 'rgba(255,140,60,0.45)',
  },
  'add-rep': {
    color: 'var(--neon-green)',
    title: 'var(--text)',
    background: 'rgba(43,229,129,0.08)',
    border: 'rgba(43,229,129,0.30)',
  },
  'reps-top': {
    color: 'var(--neon-green)',
    title: 'var(--text)',
    background: 'rgba(43,229,129,0.08)',
    border: 'rgba(43,229,129,0.30)',
  },
  'too-heavy': {
    color: '#F5B544',
    title: '#F5B544',
    background: 'rgba(245,181,68,0.10)',
    border: 'rgba(245,181,68,0.40)',
  },
};

const ICONS: Record<ProgressionKind, typeof Flame> = {
  'add-weight': Flame,
  'add-rep': Plus,
  'reps-top': Trophy,
  'too-heavy': ArrowDown,
};

interface ProgressionHintBannerProps {
  hint: Pick<ProgressionHint, 'kind' | 'title' | 'message'>;
  onDismiss: () => void;
}

/** What to do today with an exercise, with an X to close it once read. */
export function ProgressionHintBanner({ hint, onDismiss }: ProgressionHintBannerProps) {
  const tone = TONES[hint.kind];
  const Icon = ICONS[hint.kind];
  return (
    <div
      className="mb-3"
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: '10px',
        padding: '12px',
        borderRadius: '14px',
        background: tone.background,
        border: `1px solid ${tone.border}`,
      }}
    >
      <div
        aria-hidden="true"
        style={{
          width: '32px',
          height: '32px',
          flexShrink: 0,
          borderRadius: '10px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: tone.color,
          background: tone.background,
        }}
      >
        <Icon size={18} />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ fontSize: '15px', fontWeight: 700, color: tone.title, margin: 0 }}>{hint.title}</p>
        <p style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.35, margin: '2px 0 0' }}>{hint.message}</p>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Cerrar aviso"
        style={{
          width: '32px',
          height: '32px',
          margin: '-6px -6px 0 0',
          flexShrink: 0,
          borderRadius: '10px',
          border: 'none',
          background: 'transparent',
          color: tone.title,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
        }}
      >
        <X size={16} />
      </button>
    </div>
  );
}
