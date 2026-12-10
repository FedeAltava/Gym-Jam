# Session: progression hints and exercise progress chart

Objective: in the workout session, tell the user per exercise whether to add weight or one more rep (double progression), marking every value the app proposes, and give every exercise a "Progreso" button that opens its history chart.
Branch: `feat/session-progression` (from main 618e546) · Delivery: work-unit commits on the branch; merged, pushed and deployed 2026-12-10 (authorized: "si") · Runners: `cd frontend && npx vitest run`, `npx tsc -b`, `npx eslint`; backend `poetry run pytest backend/tests` only if the backend changes.
Mockups (agreed design): https://claude.ai/artifact/HGdVejFqxBzS7BPCxdRzM2 (artboard 1 progression, artboard 2 chart).

## Specs

- **S1 — Double progression rules.** "tambien puedes recomendar subir repes en vez de peso, tu ten en cuenta que en esta sesion eres un entrenador personal experto en entrenamientos de gym y aparte programas, asi que dime estoy en tus manos"; no suggested weight number and no migration: "mejor que te sujiera subir y ya, asi no hace falkta migracion"
  - The routine's reps per set is the TOP of the range; the bottom is top − 4 (12 → 8-12, 15 → 11-15). Proposal accepted by the user ("vale, impleméntalo todo").
  - Input: the sets of the exercise's latest completed session (set 1..planned sets). No history, or that session did not log every planned set → no hint, pre-fill unchanged.
  - All planned sets reached the top → weight-up hint "Toca subir peso" with "La última vez: 12 · 12 · 12 con 40 kg. Pon el peso nuevo y apunta a 8 reps. Si el salto es grande, súbelo solo en la primera serie." Reps are pre-filled with the bottom; weight is pre-filled with the last weight of each set (the user types the new one).
  - Otherwise, every planned set below the bottom → "Peso demasiado alto: baja un poco" with the "La última vez: …" line; pre-fill unchanged. (Assumption: exact wording from the proposal.)
  - Otherwise → "Hoy: +1 repetición por serie" with "La última vez: 14 · 13 · 12 con 17,5 kg." Reps are pre-filled with last reps + 1, capped at the top; weight unchanged.
  - "La última vez" line: "con X kg" when every set used the same weight; otherwise each set as "reps × kg" (assumption).
  - Bodyweight exercises: only the reps rule; at the top → no weight-up hint (assumption: "Llegaste al tope de repeticiones" with "Prueba una variante más difícil o baja más lento.").
- **S2 — Every proposed value is marked.** "sabe slo que pasa que si cambia la app las reps solas, puede haber confusion y pensar que son las que hiciste en el entre anterior, aunque si esas salen con el fuegito no tiene por qu ehabver confusion, qu epiensas"; flame effect: "que el input este en rojo o puede tener un efecto de llamas¿"
  - Weight-up: the weight field gets the flame effect (orange border, rising glow, flame icon; static glow with prefers-reduced-motion); reps fields changed by the app get a green border.
  - +1 rep: reps fields get a green border and a "+1" badge; weight unmarked.
  - A marking stays while the field holds the app's proposal; it goes away once the user edits that field or logs the set. Fire is used only for weight-up.
- **S3 — Dismiss the hint.** "añadiria un boton a de cerrar como una x para quitar lso mensajes una vez leidos"
  - The banner has an X button (aria-label "Cerrar aviso"); closing hides only the banner, markings stay. It stays closed for that exercise in that session (assumption: remembered on the device for the session, best effort).
- **S4 — Progress chart, always reachable.** "me gustaria ver solo la grafica no las opciones, mi idea no es solo ver la grafica cuando eses estancado sino que sea ccesiblek siempre, que ponga en el boton grafica o resultadols o algo asi"
  - Every exercise card in the session has a "Progreso" button that opens a bottom sheet: exercise name, "Últimas N sesiones" (plus " · K sin mejorar" in amber when the latest K ≥ 3 sessions did not beat the best before them), toggle "1RM estimado" | "Peso máximo" (1RM default), line chart with each session's value and date, tiles "Primer registro", "Actual", "Progresión" (+kg and +%), close button "Cerrar". No stagnation options.
  - 1RM estimated with the same Epley formula the backend uses for PRs; value per session = best set.
  - Bodyweight exercise: one metric, max reps per session (assumption). No history → empty message (assumption: "Aún no hay sesiones de este ejercicio.").
