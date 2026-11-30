import { Flame } from 'lucide-react';
import { caloriesBreakdown, hasCaloriesEstimate, type SessionCalories } from '../../lib/calories';
import { formatDuration } from '../../lib/sessionStats';

interface SessionCaloriesTooltipProps {
  calories: SessionCalories;
  // reps × weight of every set logged in the session.
  volumeKg: number;
  durationSeconds: number | null;
  onContinue: () => void;
}

function Stat({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div
      role="group"
      aria-label={label}
      style={{
        flex: 1,
        padding: '10px 6px',
        borderRadius: '14px',
        background: '#0b0e0b',
        border: '1px solid rgba(255,255,255,0.07)',
        textAlign: 'center',
      }}
    >
      <div
        style={{
          fontSize: '20px',
          fontWeight: 800,
          color: 'var(--text)',
          fontFamily: "'Barlow Semi Condensed', sans-serif",
          lineHeight: 1,
        }}
      >
        {value}
      </div>
      <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600, marginTop: '4px' }}>{unit}</div>
    </div>
  );
}

/** Bubble over the "Completar sesión" button: kcal, kilos moved and session time. */
export function SessionCaloriesTooltip({ calories, volumeKg, durationSeconds, onContinue }: SessionCaloriesTooltipProps) {
  const hasEstimate = hasCaloriesEstimate(calories);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        padding: '0 16px calc(env(safe-area-inset-bottom) + 96px)',
        background: 'rgba(0,0,0,0.55)',
        backdropFilter: 'blur(4px)',
      }}
    >
      <div
        role="dialog"
        aria-modal={true}
        aria-label="Calorías de la sesión"
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: '420px',
          borderRadius: '20px',
          padding: '18px',
          background: '#111511',
          border: '1px solid rgba(43,229,129,0.45)',
          boxShadow: '0 8px 24px rgba(43,229,129,0.2)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--neon-green)', fontSize: '13px', fontWeight: 700 }}>
          <Flame size={16} />
          ¡Sesión completada!
        </div>
        <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
          <Stat label="Calorías" value={hasEstimate ? `≈ ${calories.total}` : '—'} unit="kcal" />
          <Stat label="Kilos movidos" value={Math.round(volumeKg).toLocaleString('es-ES')} unit="kg movidos" />
          <Stat label="Tiempo" value={formatDuration(durationSeconds)} unit="Tiempo" />
        </div>
        {hasEstimate ? (
          <p style={{ margin: '10px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>{caloriesBreakdown(calories)}</p>
        ) : (
          <p style={{ margin: '10px 0 0', fontSize: '14px', fontWeight: 600, color: 'var(--text)' }}>
            No hay datos para estimar las calorías.
          </p>
        )}
        {calories.strength === null && (
          <p style={{ margin: '6px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
            Registra tu peso en Perfil para estimar las pesas.
          </p>
        )}
        <p style={{ margin: '6px 0 0', fontSize: '11px', color: 'var(--text-muted)' }}>Calorías estimadas, aproximadas.</p>
        <button
          type="button"
          onClick={onContinue}
          style={{
            width: '100%',
            height: '46px',
            marginTop: '14px',
            border: 'none',
            borderRadius: '14px',
            background: 'linear-gradient(135deg,#2BE581,#1fbd6a)',
            color: 'rgb(6,33,15)',
            fontSize: '15px',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          Continuar
        </button>
        {/* Tooltip arrow pointing at the "Completar sesión" button below. */}
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: '50%',
            bottom: '-8px',
            width: '14px',
            height: '14px',
            transform: 'translateX(-50%) rotate(45deg)',
            background: '#111511',
            borderRight: '1px solid rgba(43,229,129,0.45)',
            borderBottom: '1px solid rgba(43,229,129,0.45)',
          }}
        />
      </div>
    </div>
  );
}
