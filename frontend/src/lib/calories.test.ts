import { bodyWeightOn, caloriesBreakdown, estimateSessionCalories, treadmillCalories } from './calories';
import type { CardioEntryResponse } from '../types/api';

function cardio(values: Partial<CardioEntryResponse>): CardioEntryResponse {
  return {
    id: 'c1',
    duration_minutes: null,
    distance_km: null,
    speed_kmh: null,
    incline_percent: null,
    calories: null,
    ...values,
  };
}

describe('treadmillCalories', () => {
  it('uses the ACSM walking equation below 8 km/h', () => {
    // 6 km/h = 100 m/min, 10 % incline: VO2 = 10 + 18 + 3.5 = 31.5 ml/kg/min
    // → 31.5 × 80 / 1000 × 5 = 12.6 kcal/min × 30 min.
    expect(treadmillCalories({ weightKg: 80, minutes: 30, speedKmh: 6, inclinePercent: 10 })).toBeCloseTo(378);
  });

  it('uses the ACSM running equation from 8 km/h', () => {
    // 9 km/h = 150 m/min, flat: VO2 = 30 + 0 + 3.5 = 33.5 → 13.4 kcal/min × 20 min.
    expect(treadmillCalories({ weightKg: 80, minutes: 20, speedKmh: 9, inclinePercent: null })).toBeCloseTo(268);
  });
});

describe('estimateSessionCalories', () => {
  it('estimates the weights from body weight and session time at 3.5 MET', () => {
    // 3.5 × 80 kg × 70/60 h = 326.7
    const result = estimateSessionCalories({ bodyWeightKg: 80, durationSeconds: 70 * 60, cardio: [] });

    expect(result).toEqual({ total: 327, strength: 327, cardio: 0 });
  });

  it('adds the calories written on the cardio and leaves its minutes out of the weights', () => {
    const result = estimateSessionCalories({
      bodyWeightKg: 80,
      durationSeconds: 70 * 60,
      cardio: [cardio({ duration_minutes: 10, speed_kmh: 6, calories: 120 })],
    });

    // Weights: 3.5 × 80 × 60/60 = 280; cardio: the 120 written down.
    expect(result).toEqual({ total: 400, strength: 280, cardio: 120 });
  });

  it('estimates cardio without calories from its minutes, speed and incline', () => {
    const result = estimateSessionCalories({
      bodyWeightKg: 80,
      durationSeconds: 60 * 60,
      cardio: [cardio({ duration_minutes: 30, speed_kmh: 6, incline_percent: 10 })],
    });

    // Weights: 3.5 × 80 × 30/60 = 140; cardio: 378.
    expect(result).toEqual({ total: 518, strength: 140, cardio: 378 });
  });

  it('cannot estimate cardio without calories, minutes or speed', () => {
    const result = estimateSessionCalories({
      bodyWeightKg: 80,
      durationSeconds: 60 * 60,
      cardio: [cardio({ distance_km: 3 }), cardio({ id: 'c2', speed_kmh: 6 })],
    });

    expect(result).toEqual({ total: 280, strength: 280, cardio: 0 });
  });

  it('without body weight counts only the cardio calories written down', () => {
    const result = estimateSessionCalories({
      bodyWeightKg: null,
      durationSeconds: 60 * 60,
      cardio: [cardio({ duration_minutes: 20, calories: 150 }), cardio({ id: 'c2', duration_minutes: 10, speed_kmh: 6 })],
    });

    expect(result).toEqual({ total: 150, strength: null, cardio: 150 });
  });

  it('never estimates negative weights when the cardio outlasts the session', () => {
    const result = estimateSessionCalories({
      bodyWeightKg: 80,
      durationSeconds: 10 * 60,
      cardio: [cardio({ duration_minutes: 30, calories: 200 })],
    });

    expect(result).toEqual({ total: 200, strength: 0, cardio: 200 });
  });
});

describe('bodyWeightOn', () => {
  // Newest day first, as GET /users/me/body-weight returns them.
  const weighIns = [
    { measured_on: '2026-11-20', weight_kg: 82 },
    { measured_on: '2026-11-10', weight_kg: 80 },
    { measured_on: '2026-10-01', weight_kg: 85 },
  ];

  it('uses the newest weigh-in on or before the session day', () => {
    expect(bodyWeightOn(weighIns, '2026-11-15T07:00:00')).toBe(80);
    expect(bodyWeightOn(weighIns, '2026-11-20T07:00:00')).toBe(82);
  });

  it('uses the oldest weigh-in for a session before the first one', () => {
    expect(bodyWeightOn(weighIns, '2026-09-01T07:00:00')).toBe(85);
  });

  it('has no weight without weigh-ins', () => {
    expect(bodyWeightOn([], '2026-11-15T07:00:00')).toBeNull();
    expect(bodyWeightOn(undefined, '2026-11-15T07:00:00')).toBeNull();
  });
});

describe('caloriesBreakdown', () => {
  it('lists the weights and the cardio that have calories', () => {
    expect(caloriesBreakdown({ total: 400, strength: 280, cardio: 120 })).toBe('Pesas ≈ 280 kcal · Cardio ≈ 120 kcal');
    expect(caloriesBreakdown({ total: 280, strength: 280, cardio: 0 })).toBe('Pesas ≈ 280 kcal');
    expect(caloriesBreakdown({ total: 150, strength: null, cardio: 150 })).toBe('Cardio ≈ 150 kcal');
  });
});
