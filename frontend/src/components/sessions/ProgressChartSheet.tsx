import { useState } from 'react';
import { X } from 'lucide-react';
import {
  exerciseProgress,
  sessionsWithoutImprovement,
  type ProgressMetric,
  type ProgressPoint,
} from '../../lib/exerciseProgress';
import type { SessionHistoryItemResponse } from '../../types/api';

// Sessions in a row without beating the best before them that count as stalled.
const STALLED_FROM = 3;

const GREEN = '#2BE581';
const AMBER = '#F5B544';

// Chart area inside the SVG's 332 × 130 viewBox: values above, dates below.
const X0 = 24;
const X1 = 308;
const Y0 = 22;
const Y1 = 104;

const monthFmt = new Intl.DateTimeFormat('es-ES', { month: 'short' });
const shortDate = (iso: string) => {
  const date = new Date(iso);
  return `${date.getDate()} ${monthFmt.format(date).replace('.', '')}`;
};

function formatValue(value: number, metric: ProgressMetric | 'reps'): string {
  if (metric === 'reps') return String(value);
  return metric === 'e1rm'
    ? value.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    : value.toLocaleString('es-ES', { maximumFractionDigits: 2, useGrouping: false });
}

const METRIC_LABEL = { e1rm: '1RM estimado', 'max-weight': 'Peso máximo', reps: 'Repeticiones máximas' } as const;

interface ChartProps {
  points: ProgressPoint[];
  metric: ProgressMetric | 'reps';
  // Latest points that did not beat the best before them, drawn in amber.
  stalled: number;
}