- **Out of scope**: changing the reps of the user's routines in production to the range tops (separate authorization).

## Tasks

| ID | Specs | Route | Status | Evidence |
|----|-------|-------|--------|----------|
| T1 | S1 pure rules (lib) + tests | inline (no writer reason) | done | cc61a40 (with T2); RED import error → GREEN 12 tests |
| T2 | S1-S3 session UI (banner, pre-fill, markings, dismiss) + tests | inline (shares WorkoutSessionPage with T3) | done | cc61a40; RED 6 failing → GREEN 7; suite 697 passed (1 old subtitle assertion updated to the range), tsc and eslint clean; RDD assess 618e546..cc61a40: medium, review_due false (under_budget, 729 lines) |
| T3 | S4 progress sheet + "Progreso" button + tests | inline (shares WorkoutSessionPage with T2) | done | 6b79600; RED import error + 5 failing → GREEN 7 lib + 5 page tests; suite 709 passed, tsc clean, eslint 1 pre-existing warning (ProtectedRoute), `npm run build` OK; RDD assess 618e546..6b79600: medium, review_due false (under_budget, 1359 lines) |

Risk: none (frontend only, no stored data or contract change; the pre-fill change in SetRow is the requested behavior). Actual 1359 changed lines over 11 paths (T1+T2 729, T3 634).

## Log

- L1 (2026-12-10) "vale, impleméntalo todo" — after the design conversation summarized in S1-S4 (mockups at the canvas above).
- L2 (2026-12-10) Explorer map: `/exercises/last-sets` picks the latest set per set number across sessions with no status filter (it can mix sessions and include the in-progress one), so the hints read GET /sessions?status=completed (16 weeks, `useCompletedSessionsSince`), whose logs carry the catalog `exercise_id` actually done (swap-aware). The chart uses the same query. No backend change. Epley is `kg × (1 + reps / 30)` (backend estimated_one_rep_max.py), not implemented in the frontend yet.
- L3 (2026-12-10) T1+T2 cc61a40: `lib/progression.ts` (repRange, latestSessionSets, progressionHint), `ProgressionHintBanner`, `useDismissedHints` (localStorage `gymjam:dismissed-hints:<session>`, best effort), NumericInput `mark` ('proposal' | 'flame', `data-mark`) and `badge`, SetRow marks while the value is the proposal and the field is untouched and unlogged, card subtitle "N series · bottom-top reps" (from the approved mockup), flame keyframes in index.css with prefers-reduced-motion. The hint covers planned sets only; extra sets keep the last-set suggestion.
- L4 (2026-12-10) T3 6b79600: `lib/exerciseProgress.ts` (Epley `estimatedOneRepMax`, `exerciseProgress` best value per session oldest first, latest 8 sessions, reps when no weight was logged; `sessionsWithoutImprovement`), `ProgressChartSheet` (dialog "Progreso de X", toggle with aria-pressed, SVG role img "<métrica> de las últimas N sesiones", amber stalled tail on the 1RM/reps view, tiles), "Progreso" button first in every card's button row (that row now always renders). Stalling is judged on the 1RM (reps for bodyweight) whatever metric is shown. Not checked in the real app in a browser (tests, typecheck and build only). Merge, push and deploy pending the user's decision; changing prod routine reps to range tops stays out of scope.
- L5 (2026-12-10) "si" (merge, push, deploy) + SSH password given by the user. main fast-forwarded 618e546..4a7bcd9 and pushed; prod 618e546 → 4a7bcd9, frontend only rebuilt (no backend change, no migration, no backup needed); /api/health 200; the bundle contains "Toca subir peso", "Hoy: +1 repetición por serie", "Cerrar aviso", "Progreso de", "sin mejorar" and the CSS has `set-input-flicker`. Helper script removed. Pending: prod routine reps to range tops (needs authorization).
