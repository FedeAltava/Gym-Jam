import type { BodyWeightEntryResponse, CardioEntryResponse } from '../types/api';

// Compendium of Physical Activities (2024), code 02054: "Resistance (weight)
// training, multiple exercises, 8-15 reps at varied resistance".
export const STRENGTH_MET = 3.5;

// ACSM metabolic equations: the walking one up to this speed, running from it.
const RUNNING_FROM_KMH = 8;

/** Treadmill kcal from the ACSM equations (VO2 in ml/kg/min, ≈5 kcal per litre of O2). */
export function treadmillCalories({
  weightKg,
  minutes,
  speedKmh,
  inclinePercent,
}: {
  weightKg: number;
  minutes: number;
  speedKmh: number;
  inclinePercent: number | null;
}): number {
  const metresPerMinute = (speedKmh * 1000) / 60;
  const grade = (inclinePercent ?? 0) / 100;
  const vo2 =
    speedKmh < RUNNING_FROM_KMH
      ? 0.1 * metresPerMinute + 1.8 * metresPerMinute * grade + 3.5
      : 0.2 * metresPerMinute + 0.9 * metresPerMinute * grade + 3.5;
  return ((vo2 * weightKg) / 1000) * 5 * minutes;
}

/** Local calendar day of an ISO timestamp as YYYY-MM-DD, like a weigh-in's day. */
function localDay(iso: string): string {
  const d = new Date(iso);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}

/**
 * Body weight for a session: the newest weigh-in on or before its day, or the
 * oldest one for a session before the first weigh-in. `weighIns` come newest
 * day first, as GET /users/me/body-weight returns them.
 */
export function bodyWeightOn(
  weighIns: BodyWeightEntryResponse[] | undefined,
  startedAt: string,
): number | null {
  if (!weighIns || weighIns.length === 0) return null;
  const day = localDay(startedAt);
  const onOrBefore = weighIns.find((entry) => entry.measured_on <= day);
  return (onOrBefore ?? weighIns[weighIns.length - 1]).weight_kg;
}

export interface SessionCalories {
  total: number;
  // null without a weigh-in: the weights cannot be estimated.
  strength: number | null;
  cardio: number;
}

/**
 * Rough kcal burned in a session: the weights at STRENGTH_MET for the session
 * time not spent on cardio, plus each cardio entry's written calories or, when
 * missing, its treadmill estimate from minutes, speed and incline.
 */
export function estimateSessionCalories({
  bodyWeightKg,
  durationSeconds,
  cardio,
}: {
  bodyWeightKg: number | null;
  durationSeconds: number;
  cardio: CardioEntryResponse[];
}): SessionCalories {
  const cardioKcal = cardio.reduce((sum, entry) => {
    if (entry.calories !== null) return sum + entry.calories;
    if (bodyWeightKg === null || entry.duration_minutes === null || entry.speed_kmh === null) return sum;
    return (
      sum +
      treadmillCalories({
        weightKg: bodyWeightKg,
        minutes: entry.duration_minutes,
        speedKmh: entry.speed_kmh,
        inclinePercent: entry.incline_percent,
      })
    );
  }, 0);

  const cardioMinutes = cardio.reduce((sum, entry) => sum + (entry.duration_minutes ?? 0), 0);
  const strengthMinutes = Math.max(0, durationSeconds / 60 - cardioMinutes);
  const strength =
    bodyWeightKg === null ? null : Math.round(STRENGTH_MET * bodyWeightKg * (strengthMinutes / 60));
  const cardioRounded = Math.round(cardioKcal);

  return { total: (strength ?? 0) + cardioRounded, strength, cardio: cardioRounded };
}

/** "Pesas ≈ 280 kcal · Cardio ≈ 120 kcal", leaving out the parts without calories. */
export function caloriesBreakdown(calories: SessionCalories): string {
  return [
    calories.strength !== null ? `Pesas ≈ ${calories.strength} kcal` : null,
    calories.cardio > 0 ? `Cardio ≈ ${calories.cardio} kcal` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Whether anything could be estimated: a weigh-in or cardio calories. */
export function hasCaloriesEstimate(calories: SessionCalories): boolean {
  return calories.strength !== null || calories.cardio > 0;
}