function ProgressChart({ points, metric, stalled }: ChartProps) {
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const range = Math.max(...values) - min || 1;
  const n = points.length;
  const coords = points.map((p, i) => ({
    x: n === 1 ? (X0 + X1) / 2 : X0 + ((X1 - X0) * i) / (n - 1),
    y: Y1 - ((Y1 - Y0) * (p.value - min)) / range,
  }));
  const path = (from: number, to: number) =>
    coords
      .slice(from, to + 1)
      .map((c, i) => `${i ? 'L' : 'M'}${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');
  const amberFrom = stalled >= STALLED_FROM ? n - 1 - stalled : n - 1;
  const first = coords[0];
  const last = coords[n - 1];
  const area = `${path(0, n - 1)} L${last.x.toFixed(1)} ${Y1} L${first.x.toFixed(1)} ${Y1} Z`;

  return (
    <svg
      width="100%"
      viewBox="0 0 332 130"
      role="img"
      aria-label={`${METRIC_LABEL[metric]} de las últimas ${n} sesiones`}
      style={{ display: 'block' }}
    >
      <defs>
        <linearGradient id="progress-chart-area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={GREEN} stopOpacity="0.28" />
          <stop offset="100%" stopColor={GREEN} stopOpacity="0" />
        </linearGradient>
      </defs>
      <line x1="0" y1={Y1} x2="332" y2={Y1} stroke="rgba(255,255,255,0.06)" />
      {n > 1 && <path d={area} fill="url(#progress-chart-area)" />}
      {amberFrom > 0 && (
        <path d={path(0, amberFrom)} fill="none" stroke={GREEN} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {amberFrom < n - 1 && (
        <path d={path(amberFrom, n - 1)} fill="none" stroke={AMBER} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {coords.map((c, i) => (
        <g key={points[i].startedAt}>
          <circle cx={c.x} cy={c.y} r="3.5" fill={i >= amberFrom && amberFrom < n - 1 ? AMBER : GREEN} />
          <text x={c.x} y={c.y - 9} fill="#9fb0a2" fontSize="10" textAnchor="middle">
            {formatValue(points[i].value, metric)}
          </text>
          <text x={c.x} y="124" fill="#8d9a8d" fontSize="10" textAnchor="middle">
            {shortDate(points[i].startedAt)}
          </text>
        </g>
      ))}
    </svg>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  const highlight = note !== undefined;
  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        gap: '2px',
        padding: '10px',
        borderRadius: '12px',
        background: '#161b16',
        border: '1px solid rgba(255,255,255,0.06)',
      }}
    >
      <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{label}</span>
      <span style={{ fontSize: '17px', fontWeight: 700, color: highlight ? GREEN : 'var(--text)' }}>{value}</span>
      {highlight && <span style={{ fontSize: '11px', color: GREEN }}>{note}</span>}
    </div>
  );
}

const metricButton = (pressed: boolean) =>
  ({
    flex: 1,
    height: '30px',
    borderRadius: '9px',
    border: pressed ? '1px solid rgba(43,229,129,0.40)' : '1px solid transparent',
    background: pressed ? 'rgba(43,229,129,0.12)' : 'transparent',
    color: pressed ? GREEN : 'var(--text-muted)',
    fontSize: '13px',
    fontWeight: pressed ? 700 : 600,
    cursor: 'pointer',
  }) as const;

interface ProgressChartSheetProps {
  exerciseId: string;
  exerciseName: string;
  // Completed sessions, newest or oldest first: the chart sorts them.
  history: SessionHistoryItemResponse[];
  isLoading: boolean;
  onClose: () => void;
}

/** Chart of an exercise's latest completed sessions: estimated 1RM or heaviest weight. */
export function ProgressChartSheet({ exerciseId, exerciseName, history, isLoading, onClose }: ProgressChartSheetProps) {
  const [metric, setMetric] = useState<ProgressMetric>('e1rm');
  const progress = exerciseProgress(history, exerciseId, metric);
  const shown = progress.unit === 'reps' ? 'reps' : metric;
  // Stalling is judged on the estimated 1RM (most reps when bodyweight), whatever the chart shows.
  const stalled = sessionsWithoutImprovement(exerciseProgress(history, exerciseId, 'e1rm').points.map((p) => p.value));
  const { points } = progress;
  const first = points[0]?.value ?? 0;
  const last = points[points.length - 1]?.value ?? 0;
  const gain = Math.round((last - first) * 10) / 10;
  const unit = progress.unit === 'reps' ? 'reps' : 'kg';
  const withUnit = (value: number) => `${formatValue(value, shown)} ${unit}`;
  const sign = (value: number) => (value >= 0 ? '+' : '');

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/60"
      role="dialog"
      aria-modal="true"
      aria-label={`Progreso de ${exerciseName}`}
      onClick={onClose}
    >
      <div
        className="w-full md:max-w-md flex flex-col"
        style={{
          maxHeight: '88vh',
          background: '#111511',
          border: '1px solid rgba(255,255,255,0.07)',
          borderRadius: '20px 20px 0 0',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 shrink-0">
          <div className="min-w-0">
            <h2
              style={{
                margin: 0,
                fontSize: '20px',
                fontWeight: 700,
                color: 'var(--text)',
                fontFamily: "'Barlow Semi Condensed', sans-serif",
              }}
            >
              {exerciseName}
            </h2>
            {points.length > 0 && (
              <p style={{ margin: '2px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                <span>Últimas {points.length} sesiones</span>
                {stalled >= STALLED_FROM && <span style={{ color: AMBER }}> · {stalled} sin mejorar</span>}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="bg-transparent border-none cursor-pointer text-muted p-1"
          >
            <X size={20} />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 min-h-0 px-4 pb-5" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {isLoading ? (
            <p className="text-sm text-muted">Cargando…</p>
          ) : points.length === 0 ? (
            <p className="text-sm text-muted">Aún no hay sesiones de este ejercicio.</p>
          ) : (
            <>
              {progress.unit === 'kg' && (
                <div
                  role="group"
                  aria-label="Qué mostrar"
                  style={{
                    display: 'flex',
                    gap: '4px',
                    padding: '3px',
                    borderRadius: '12px',
                    background: '#161b16',
                    border: '1px solid rgba(255,255,255,0.06)',
                  }}
                >
                  {(['e1rm', 'max-weight'] as const).map((option) => (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={metric === option}
                      onClick={() => setMetric(option)}
                      style={metricButton(metric === option)}
                    >
                      {METRIC_LABEL[option]}
                    </button>
                  ))}
                </div>
              )}
              <div
                style={{
                  padding: '12px',
                  borderRadius: '14px',
                  background: '#161b16',
                  border: '1px solid rgba(255,255,255,0.06)',
                }}
              >
                <ProgressChart points={points} metric={shown} stalled={shown === 'max-weight' ? 0 : stalled} />
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <Tile label="Primer registro" value={withUnit(first)} />
                <Tile label="Actual" value={withUnit(last)} />
                <Tile
                  label="Progresión"
                  value={`${sign(gain)}${withUnit(gain)}`}
                  note={first ? `${sign(gain)}${Math.round((gain / first) * 100)} %` : undefined}
                />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
