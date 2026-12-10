import { screen, waitFor, within, act, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../test/test-utils';
import { WorkoutSessionPage } from './WorkoutSessionPage';
import { useAuthStore } from '../store/authStore';
import { useNavigate } from 'react-router-dom';

vi.mock('../lib/api', async (orig) => ({
  ...(await orig()),
  apiFetch: vi.fn(),
}));

// Control URL params from tests
vi.mock('react-router-dom', async (orig) => {
  const actual = await orig<typeof import('react-router-dom')>();
  return {
    ...actual,
    useParams: vi.fn(() => ({ workoutId: 'w1', dayId: 'day1' })),
    useNavigate: vi.fn(() => vi.fn()),
  };
});

// Deterministic guides: the real Spanish content is checked in exerciseGuides.test.ts.
const { GUIDE_BY_EXERCISE } = vi.hoisted(() => {
  const leverage = {
    id: 'Leverage_Chest_Press',
    level: 'beginner',
    primaryMuscles: ['chest'],
    secondaryMuscles: ['triceps', 'shoulders'],
    steps: ['Siéntate con la espalda apoyada.', 'Empuja las asas hasta extender los brazos.', 'Vuelve despacio.'],
    photos: ['/exercise-guides/Leverage_Chest_Press/0.webp', '/exercise-guides/Leverage_Chest_Press/1.webp'],
    photoAspect: '3 / 2',
    credit: 'Fotos y pasos: Free Exercise DB (dominio público)',
    creditUrl: null,
  };
  const machine = {
    ...leverage,
    id: 'Machine_Bench_Press',
    photos: ['/exercise-guides/Machine_Bench_Press/0.webp', '/exercise-guides/Machine_Bench_Press/1.webp'],
  };
  // Written by us: steps without photos.
  const own = { ...leverage, id: 'dumbbell-fly', photos: [], credit: null };
  // Written by us, with one licensed photo.
  const ownWithPhoto = {
    ...leverage,
    id: 'barbell-row',
    photos: ['/exercise-guides/barbell-row/0.webp'],
    credit: 'Foto: Autora, CC BY 2.0, redimensionada.',
    creditUrl: 'https://creativecommons.org/licenses/by/2.0/deed.es',
  };
  return {
    GUIDE_BY_EXERCISE: {
      'chest-press-plate-loaded': leverage,
      'chest-press-selectorized': machine,
      e3: own,
      e4: ownWithPhoto,
    } as Record<string, unknown>,
  };
});
vi.mock('../data/exerciseGuides', async (orig) => ({
  ...(await orig()),
  getExerciseGuide: (exerciseId: string) => GUIDE_BY_EXERCISE[exerciseId] ?? null,
}));

import { apiFetch } from '../lib/api';
const mockApiFetch = apiFetch as ReturnType<typeof vi.fn>;

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

// started_at is set fresh in beforeEach so it always reflects the current test run time
let STARTED_AT: string;

const WORKOUT_FIXTURE = {
  id: 'w1',
  name: 'Push Pull Legs',
  description: null,
  is_active: true,
  training_days: [
    {
      id: 'day1',
      day_of_week: 'monday',
      order: 0,
      exercises: [
        // Non-bodyweight exercise — has a weight stepper
        {
          id: 'we1',
          exercise_id: 'e1',
          order: 1,
          sets: 3,
          reps_per_set: 10,
          weight_kg: 80,
        },
        // Bodyweight exercise — no weight stepper
        {
          id: 'we2',
          exercise_id: 'e2',
          order: 2,
          sets: 2,
          reps_per_set: 12,
          weight_kg: null,
        },
      ],
    },
  ],
};

function makeSessionFixture() {
  return {
    id: 'sess1',
    workout_id: 'w1',
    training_day_id: 'day1',
    started_at: STARTED_AT,
    status: 'in_progress',
    completed_at: null,
    logs: [],
  };
}

const EXERCISES_FIXTURE = [
  { id: 'e1', name: 'Press banca', muscle_group: 'Pecho', is_bodyweight: false },
  { id: 'e2', name: 'Dominadas', muscle_group: 'Espalda', is_bodyweight: true },
  { id: 'e3', name: 'Aperturas con mancuernas', muscle_group: 'Pecho', is_bodyweight: false },
  { id: 'e4', name: 'Remo con barra', muscle_group: 'Espalda', is_bodyweight: false },
  { id: 'chest-press-plate-loaded', name: 'Press pecho en máquina (discos)', muscle_group: 'Pecho', is_bodyweight: false },
  { id: 'chest-press-selectorized', name: 'Press pecho en máquina (placas)', muscle_group: 'Pecho', is_bodyweight: false },
];

const PREFS_FIXTURE = {
  id: 'u1',
  email: 'test@example.com',
  created_at: '2026-01-01T00:00:00Z',
  rest_seconds: 90,
  units: 'kg',
};

function mockApi(
  overrides: {
    sessions?: unknown[];
    prefs?: unknown;
    postSession?: unknown;
    lastSets?: unknown[];
  } = {},
) {
  mockApiFetch.mockImplementation((path: string, options?: RequestInit) => {
    if (path === '/auth/me') {
      return Promise.resolve(overrides.prefs ?? PREFS_FIXTURE);
    }
    if (path.startsWith('/workouts/w1/days/day1/sessions')) {
      if (options?.method === 'POST') {
        return Promise.resolve(overrides.postSession ?? makeSessionFixture());
      }
      // GET — returns history (empty by default so we see the pre-start state)
      return Promise.resolve(overrides.sessions ?? []);
    }
    if (path.startsWith('/workouts')) {
      return Promise.resolve(WORKOUT_FIXTURE);
    }
    if (path.startsWith('/exercises/last-sets')) {
      return Promise.resolve(overrides.lastSets ?? []);
    }
    if (path.startsWith('/exercises')) {
      return Promise.resolve(EXERCISES_FIXTURE);
    }
    return Promise.resolve(undefined);
  });
}

/** Start a session in the UI and wait for exercise cards to appear. */
async function startSession() {
  const user = userEvent.setup();
  mockApi();
  renderWithProviders(<WorkoutSessionPage />);

  // Wait for pre-start state
  const startBtn = await screen.findByRole('button', { name: /Iniciar sesión/ });
  await user.click(startBtn);

  // Wait for exercise blocks to render
  await screen.findByText('Press banca');
  return user;
}

/** Simulate the phone locking (page hidden) or unlocking (page visible). */
function setPageHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (hidden ? 'hidden' : 'visible'),
  });
  act(() => { document.dispatchEvent(new Event('visibilitychange')); });
}

beforeEach(() => {
  STARTED_AT = new Date(Date.now() - 75_000).toISOString();
  useAuthStore.setState({
    token: 'token',
    user: { id: 'u1', email: 'test@example.com', created_at: '2026-01-01T00:00:00Z', rest_seconds: 90, units: 'kg' as const },
  });
});

afterEach(() => {
  vi.clearAllMocks();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('WorkoutSessionPage', () => {
  it('renders the live timer in mm:ss format after session start', async () => {
    await startSession();

    // Verify the element exists and shows the expected mm:ss format.
    await waitFor(() => {
      const timerEl = screen.getByLabelText('Tiempo transcurrido');
      expect(timerEl).toBeInTheDocument();
      expect(timerEl.textContent).toMatch(/^\d{2}:\d{2}$/);
    });
  });

  it('counts the session time from the server start time', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    try {
      await startSession();

      await waitFor(() => {
        expect(screen.getByLabelText('Tiempo transcurrido')).toHaveTextContent('01:15');
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps counting the session time while the screen is locked', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    try {
      await startSession();
      await waitFor(() => {
        expect(screen.getByLabelText('Tiempo transcurrido')).toHaveTextContent('01:15');
      });

      setPageHidden(true);
      // The browser freezes intervals while locked: only the clock moves.
      vi.setSystemTime(Date.now() + 10 * 60_000);
      setPageHidden(false);

      expect(screen.getByLabelText('Tiempo transcurrido')).toHaveTextContent('11:15');
    } finally {
      setPageHidden(false);
      vi.useRealTimers();
    }
  });

  it('shows 0/N progress when no sets are done at session start', async () => {
    await startSession();

    // Total sets = 3 (we1) + 2 (we2) = 5
    expect(screen.getByText(/0\/5 series/)).toBeInTheDocument();
    // Progress bar should exist
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '5');
  });

  it('updates reps on typing a new value into the input', async () => {
    const user = await startSession();

    // Find the reps input group for Serie 1 of the first exercise
    const repsGroups = screen.getAllByRole('group', {
      name: /Repeticiones, serie 1/,
    });
    expect(repsGroups.length).toBeGreaterThan(0);

    const repsInput = within(repsGroups[0]).getByRole('textbox') as HTMLInputElement;

    await user.clear(repsInput);
    await user.type(repsInput, '12');
    await user.tab(); // blur to commit

    expect(repsInput.value).toBe('12');
  });

  it('updates weight on typing a new value into the input (default units kg)', async () => {
    const user = await startSession();

    // Find the weight input group for Serie 1 of the non-bodyweight exercise
    const weightGroups = screen.getAllByRole('group', {
      name: /Peso kg, serie 1/,
    });
    expect(weightGroups.length).toBeGreaterThan(0);

    const weightInput = within(weightGroups[0]).getByRole('textbox') as HTMLInputElement;

    await user.clear(weightInput);
    await user.type(weightInput, '20');
    await user.tab(); // blur to commit

    expect(weightInput.value).toBe('20');
  });

  it.each(['12,5', '12.5'])('accepts a decimal weight typed as %s and logs it', async (typed) => {
    const user = await startSession();
    const weightInput = within(screen.getAllByRole('group', { name: /Peso kg, serie 1/ })[0]).getByRole(
      'textbox',
    ) as HTMLInputElement;

    await user.clear(weightInput);
    await user.type(weightInput, typed);
    await user.tab(); // blur to commit

    expect(weightInput.value).toBe('12,5');
    await user.click(screen.getAllByRole('button', { name: 'Marcar serie 1 como hecha' })[0]);
    const post = mockApiFetch.mock.calls.find(([path, options]) => path === '/sessions/sess1/logs' && options?.method === 'POST');
    expect(JSON.parse(post?.[1]?.body as string).weight_kg).toBe(12.5);
  });

  it('hides the weight stepper for bodyweight exercises', async () => {
    await startSession();

    // Weight groups for Dominadas (e2, bodyweight) should NOT exist
    const weightGroupsForBodyweight = screen.queryAllByRole('group', {
      name: /Peso kg, serie.*Dominadas/,
    });
    expect(weightGroupsForBodyweight).toHaveLength(0);

    // "Peso corporal" placeholder text should be visible
    const bodyweightLabels = screen.getAllByText('Peso corporal');
    expect(bodyweightLabels.length).toBeGreaterThan(0);
  });

  it('renders exercises in plan order, not by muscle group', async () => {
    // The fixture has Press banca (Pecho, order=1) before Dominadas (Espalda, order=2).
    // Reversing the order in the day payload verifies the component sorts by `order`,
    // not by insertion order or muscle group.
    const user = userEvent.setup();
    mockApiFetch.mockImplementation((path: string, options?: RequestInit) => {
      if (path === '/auth/me') return Promise.resolve(PREFS_FIXTURE);
      if (path.startsWith('/workouts/w1/days/day1/sessions')) {
        if (options?.method === 'POST') return Promise.resolve(makeSessionFixture());
        return Promise.resolve([]);
      }
      if (path.startsWith('/workouts')) {
        return Promise.resolve({
          ...WORKOUT_FIXTURE,
          training_days: [
            {
              ...WORKOUT_FIXTURE.training_days[0],
              exercises: [
                // Reversed insertion order: Dominadas first in array, but order=2
                { id: 'we2', exercise_id: 'e2', order: 2, sets: 2, reps_per_set: 12, weight_kg: null },
                // Press banca second in array, but order=1
                { id: 'we1', exercise_id: 'e1', order: 1, sets: 3, reps_per_set: 10, weight_kg: 80 },
              ],
            },
          ],
        });
      }
      if (path.startsWith('/exercises')) return Promise.resolve(EXERCISES_FIXTURE);
      return Promise.resolve(undefined);
    });

    renderWithProviders(<WorkoutSessionPage />);
    const startBtn = await screen.findByRole('button', { name: /Iniciar sesión/ });
    await user.click(startBtn);

    await screen.findByText('Press banca');

    const exerciseHeadings = screen.getAllByRole('heading', { level: 3 });
    const names = exerciseHeadings.map((h) => h.textContent ?? '');
    const pressIndex = names.findIndex((n) => n.includes('Press banca'));
    const dominadasIndex = names.findIndex((n) => n.includes('Dominadas'));

    expect(pressIndex).toBeGreaterThanOrEqual(0);
    expect(dominadasIndex).toBeGreaterThanOrEqual(0);
    expect(pressIndex).toBeLessThan(dominadasIndex);
  });
});

// ---------------------------------------------------------------------------
// Rest timer
// ---------------------------------------------------------------------------

/** Opens the rest timer panel (assumes session is already active).
 *  The page renders two "Abrir cronómetro" buttons (header + floating FAB),
 *  so we click the first one found. */
async function openTimer(user: ReturnType<typeof userEvent.setup>) {
  const clockBtns = await screen.findAllByRole('button', { name: 'Abrir cronómetro' });
  await user.click(clockBtns[0]);
  await screen.findByText('Cronómetro');
}

describe('Rest Timer — panel open/close', () => {
  it('clock button is not visible before session starts', async () => {
    mockApi();
    renderWithProviders(<WorkoutSessionPage />);
    await screen.findByRole('button', { name: /Iniciar sesión/ });
    expect(screen.queryByRole('button', { name: 'Abrir cronómetro' })).not.toBeInTheDocument();
  });

  it('clock button appears after session starts', async () => {
    await startSession();
    // Both the header button and the floating FAB render with this label.
    const btns = screen.getAllByRole('button', { name: 'Abrir cronómetro' });
    expect(btns.length).toBeGreaterThanOrEqual(1);
  });

  it('opens the timer panel on clock button click', async () => {
    const user = await startSession();
    await openTimer(user);
    expect(screen.getByText('Cronómetro')).toBeInTheDocument();
  });

  it('closes the panel with the X button', async () => {
    const user = await startSession();
    await openTimer(user);
    await user.click(screen.getByRole('button', { name: 'Cerrar cronómetro' }));
    expect(screen.queryByText('Cronómetro')).not.toBeInTheDocument();
  });
});

describe('Rest Timer — initial state', () => {
  it('shows 1:30 as default time (90 s preset)', async () => {
    const user = await startSession();
    await openTimer(user);
    expect(screen.getByLabelText('Tiempo del cronómetro')).toHaveTextContent('1:30');
  });

  it('shows "En pausa" status initially', async () => {
    const user = await startSession();
    await openTimer(user);
    expect(screen.getByText('En pausa')).toBeInTheDocument();
  });

  it('shows Iniciar button initially', async () => {
    const user = await startSession();
    await openTimer(user);
    expect(screen.getByRole('button', { name: 'Iniciar' })).toBeInTheDocument();
  });

  it('renders the four preset buttons in rest mode', async () => {
    const user = await startSession();
    await openTimer(user);
    for (const label of ['1:00', '1:30', '2:00', '3:00']) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }
  });
});

describe('Rest Timer — controls', () => {
  it('toggles to Pausar and "En marcha" when started', async () => {
    const user = await startSession();
    await openTimer(user);
    await user.click(screen.getByRole('button', { name: 'Iniciar' }));
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeInTheDocument();
    expect(screen.getByText('En marcha')).toBeInTheDocument();
  });

  it('pauses the timer and shows Iniciar again', async () => {
    const user = await startSession();
    await openTimer(user);
    await user.click(screen.getByRole('button', { name: 'Iniciar' }));
    await user.click(screen.getByRole('button', { name: 'Pausar' }));
    expect(screen.getByRole('button', { name: 'Iniciar' })).toBeInTheDocument();
    expect(screen.getByText('En pausa')).toBeInTheDocument();
  });

  it('preset button changes the timer display', async () => {
    const user = await startSession();
    await openTimer(user);
    await user.click(screen.getByRole('button', { name: '2:00' }));
    expect(screen.getByLabelText('Tiempo del cronómetro')).toHaveTextContent('2:00');
  });

  it('reset button restores preset time and stops the timer', async () => {
    const user = await startSession();
    await openTimer(user);
    await user.click(screen.getByRole('button', { name: '2:00' }));
    await user.click(screen.getByRole('button', { name: 'Iniciar' }));
    await user.click(screen.getByRole('button', { name: 'Reiniciar cronómetro' }));
    expect(screen.getByRole('button', { name: 'Iniciar' })).toBeInTheDocument();
    expect(screen.getByLabelText('Tiempo del cronómetro')).toHaveTextContent('2:00');
  });

  it('switching to Ascendente hides preset buttons and shows 0:00', async () => {
    const user = await startSession();
    await openTimer(user);
    await user.click(screen.getByRole('button', { name: 'Ascendente' }));
    expect(screen.queryByRole('button', { name: '1:00' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Tiempo del cronómetro')).toHaveTextContent('0:00');
  });
});

// NOTE: vi.useFakeTimers fakes setInterval/clearInterval only (not setTimeout, so waitFor still works).
// Advancing fake time fires BOTH the rest timer interval AND the session elapsed-timer interval.
// Tests assert only on rest-timer state — elapsed-timer interference is harmless but present.
// Future changes to session-elapsed timer logic must account for this dual-interval behavior.
describe('Rest Timer — countdown (fake timers)', () => {
  // Fake the clock and setInterval only, so setTimeout (used by waitFor/findBy) stays real.
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] }); });
  afterEach(() => {
    setPageHidden(false);
    vi.useRealTimers();
  });

  it('keeps counting down while the screen is locked', async () => {
    const user = await startSession();
    await openTimer(user);
    await user.click(screen.getByRole('button', { name: 'Iniciar' }));

    setPageHidden(true);
    // The browser freezes intervals while locked: only the clock moves.
    vi.setSystemTime(Date.now() + 30_000);
    setPageHidden(false);

    expect(screen.getByLabelText('Tiempo del cronómetro')).toHaveTextContent('1:00');
  });

  it('ascending mode keeps counting while the screen is locked', async () => {
    const user = await startSession();
    await openTimer(user);
    await user.click(screen.getByRole('button', { name: 'Ascendente' }));
    await user.click(screen.getByRole('button', { name: 'Iniciar' }));

    setPageHidden(true);
    vi.setSystemTime(Date.now() + 30_000);
    setPageHidden(false);

    expect(screen.getByLabelText('Tiempo del cronómetro')).toHaveTextContent('0:30');
  });

  it('counts down after starting', async () => {
    const user = await startSession();
    await openTimer(user);
    await user.click(screen.getByRole('button', { name: 'Iniciar' }));
    act(() => { vi.advanceTimersByTime(5000); });
    await waitFor(() => {
      expect(screen.getByLabelText('Tiempo del cronómetro')).toHaveTextContent('1:25');
    });
  });

  it('shows "¡Descanso completo!" and Reiniciar when countdown ends', async () => {
    const user = await startSession();
    await openTimer(user);
    await user.click(screen.getByRole('button', { name: '1:00' }));
    await user.click(screen.getByRole('button', { name: 'Iniciar' }));
    act(() => { vi.advanceTimersByTime(60_000); });
    await waitFor(() => {
      expect(screen.getByText('¡Descanso completo!')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Reiniciar' })).toBeInTheDocument();
  });

  it('"Reiniciar" after completion resets and starts again', async () => {
    const user = await startSession();
    await openTimer(user);
    await user.click(screen.getByRole('button', { name: '1:00' }));
    await user.click(screen.getByRole('button', { name: 'Iniciar' }));
    act(() => { vi.advanceTimersByTime(60_000); });
    await waitFor(() => screen.getByText('¡Descanso completo!'));
    await user.click(screen.getByRole('button', { name: 'Reiniciar' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Pausar' })).toBeInTheDocument();
    });
    expect(screen.getByLabelText('Tiempo del cronómetro')).toHaveTextContent('1:00');
  });

  it('ascending mode counts up', async () => {
    const user = await startSession();
    await openTimer(user);
    await user.click(screen.getByRole('button', { name: 'Ascendente' }));
    await user.click(screen.getByRole('button', { name: 'Iniciar' }));
    act(() => { vi.advanceTimersByTime(5000); });
    await waitFor(() => {
      expect(screen.getByLabelText('Tiempo del cronómetro')).toHaveTextContent('0:05');
    });
  });
});

// ---------------------------------------------------------------------------
// Exercise swap — replace a planned exercise for this session only
// ---------------------------------------------------------------------------

type SwapFixture = { workout_exercise_id: string; exercise_id: string };

/** Resume an in-progress session whose swaps live on a fake server. */
async function resumeSession(
  initial: {
    swaps?: SwapFixture[];
    logs?: unknown[];
    history?: unknown[];
    lastSets?: unknown[] | Promise<unknown[]> | (() => Promise<unknown[]>);
    workout?: typeof WORKOUT_FIXTURE;
    exercises?: typeof EXERCISES_FIXTURE;
    swapError?: Error;
    cardio?: { id: string; [field: string]: unknown }[];
    extras?: { id: string; exercise_id: string }[];
    bodyWeight?: { measured_on: string; weight_kg: number }[];
    // duration_seconds the server reports when the session is completed.
    completedDurationSeconds?: number;
    // Completed sessions of any day, as GET /sessions?status=completed lists them.
    completedHistory?: unknown[];
  } = {},
) {
  const live = {
    ...makeSessionFixture(),
    logs: initial.logs ?? [],
    swaps: initial.swaps ?? [],
    cardio: initial.cardio ?? [],
    extras: initial.extras ?? [],
  };
  sessionStorage.setItem('gymjam:active-session:w1:day1', 'sess1');
  mockApiFetch.mockImplementation((path: string, options?: RequestInit) => {
    if (path === '/auth/me') return Promise.resolve(PREFS_FIXTURE);
    if (path === '/sessions/sess1/cardio' && options?.method === 'POST') {
      const entry = { id: `c${live.cardio.length + 1}`, ...JSON.parse(options.body as string) };
      live.cardio = [...live.cardio, entry];
      return Promise.resolve(entry);
    }
    if (path === '/users/me/body-weight') return Promise.resolve(initial.bodyWeight ?? []);
    if (path === '/sessions/sess1/complete' && options?.method === 'POST') {
      Object.assign(live, {
        status: 'completed',
        completed_at: new Date().toISOString(),
        duration_seconds: initial.completedDurationSeconds ?? 3600,
      });
      return Promise.resolve({ ...live });
    }
    if (path === '/sessions/sess1/extras' && options?.method === 'POST') {
      const extra = { id: `x${live.extras.length + 1}`, ...JSON.parse(options.body as string) };
      live.extras = [...live.extras, extra];
      return Promise.resolve(extra);
    }
    const extraPath = path.match(/^\/sessions\/sess1\/extras\/(\w+)$/);
    if (extraPath && options?.method === 'DELETE') {
      live.extras = live.extras.filter((e) => e.id !== extraPath[1]);
      return Promise.resolve(undefined);
    }
    if (path === '/sessions/sess1/logs' && options?.method === 'POST') {
      const body = JSON.parse(options.body as string);
      if (body.session_extra_exercise_id) {
        const log = { id: `l${live.logs.length + 1}`, session_id: 'sess1', workout_exercise_id: null, ...body };
        live.logs = [...live.logs, log];
        return Promise.resolve(log);
      }
    }
    const swap = path.match(/^\/sessions\/sess1\/exercises\/(\w+)\/swap$/);
    if (swap && options?.method === 'PUT') {
      if (initial.swapError) return Promise.reject(initial.swapError);
      const { exercise_id } = JSON.parse(options.body as string);
      live.swaps = [
        ...live.swaps.filter((s) => s.workout_exercise_id !== swap[1]),
        { workout_exercise_id: swap[1], exercise_id },
      ];
      return Promise.resolve(live);
    }
    if (swap && options?.method === 'DELETE') {
      live.swaps = live.swaps.filter((s) => s.workout_exercise_id !== swap[1]);
      return Promise.resolve(live);
    }
    if (path.startsWith('/workouts/w1/days/day1/sessions')) return Promise.resolve([live, ...(initial.history ?? [])]);
    if (path.startsWith('/sessions?')) {
      const items = initial.completedHistory ?? [];
      return Promise.resolve({ items, total: items.length, page: 1, page_size: 100 });
    }
    if (path.startsWith('/workouts')) return Promise.resolve(initial.workout ?? WORKOUT_FIXTURE);
    if (path.startsWith('/exercises/last-sets')) {
      return typeof initial.lastSets === 'function' ? initial.lastSets() : Promise.resolve(initial.lastSets ?? []);
    }
    if (path.startsWith('/exercises')) return Promise.resolve(initial.exercises ?? EXERCISES_FIXTURE);
    return Promise.resolve(undefined);
  });
  const user = userEvent.setup();
  renderWithProviders(<WorkoutSessionPage />);
  await screen.findByText('Dominadas');
  return user;
}

describe('Treadmill cardio', () => {
  afterEach(() => sessionStorage.clear());

  it('shows the cardio already recorded in the session', async () => {
    await resumeSession({
      cardio: [
        { id: 'c1', duration_minutes: 15, distance_km: null, speed_kmh: 6, incline_percent: 2, calories: null },
      ],
    });

    const section = screen.getByRole('region', { name: 'Cardio en cinta' });
    expect(within(section).getByText('15 min · 6 km/h · pendiente 2 %')).toBeInTheDocument();
  });

  it('adds treadmill cardio on the fly and lists it', async () => {
    const user = await resumeSession();

    await user.click(screen.getByRole('button', { name: 'Añadir cardio' }));
    const dialog = screen.getByRole('dialog', { name: 'Añadir cardio' });
    await user.type(within(dialog).getByLabelText('Minutos'), '20');
    await user.type(within(dialog).getByLabelText('Velocidad (km/h)'), '7,5');
    await user.type(within(dialog).getByLabelText('Calorías (kcal)'), '230');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));

    expect(mockApiFetch).toHaveBeenCalledWith('/sessions/sess1/cardio', {
      method: 'POST',
      body: JSON.stringify({
        duration_minutes: 20,
        distance_km: null,
        speed_kmh: 7.5,
        incline_percent: null,
        calories: 230,
      }),
    });
    const section = screen.getByRole('region', { name: 'Cardio en cinta' });
    expect(await within(section).findByText('20 min · 7,5 km/h · 230 kcal')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('Exercise swap', () => {
  afterEach(() => sessionStorage.clear());

  it('swaps a planned exercise for another catalog exercise', async () => {
    const user = await resumeSession();

    await user.click(screen.getByRole('button', { name: 'Cambiar ejercicio Press banca' }));
    const dialog = screen.getByRole('dialog', { name: 'Cambiar Press banca' });
    // Defaults to the same muscle group and hides the current exercise.
    expect(within(dialog).getByText('Aperturas con mancuernas')).toBeInTheDocument();
    expect(within(dialog).queryByText('Remo con barra')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Press banca')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Todos' }));
    expect(within(dialog).getByText('Remo con barra')).toBeInTheDocument();

    await user.click(within(dialog).getByText('Aperturas con mancuernas'));

    expect(mockApiFetch).toHaveBeenCalledWith('/sessions/sess1/exercises/we1/swap', {
      method: 'PUT',
      body: JSON.stringify({ exercise_id: 'e3' }),
    });
    expect(await screen.findByRole('heading', { name: 'Aperturas con mancuernas' })).toBeInTheDocument();
    expect(screen.getByText('En lugar de Press banca')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows the substitute without the planned weight and can undo the swap', async () => {
    const user = await resumeSession({ swaps: [{ workout_exercise_id: 'we1', exercise_id: 'e3' }] });

    expect(await screen.findByRole('heading', { name: 'Aperturas con mancuernas' })).toBeInTheDocument();
    expect(screen.getByText('En lugar de Press banca')).toBeInTheDocument();
    // The plan's 80 kg belongs to Press banca, not to the substitute.
    const weightGroup = screen.getAllByRole('group', { name: /Peso kg, serie 1/ })[0];
    expect((within(weightGroup).getByRole('textbox') as HTMLInputElement).value).toBe('0');

    await user.click(screen.getByRole('button', { name: 'Deshacer cambio de Aperturas con mancuernas' }));

    expect(mockApiFetch).toHaveBeenCalledWith('/sessions/sess1/exercises/we1/swap', { method: 'DELETE' });
    expect(await screen.findByRole('heading', { name: 'Press banca' })).toBeInTheDocument();
    expect(screen.queryByText('En lugar de Press banca')).not.toBeInTheDocument();
  });

  it('clears a failed swap error when the sheet is closed', async () => {
    const user = await resumeSession({ swapError: new Error('boom') });
    await user.click(screen.getByRole('button', { name: 'Cambiar ejercicio Press banca' }));
    const dialog = screen.getByRole('dialog', { name: 'Cambiar Press banca' });
    await user.click(within(dialog).getByText('Aperturas con mancuernas'));
    await within(dialog).findByText('No se pudo cambiar el ejercicio. Inténtalo de nuevo.');

    await user.click(within(dialog).getByRole('button', { name: 'Cerrar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByText('No se pudo cambiar el ejercicio. Inténtalo de nuevo.')).not.toBeInTheDocument();
  });

  it('does not offer a swap once a set of that exercise is logged', async () => {
    await resumeSession({
      logs: [
        { id: 'l1', session_id: 'sess1', workout_exercise_id: 'we1', set_number: 1, reps_completed: 10, weight_kg: 80 },
      ],
    });

    expect(screen.queryByRole('button', { name: 'Cambiar ejercicio Press banca' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cambiar ejercicio Dominadas' })).toBeInTheDocument();
  });
});

describe('Main exercise', () => {
  afterEach(() => sessionStorage.clear());

  it('highlights the first exercise of the day as the main one', async () => {
    await resumeSession();

    expect(within(screen.getByRole('region', { name: 'Ejercicio Press banca' })).getByText('Principal')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Ejercicio Dominadas' })).queryByText('Principal')).not.toBeInTheDocument();
  });
});

describe('Session completed by the server', () => {
  afterEach(() => sessionStorage.clear());

  it('offers a new session once the server completes the open one for inactivity', async () => {
    const live = { ...makeSessionFixture(), logs: [], swaps: [] as SwapFixture[], completed_at: null as string | null };
    sessionStorage.setItem('gymjam:active-session:w1:day1', 'sess1');
    mockApiFetch.mockImplementation((path: string) => {
      if (path === '/auth/me') return Promise.resolve(PREFS_FIXTURE);
      if (path.startsWith('/workouts/w1/days/day1/sessions')) return Promise.resolve([{ ...live }]);
      if (path.startsWith('/workouts')) return Promise.resolve(WORKOUT_FIXTURE);
      if (path.startsWith('/exercises/last-sets')) return Promise.resolve([]);
      if (path.startsWith('/exercises')) return Promise.resolve(EXERCISES_FIXTURE);
      return Promise.resolve(undefined);
    });
    const { queryClient } = renderWithProviders(<WorkoutSessionPage />);
    await screen.findByText('Dominadas');

    live.status = 'completed';
    live.completed_at = STARTED_AT;
    await act(() => queryClient.invalidateQueries({ queryKey: ['sessions'] }));

    expect(await screen.findByRole('button', { name: /Iniciar sesión/ })).toBeInTheDocument();
    expect(screen.queryByLabelText('Tiempo transcurrido')).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Set suggestions — the latest logged sets of the exercise actually done
// ---------------------------------------------------------------------------

function lastSet(exercise_id: string, set_number: number, reps_completed: number, weight_kg: number | null) {
  return { exercise_id, set_number, reps_completed, weight_kg };
}

function suggestedSet(setNumber: number) {
  const reps = screen.getAllByRole('group', { name: `Repeticiones, serie ${setNumber}` })[0];
  const weight = screen.getAllByRole('group', { name: `Peso kg, serie ${setNumber}` })[0];
  return {
    reps: (within(reps).getByRole('textbox') as HTMLInputElement).value,
    weight: (within(weight).getByRole('textbox') as HTMLInputElement).value,
  };
}

describe('Set suggestions from the last time the exercise was done', () => {
  afterEach(() => sessionStorage.clear());

  it('asks for the last sets of the exercises done this session', async () => {
    await resumeSession();

    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith('/exercises/last-sets?exercise_id=e1&exercise_id=e2');
    });
  });

  it('suggests each set from the last sets of its exercise', async () => {
    await resumeSession({ lastSets: [lastSet('e1', 1, 9, 90), lastSet('e1', 2, 8, 92.5)] });

    await waitFor(() => expect(suggestedSet(1)).toEqual({ reps: '9', weight: '90' }));
    expect(suggestedSet(2)).toEqual({ reps: '8', weight: '92,5' });
    // No logged set 3 for this exercise yet: plan values.
    expect(suggestedSet(3)).toEqual({ reps: '10', weight: '80' });
  });

  it('suggests a swapped exercise from its own last sets', async () => {
    await resumeSession({
      swaps: [{ workout_exercise_id: 'we1', exercise_id: 'e3' }],
      lastSets: [lastSet('e1', 1, 9, 90), lastSet('e3', 1, 12, 20)],
    });

    await waitFor(() => expect(suggestedSet(1)).toEqual({ reps: '12', weight: '20' }));
  });

  it('falls back to the plan values when the exercise was never logged', async () => {
    await resumeSession({ lastSets: [] });

    await waitFor(() => expect(mockApiFetch).toHaveBeenCalledWith(expect.stringContaining('/exercises/last-sets')));
    expect(suggestedSet(1)).toEqual({ reps: '10', weight: '80' });
  });

  it('keeps plan values and logging working when the last sets cannot be loaded', async () => {
    const failedLoad = Promise.reject(new Error('down'));
    failedLoad.catch(() => {});
    const user = await resumeSession({ lastSets: () => failedLoad });
    await act(async () => { await failedLoad.catch(() => {}); });

    expect(mockApiFetch).toHaveBeenCalledWith('/exercises/last-sets?exercise_id=e1&exercise_id=e2');
    expect(suggestedSet(1)).toEqual({ reps: '10', weight: '80' });
    await user.click(screen.getAllByRole('button', { name: 'Marcar serie 1 como hecha' })[0]);
    expect(mockApiFetch).toHaveBeenCalledWith('/sessions/sess1/logs', expect.objectContaining({ method: 'POST' }));
  });

  it('never overwrites a logged set with late suggestions', async () => {
    let resolveLastSets: (sets: unknown[]) => void = () => {};
    const lastSets = new Promise<unknown[]>((resolve) => { resolveLastSets = resolve; });
    await resumeSession({
      lastSets,
      logs: [{ id: 'l1', session_id: 'sess1', workout_exercise_id: 'we1', set_number: 1, reps_completed: 10, weight_kg: 40 }],
    });

    await act(async () => { resolveLastSets([lastSet('e1', 1, 9, 90), lastSet('e1', 2, 8, 95)]); });

    await waitFor(() => expect(suggestedSet(2)).toEqual({ reps: '8', weight: '95' }));
    expect(suggestedSet(1)).toEqual({ reps: '10', weight: '40' });
  });

  it('applies suggestions that arrive after the sets are shown, unless the set was edited', async () => {
    let resolveLastSets: (sets: unknown[]) => void = () => {};
    const lastSets = new Promise<unknown[]>((resolve) => { resolveLastSets = resolve; });
    const user = await resumeSession({ lastSets });
    expect(suggestedSet(1)).toEqual({ reps: '10', weight: '80' });
    const set2Weight = within(screen.getAllByRole('group', { name: 'Peso kg, serie 2' })[0]).getByRole('textbox');
    await user.clear(set2Weight);
    await user.type(set2Weight, '70{Enter}');

    await act(async () => { resolveLastSets([lastSet('e1', 1, 9, 90), lastSet('e1', 2, 8, 95)]); });

    await waitFor(() => expect(suggestedSet(1)).toEqual({ reps: '9', weight: '90' }));
    expect(suggestedSet(2).weight).toBe('70');
  });
});

// ---------------------------------------------------------------------------
// Machine twin — one tap to the other machine type of the same exercise
// ---------------------------------------------------------------------------

const VARIANT_WORKOUT = {
  ...WORKOUT_FIXTURE,
  training_days: [
    {
      ...WORKOUT_FIXTURE.training_days[0],
      exercises: [
        { ...WORKOUT_FIXTURE.training_days[0].exercises[0], exercise_id: 'chest-press-plate-loaded' },
        WORKOUT_FIXTURE.training_days[0].exercises[1],
      ],
    },
  ],
};

describe('Switch to the other machine type', () => {
  afterEach(() => sessionStorage.clear());

  it('switches a plate-loaded machine to its selectorized twin in one tap', async () => {
    const user = await resumeSession({ workout: VARIANT_WORKOUT });

    await user.click(await screen.findByRole('button', { name: 'Cambiar a placas' }));

    expect(mockApiFetch).toHaveBeenCalledWith('/sessions/sess1/exercises/we1/swap', {
      method: 'PUT',
      body: JSON.stringify({ exercise_id: 'chest-press-selectorized' }),
    });
    expect(await screen.findByRole('heading', { name: 'Press pecho en máquina (placas)' })).toBeInTheDocument();
    // Back to the planned machine in one tap too; the generic switch stays.
    expect(screen.getByRole('button', { name: 'Cambiar a discos' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cambiar ejercicio Press pecho en máquina (placas)' })).toBeInTheDocument();
  });

  it('switches back to the planned machine in one tap', async () => {
    const user = await resumeSession({
      workout: VARIANT_WORKOUT,
      swaps: [{ workout_exercise_id: 'we1', exercise_id: 'chest-press-selectorized' }],
    });

    await user.click(await screen.findByRole('button', { name: 'Cambiar a discos' }));

    expect(mockApiFetch).toHaveBeenCalledWith('/sessions/sess1/exercises/we1/swap', {
      method: 'PUT',
      body: JSON.stringify({ exercise_id: 'chest-press-plate-loaded' }),
    });
  });

  it('shows a failed machine switch on that exercise', async () => {
    const user = await resumeSession({ workout: VARIANT_WORKOUT, swapError: new Error('boom') });

    await user.click(await screen.findByRole('button', { name: 'Cambiar a placas' }));

    expect(await screen.findByText('No se pudo cambiar el ejercicio. Inténtalo de nuevo.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Press pecho en máquina (discos)' })).toBeInTheDocument();
  });

  it('offers no machine switch when the twin is not in the catalog', async () => {
    const workout = {
      ...VARIANT_WORKOUT,
      training_days: [
        {
          ...VARIANT_WORKOUT.training_days[0],
          exercises: [
            { ...VARIANT_WORKOUT.training_days[0].exercises[0], exercise_id: 'lat-pulldown-plate-loaded' },
            VARIANT_WORKOUT.training_days[0].exercises[1],
          ],
        },
      ],
    };
    const exercises = [
      ...EXERCISES_FIXTURE,
      { id: 'lat-pulldown-plate-loaded', name: 'Jalón (discos)', muscle_group: 'Espalda', is_bodyweight: false },
    ];
    await resumeSession({ workout, exercises });

    await screen.findByRole('heading', { name: 'Jalón (discos)' });
    expect(screen.queryByRole('button', { name: /Cambiar a (placas|discos)/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cambiar ejercicio Jalón (discos)' })).toBeInTheDocument();
  });

  it('offers no machine switch for exercises without a twin or with logged sets', async () => {
    await resumeSession({
      workout: VARIANT_WORKOUT,
      logs: [
        { id: 'l1', session_id: 'sess1', workout_exercise_id: 'we1', set_number: 1, reps_completed: 10, weight_kg: 40 },
      ],
    });

    await screen.findByRole('heading', { name: 'Press pecho en máquina (discos)' });
    expect(screen.queryByRole('button', { name: /Cambiar a (placas|discos)/ })).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// How-to guide — photos and steps of the exercise done in the slot
// ---------------------------------------------------------------------------

describe('How-to guide', () => {
  afterEach(() => sessionStorage.clear());

  it('opens the how-to sheet with photos, muscles, level and steps', async () => {
    const user = await resumeSession({ workout: VARIANT_WORKOUT });

    await user.click(await screen.findByRole('button', { name: 'Cómo se hace: Press pecho en máquina (discos)' }));

    const dialog = screen.getByRole('dialog', { name: 'Cómo se hace: Press pecho en máquina (discos)' });
    expect(within(dialog).getByRole('heading', { name: 'Press pecho en máquina (discos)' })).toBeInTheDocument();
    expect(within(dialog).getByRole('img', { name: 'Posición inicial' })).toHaveAttribute(
      'src',
      '/exercise-guides/Leverage_Chest_Press/0.webp',
    );
    expect(within(dialog).getByRole('img', { name: 'Posición final' })).toHaveAttribute(
      'src',
      '/exercise-guides/Leverage_Chest_Press/1.webp',
    );
    expect(within(dialog).getByText('1 · Inicio')).toBeInTheDocument();
    expect(within(dialog).getByText('2 · Final')).toBeInTheDocument();
    const muscles = within(dialog).getByRole('list', { name: 'Músculos' });
    expect(within(muscles).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Pecho',
      'Tríceps',
      'Hombros',
      'Principiante',
    ]);
    const steps = within(dialog).getByRole('list', { name: 'Pasos' });
    expect(within(steps).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '1Siéntate con la espalda apoyada.',
      '2Empuja las asas hasta extender los brazos.',
      '3Vuelve despacio.',
    ]);
    expect(within(dialog).getByText('Fotos y pasos: Free Exercise DB (dominio público)')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Entendido' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes the how-to sheet with the close button and by tapping outside', async () => {
    const user = await resumeSession({ workout: VARIANT_WORKOUT });

    await user.click(await screen.findByRole('button', { name: 'Cómo se hace: Press pecho en máquina (discos)' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cómo se hace: Press pecho en máquina (discos)' }));
    await user.click(screen.getByRole('dialog'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows no photo on the session card', async () => {
    await resumeSession({ workout: VARIANT_WORKOUT });

    const card = await screen.findByRole('region', { name: 'Ejercicio Press pecho en máquina (discos)' });
    expect(card.querySelector('img')).toBeNull();
  });

  it('offers no how-to for an exercise without a guide', async () => {
    await resumeSession({ workout: VARIANT_WORKOUT });

    await screen.findByRole('heading', { name: 'Dominadas' });
    expect(screen.queryByRole('button', { name: 'Cómo se hace: Dominadas' })).not.toBeInTheDocument();
  });

  it('shows the guide of the swapped-in exercise', async () => {
    const user = await resumeSession({
      workout: VARIANT_WORKOUT,
      swaps: [{ workout_exercise_id: 'we1', exercise_id: 'chest-press-selectorized' }],
    });

    await user.click(await screen.findByRole('button', { name: 'Cómo se hace: Press pecho en máquina (placas)' }));

    expect(
      within(screen.getByRole('dialog', { name: 'Cómo se hace: Press pecho en máquina (placas)' })).getByRole('img', {
        name: 'Posición inicial',
      }),
    ).toHaveAttribute('src', '/exercise-guides/Machine_Bench_Press/0.webp');
  });

  it('keeps the how-to once a set of that exercise is logged', async () => {
    await resumeSession({
      workout: VARIANT_WORKOUT,
      logs: [
        { id: 'l1', session_id: 'sess1', workout_exercise_id: 'we1', set_number: 1, reps_completed: 10, weight_kg: 80 },
      ],
    });

    expect(await screen.findByRole('button', { name: 'Cómo se hace: Press pecho en máquina (discos)' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cambiar ejercicio Press pecho en máquina (discos)' })).not.toBeInTheDocument();
  });

  it('shows a photo of each exercise in the swap sheet, or a placeholder without one', async () => {
    const user = await resumeSession({ workout: VARIANT_WORKOUT });

    await user.click(await screen.findByRole('button', { name: 'Cambiar ejercicio Press pecho en máquina (discos)' }));

    const dialog = screen.getByRole('dialog', { name: 'Cambiar Press pecho en máquina (discos)' });
    const withGuide = within(dialog).getByRole('button', { name: /Press pecho en máquina \(placas\)/ });
    expect(withGuide.querySelector('img')).toHaveAttribute('src', '/exercise-guides/Machine_Bench_Press/0.webp');
    const withoutGuide = within(dialog).getByRole('button', { name: /Press banca/ });
    expect(withoutGuide.querySelector('img')).toBeNull();
    expect(within(withoutGuide).getByText('Sin foto todavía')).toBeInTheDocument();
  });
});

describe('How-to guide without photos', () => {
  afterEach(() => sessionStorage.clear());

  it('shows the steps without photos or the Free Exercise DB credit', async () => {
    const user = await resumeSession({ swaps: [{ workout_exercise_id: 'we1', exercise_id: 'e3' }] });

    await user.click(await screen.findByRole('button', { name: 'Cómo se hace: Aperturas con mancuernas' }));

    const dialog = screen.getByRole('dialog', { name: 'Cómo se hace: Aperturas con mancuernas' });
    expect(within(within(dialog).getByRole('list', { name: 'Pasos' })).getAllByRole('listitem')).toHaveLength(3);
    expect(within(dialog).queryByRole('img')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('1 · Inicio')).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/Free Exercise DB/)).not.toBeInTheDocument();
  });

  it('keeps the placeholder in the swap sheet for an exercise without photos', async () => {
    const user = await resumeSession({ workout: VARIANT_WORKOUT });

    await user.click(await screen.findByRole('button', { name: 'Cambiar ejercicio Press pecho en máquina (discos)' }));

    const row = within(screen.getByRole('dialog')).getByRole('button', { name: /Aperturas con mancuernas/ });
    expect(row.querySelector('img')).toBeNull();
    expect(within(row).getByText('Sin foto todavía')).toBeInTheDocument();
  });
});

describe('How-to guide with a licensed photo', () => {
  afterEach(() => sessionStorage.clear());

  it('shows a single photo and links its attribution to the license', async () => {
    const user = await resumeSession({ swaps: [{ workout_exercise_id: 'we1', exercise_id: 'e4' }] });

    await user.click(await screen.findByRole('button', { name: 'Cómo se hace: Remo con barra' }));

    const dialog = screen.getByRole('dialog', { name: 'Cómo se hace: Remo con barra' });
    expect(within(dialog).getAllByRole('img')).toHaveLength(1);
    expect(within(dialog).getByRole('img', { name: 'Cómo se hace' })).toHaveAttribute(
      'src',
      '/exercise-guides/barbell-row/0.webp',
    );
    expect(within(dialog).queryByText('1 · Inicio')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Foto: Autora, CC BY 2.0, redimensionada.' })).toHaveAttribute(
      'href',
      'https://creativecommons.org/licenses/by/2.0/deed.es',
    );
  });
});

// ---------------------------------------------------------------------------
// Extra exercises — catalog exercises done on top of the routine, this session only
// ---------------------------------------------------------------------------

function exerciseHeadings() {
  return screen
    .getAllByRole('region', { name: /^Ejercicio / })
    .map((block) => within(block).getByRole('heading', { level: 3 }).textContent);
}

describe('Extra exercises', () => {
  afterEach(() => sessionStorage.clear());

  it('adds a catalog exercise from the "Añadir ejercicio" button after the routine exercises', async () => {
    const user = await resumeSession();

    await user.click(screen.getByRole('button', { name: 'Añadir ejercicio' }));
    const sheet = await screen.findByRole('dialog', { name: 'Añadir ejercicio' });
    // The whole catalog, also the exercises already in the routine.
    expect(within(sheet).getByRole('button', { name: /Press banca/ })).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: /Remo con barra/ }));

    expect(mockApiFetch).toHaveBeenCalledWith('/sessions/sess1/extras', {
      method: 'POST',
      body: JSON.stringify({ exercise_id: 'e4' }),
    });
    await waitFor(() => expect(exerciseHeadings()).toEqual(['Press banca', 'Dominadas', 'Remo con barra']));
    expect(screen.queryByRole('dialog', { name: 'Añadir ejercicio' })).not.toBeInTheDocument();
  });

  it('shows an extra with 3 sets of 10 reps, no swap and no main badge', async () => {
    await resumeSession({ extras: [{ id: 'x1', exercise_id: 'e4' }] });

    const extra = await screen.findByRole('region', { name: 'Ejercicio Remo con barra' });
    expect(within(extra).getAllByRole('button', { name: /^Marcar serie \d como hecha$/ })).toHaveLength(3);
    expect(within(extra).getByText(/3 series · 6-10 reps/)).toBeInTheDocument();
    expect(within(extra).queryByRole('button', { name: /^Cambiar/ })).not.toBeInTheDocument();
    expect(within(extra).queryByText('Principal')).not.toBeInTheDocument();
    // Progress counts the extra's sets: 3 + 2 planned + 3 extra.
    expect(screen.getByText('0/8 series')).toBeInTheDocument();
  });

  it('logs a set of an extra exercise against the extra, not a routine slot', async () => {
    const user = await resumeSession({ extras: [{ id: 'x1', exercise_id: 'e4' }] });
    const extra = await screen.findByRole('region', { name: 'Ejercicio Remo con barra' });

    await user.click(within(extra).getByRole('button', { name: 'Marcar serie 1 como hecha' }));

    expect(mockApiFetch).toHaveBeenCalledWith('/sessions/sess1/logs', {
      method: 'POST',
      body: JSON.stringify({ session_extra_exercise_id: 'x1', set_number: 1, reps_completed: 10, weight_kg: 0 }),
    });
    expect(await within(extra).findByRole('button', { name: 'Desmarcar serie 1' })).toBeInTheDocument();
  });

  it('keeps logging routine sets against their slot', async () => {
    const user = await resumeSession({ extras: [{ id: 'x1', exercise_id: 'e4' }] });
    const bench = screen.getByRole('region', { name: 'Ejercicio Press banca' });

    await user.click(within(bench).getByRole('button', { name: 'Marcar serie 1 como hecha' }));

    expect(mockApiFetch).toHaveBeenCalledWith('/sessions/sess1/logs', {
      method: 'POST',
      body: JSON.stringify({ workout_exercise_id: 'we1', set_number: 1, reps_completed: 10, weight_kg: 80 }),
    });
  });

  it('shows the sets already logged for an extra when the session is resumed', async () => {
    await resumeSession({
      extras: [{ id: 'x1', exercise_id: 'e4' }],
      logs: [
        { id: 'l1', session_id: 'sess1', workout_exercise_id: null, session_extra_exercise_id: 'x1', set_number: 1, reps_completed: 8, weight_kg: 50 },
      ],
    });

    const extra = await screen.findByRole('region', { name: 'Ejercicio Remo con barra' });
    expect(within(extra).getByRole('button', { name: 'Desmarcar serie 1' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Ejercicio Press banca' })).queryByRole('button', { name: 'Desmarcar serie 1' })).not.toBeInTheDocument();
  });

  it('suggests an extra from the last sets of its exercise', async () => {
    await resumeSession({ extras: [{ id: 'x1', exercise_id: 'e4' }], lastSets: [lastSet('e4', 1, 12, 45)] });

    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith('/exercises/last-sets?exercise_id=e1&exercise_id=e2&exercise_id=e4');
    });
    const extra = screen.getByRole('region', { name: 'Ejercicio Remo con barra' });
    await waitFor(() => {
      expect((within(within(extra).getByRole('group', { name: 'Repeticiones, serie 1' })).getByRole('textbox') as HTMLInputElement).value).toBe('12');
    });
  });

  it('removes an extra added by mistake while it has no logged sets', async () => {
    const user = await resumeSession({ extras: [{ id: 'x1', exercise_id: 'e4' }] });

    await user.click(await screen.findByRole('button', { name: 'Quitar Remo con barra' }));

    expect(mockApiFetch).toHaveBeenCalledWith('/sessions/sess1/extras/x1', { method: 'DELETE' });
    await waitFor(() => expect(exerciseHeadings()).toEqual(['Press banca', 'Dominadas']));
  });

  it('offers no remove for an extra with logged sets', async () => {
    await resumeSession({
      extras: [{ id: 'x1', exercise_id: 'e4' }],
      logs: [
        { id: 'l1', session_id: 'sess1', workout_exercise_id: null, session_extra_exercise_id: 'x1', set_number: 1, reps_completed: 8, weight_kg: 50 },
      ],
    });

    await screen.findByRole('region', { name: 'Ejercicio Remo con barra' });
    expect(screen.queryByRole('button', { name: 'Quitar Remo con barra' })).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Calories burned — shown when the session is completed
// ---------------------------------------------------------------------------

describe('Calories burned when completing the session', () => {
  afterEach(() => sessionStorage.clear());

  it('shows the calories, the kilos moved and the session time, and leaves only on "Continuar"', async () => {
    const navigate = vi.fn();
    vi.mocked(useNavigate).mockReturnValue(navigate);
    const user = await resumeSession({
      // Newest weigh-in on or before today: 80 kg is the one used.
      bodyWeight: [{ measured_on: '2020-01-02', weight_kg: 80 }, { measured_on: '2020-01-01', weight_kg: 85 }],
      logs: [
        { id: 'l1', session_id: 'sess1', workout_exercise_id: 'we1', session_extra_exercise_id: null, set_number: 1, reps_completed: 10, weight_kg: 80 },
        { id: 'l2', session_id: 'sess1', workout_exercise_id: 'we1', session_extra_exercise_id: null, set_number: 2, reps_completed: 8, weight_kg: 82.5 },
        { id: 'l3', session_id: 'sess1', workout_exercise_id: 'we2', session_extra_exercise_id: null, set_number: 1, reps_completed: 12, weight_kg: null },
      ],
      completedDurationSeconds: 70 * 60,
    });

    await user.click(screen.getByRole('button', { name: 'Completar sesión' }));

    const tooltip = await screen.findByRole('dialog', { name: 'Calorías de la sesión' });
    expect(within(tooltip).getByRole('group', { name: 'Calorías' })).toHaveTextContent('≈ 327kcal');
    // 10 × 80 + 8 × 82.5; the bodyweight set adds nothing.
    expect(within(tooltip).getByRole('group', { name: 'Kilos movidos' })).toHaveTextContent('1460kg movidos');
    expect(within(tooltip).getByRole('group', { name: 'Tiempo' })).toHaveTextContent('1h 10minTiempo');
    expect(within(tooltip).getByText('Pesas ≈ 327 kcal')).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();

    await user.click(within(tooltip).getByRole('button', { name: 'Continuar' }));

    expect(navigate).toHaveBeenCalledWith('/workouts/w1');
  });

  it('adds the cardio of the session to the weights', async () => {
    const user = await resumeSession({
      bodyWeight: [{ measured_on: '2026-11-29', weight_kg: 80 }],
      cardio: [{ id: 'c1', duration_minutes: 10, distance_km: null, speed_kmh: 6, incline_percent: null, calories: 120 }],
      completedDurationSeconds: 70 * 60,
    });

    await user.click(screen.getByRole('button', { name: 'Completar sesión' }));

    const tooltip = await screen.findByRole('dialog', { name: 'Calorías de la sesión' });
    expect(within(tooltip).getByRole('group', { name: 'Calorías' })).toHaveTextContent('≈ 400kcal');
    expect(within(tooltip).getByText('Pesas ≈ 280 kcal · Cardio ≈ 120 kcal')).toBeInTheDocument();
  });

  it('without a weigh-in counts the cardio written down and asks for the weight', async () => {
    const user = await resumeSession({
      cardio: [{ id: 'c1', duration_minutes: 20, distance_km: null, speed_kmh: null, incline_percent: null, calories: 150 }],
    });

    await user.click(screen.getByRole('button', { name: 'Completar sesión' }));

    const tooltip = await screen.findByRole('dialog', { name: 'Calorías de la sesión' });
    expect(within(tooltip).getByRole('group', { name: 'Calorías' })).toHaveTextContent('≈ 150kcal');
    expect(within(tooltip).getByText('Cardio ≈ 150 kcal')).toBeInTheDocument();
    expect(within(tooltip).getByText('Registra tu peso en Perfil para estimar las pesas.')).toBeInTheDocument();
  });

  it('says there is nothing to estimate without a weigh-in or cardio calories', async () => {
    const user = await resumeSession();

    await user.click(screen.getByRole('button', { name: 'Completar sesión' }));

    const tooltip = await screen.findByRole('dialog', { name: 'Calorías de la sesión' });
    expect(within(tooltip).getByRole('group', { name: 'Calorías' })).toHaveTextContent('—kcal');
    expect(within(tooltip).getByText('No hay datos para estimar las calorías.')).toBeInTheDocument();
    expect(within(tooltip).getByText('Registra tu peso en Perfil para estimar las pesas.')).toBeInTheDocument();
    expect(within(tooltip).queryByText(/^(Pesas|Cardio) ≈/)).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Progression hints — double progression from the exercise's last session
// ---------------------------------------------------------------------------

/** A completed session of the history with [exercise, set, reps, kg] logs. */
function completedSession(id: string, startedAt: string, logs: [string, number, number, number | null][]) {
  return {
    id,
    workout_id: 'w1',
    training_day_id: 'day1',
    workout_name: 'Push Pull Legs',
    day_of_week: 'MONDAY',
    started_at: startedAt,
    completed_at: startedAt,
    status: 'completed',
    duration_seconds: 3600,
    pr_count: 0,
    records: [],
    cardio: [],
    logs: logs.map(([exerciseId, set, reps, kg], i) => ({
      id: `${id}-${i}`,
      workout_exercise_id: null,
      exercise_id: exerciseId,
      exercise_name: exerciseId,
      muscle_group: null,
      set_number: set,
      reps_completed: reps,
      weight_kg: kg,
    })),
  };
}

// Press banca (3 × 6-10) reached the top in every set; Dominadas (2 × 8-12) did 9 and 8.
const TOP_REACHED_HISTORY = [
  completedSession('h1', '2026-12-01T06:30:00Z', [
    ['e1', 1, 8, 75],
    ['e1', 2, 8, 75],
    ['e1', 3, 8, 75],
  ]),
  completedSession('h2', '2026-12-08T06:30:00Z', [
    ['e1', 1, 10, 80],
    ['e1', 2, 10, 80],
    ['e1', 3, 10, 80],
    ['e2', 1, 9, null],
    ['e2', 2, 8, null],
  ]),
];

function exerciseCard(name: string) {
  return screen.getByRole('region', { name: `Ejercicio ${name}` });
}

function setField(card: HTMLElement, field: 'Repeticiones' | 'Peso kg', setNumber: number) {
  return within(card).getByRole('group', { name: `${field}, serie ${setNumber}` });
}

const fieldValue = (group: HTMLElement) => (within(group).getByRole('textbox') as HTMLInputElement).value;

describe('Progression hints', () => {
  afterEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it('asks to add weight once every set reached the top, proposing the bottom reps and marking the weight', async () => {
    // The per-set last sets disagree: the hint follows the latest completed session.
    await resumeSession({ completedHistory: TOP_REACHED_HISTORY, lastSets: [lastSet('e1', 1, 7, 70)] });

    const card = exerciseCard('Press banca');
    expect(await within(card).findByText('Toca subir peso')).toBeInTheDocument();
    expect(
      within(card).getByText(
        'La última vez: 10 · 10 · 10 con 80 kg. Pon el peso nuevo y apunta a 6 reps. Si el salto es grande, súbelo solo en la primera serie.',
      ),
    ).toBeInTheDocument();
    for (const setNumber of [1, 2, 3]) {
      expect(fieldValue(setField(card, 'Repeticiones', setNumber))).toBe('6');
      expect(setField(card, 'Repeticiones', setNumber)).toHaveAttribute('data-mark', 'proposal');
      expect(fieldValue(setField(card, 'Peso kg', setNumber))).toBe('80');
      expect(setField(card, 'Peso kg', setNumber)).toHaveAttribute('data-mark', 'flame');
    }
  });

  it('adds one rep per set below the top and marks those reps with +1', async () => {
    await resumeSession({ completedHistory: TOP_REACHED_HISTORY });

    const card = exerciseCard('Dominadas');
    expect(await within(card).findByText('Hoy: +1 repetición por serie')).toBeInTheDocument();
    expect(within(card).getByText('La última vez: 9 · 8.')).toBeInTheDocument();
    expect(fieldValue(setField(card, 'Repeticiones', 1))).toBe('10');
    expect(fieldValue(setField(card, 'Repeticiones', 2))).toBe('9');
    expect(setField(card, 'Repeticiones', 1)).toHaveAttribute('data-mark', 'proposal');
    expect(within(card).getAllByText('+1')).toHaveLength(2);
  });

  it('shows the range of the routine reps under each exercise', async () => {
    await resumeSession();

    expect(within(exerciseCard('Press banca')).getByText('Pecho · 3 series · 6-10 reps')).toBeInTheDocument();
    expect(within(exerciseCard('Dominadas')).getByText('Espalda · 2 series · 8-12 reps')).toBeInTheDocument();
  });

  it('drops the mark of a field the user edits and of a set already logged', async () => {
    const user = await resumeSession({
      completedHistory: TOP_REACHED_HISTORY,
      logs: [
        { id: 'l1', session_id: 'sess1', workout_exercise_id: 'we1', set_number: 1, reps_completed: 7, weight_kg: 85 },
      ],
    });

    const card = exerciseCard('Press banca');
    await within(card).findByText('Toca subir peso');
    expect(setField(card, 'Peso kg', 1)).not.toHaveAttribute('data-mark');
    expect(setField(card, 'Repeticiones', 1)).not.toHaveAttribute('data-mark');

    const weight2 = within(setField(card, 'Peso kg', 2)).getByRole('textbox');
    await user.clear(weight2);
    await user.type(weight2, '85');
    await user.tab();

    expect(setField(card, 'Peso kg', 2)).not.toHaveAttribute('data-mark');
    expect(setField(card, 'Repeticiones', 2)).toHaveAttribute('data-mark', 'proposal');
    expect(setField(card, 'Peso kg', 3)).toHaveAttribute('data-mark', 'flame');
  });

  it('closes the hint with its X for the rest of the session, keeping the marks', async () => {
    const user = await resumeSession({ completedHistory: TOP_REACHED_HISTORY });

    const card = exerciseCard('Press banca');
    await within(card).findByText('Toca subir peso');
    await user.click(within(card).getByRole('button', { name: 'Cerrar aviso' }));

    expect(within(card).queryByText('Toca subir peso')).not.toBeInTheDocument();
    expect(setField(card, 'Peso kg', 1)).toHaveAttribute('data-mark', 'flame');
    // The other exercise keeps its hint.
    expect(within(exerciseCard('Dominadas')).getByText('Hoy: +1 repetición por serie')).toBeInTheDocument();
  });

  it('keeps a closed hint closed when the session is opened again', async () => {
    const user = await resumeSession({ completedHistory: TOP_REACHED_HISTORY });
    await user.click(await within(exerciseCard('Press banca')).findByRole('button', { name: 'Cerrar aviso' }));
    cleanup();

    await resumeSession({ completedHistory: TOP_REACHED_HISTORY });

    const card = exerciseCard('Press banca');
    await within(exerciseCard('Dominadas')).findByText('Hoy: +1 repetición por serie');
    expect(within(card).queryByText('Toca subir peso')).not.toBeInTheDocument();
    expect(setField(card, 'Peso kg', 1)).toHaveAttribute('data-mark', 'flame');
  });

  it('gives no hint when the latest session missed a planned set, keeping the last-set suggestions', async () => {
    await resumeSession({
      completedHistory: [
        completedSession('h1', '2026-12-08T06:30:00Z', [
          ['e1', 1, 10, 80],
          ['e1', 2, 10, 80],
        ]),
      ],
      lastSets: [lastSet('e1', 1, 9, 77.5)],
    });

    const card = exerciseCard('Press banca');
    await waitFor(() => expect(fieldValue(setField(card, 'Repeticiones', 1))).toBe('9'));
    expect(fieldValue(setField(card, 'Peso kg', 1))).toBe('77,5');
    expect(within(card).queryByText('Toca subir peso')).not.toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Cerrar aviso' })).not.toBeInTheDocument();
    expect(setField(card, 'Repeticiones', 1)).not.toHaveAttribute('data-mark');
  });
});

// ---------------------------------------------------------------------------
// Exercise progress — chart of the exercise's latest completed sessions
// ---------------------------------------------------------------------------

// Press banca: 1RM 40 → 42.3 → 44.3, then three sessions without beating 44.3.
const PROGRESS_HISTORY = [
  completedSession('p1', '2026-11-03T06:30:00Z', [['e1', 1, 10, 30]]),
  completedSession('p2', '2026-11-10T06:30:00Z', [['e1', 1, 9, 32.5]]),
  completedSession('p3', '2026-11-17T06:30:00Z', [['e1', 1, 8, 35]]),
  completedSession('p4', '2026-11-24T06:30:00Z', [['e1', 1, 8, 35]]),
  completedSession('p5', '2026-12-01T06:30:00Z', [
    ['e1', 1, 7, 35],
    ['e2', 1, 7, null],
  ]),
  completedSession('p6', '2026-12-08T06:30:00Z', [
    ['e1', 1, 8, 35],
    ['e2', 1, 8, null],
    ['e2', 2, 9, null],
  ]),
];

describe('Exercise progress', () => {
  afterEach(() => sessionStorage.clear());

  it('opens the progress of an exercise from its card, with the estimated 1RM by default', async () => {
    const user = await resumeSession({ completedHistory: PROGRESS_HISTORY });

    await user.click(within(exerciseCard('Press banca')).getByRole('button', { name: 'Progreso de Press banca' }));

    const dialog = screen.getByRole('dialog', { name: 'Progreso de Press banca' });
    expect(within(dialog).getByText('Últimas 6 sesiones')).toBeInTheDocument();
    expect(within(dialog).getByText('· 3 sin mejorar')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '1RM estimado' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(dialog).getByRole('img', { name: '1RM estimado de las últimas 6 sesiones' })).toBeInTheDocument();
    expect(within(dialog).getByText('40,0 kg')).toBeInTheDocument();
    expect(within(dialog).getByText('44,3 kg')).toBeInTheDocument();
    expect(within(dialog).getByText('+4,3 kg')).toBeInTheDocument();
    expect(within(dialog).getByText('+11 %')).toBeInTheDocument();
  });

  it('switches the chart to the heaviest weight of each session', async () => {
    const user = await resumeSession({ completedHistory: PROGRESS_HISTORY });
    await user.click(within(exerciseCard('Press banca')).getByRole('button', { name: 'Progreso de Press banca' }));
    const dialog = screen.getByRole('dialog', { name: 'Progreso de Press banca' });

    await user.click(within(dialog).getByRole('button', { name: 'Peso máximo' }));

    expect(within(dialog).getByRole('button', { name: 'Peso máximo' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(dialog).getByRole('img', { name: 'Peso máximo de las últimas 6 sesiones' })).toBeInTheDocument();
    expect(within(dialog).getByText('30 kg')).toBeInTheDocument();
    expect(within(dialog).getByText('+5 kg')).toBeInTheDocument();
    expect(within(dialog).getByText('+17 %')).toBeInTheDocument();
    // Stalling is judged on the estimated 1RM, whatever the chart shows.
    expect(within(dialog).getByText('· 3 sin mejorar')).toBeInTheDocument();
  });

  it('closes the progress with Cerrar', async () => {
    const user = await resumeSession({ completedHistory: PROGRESS_HISTORY });
    await user.click(within(exerciseCard('Press banca')).getByRole('button', { name: 'Progreso de Press banca' }));

    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cerrar' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('tracks the most reps of a bodyweight exercise, without the metric switch', async () => {
    const user = await resumeSession({ completedHistory: PROGRESS_HISTORY });

    await user.click(within(exerciseCard('Dominadas')).getByRole('button', { name: 'Progreso de Dominadas' }));

    const dialog = screen.getByRole('dialog', { name: 'Progreso de Dominadas' });
    expect(within(dialog).getByText('Últimas 2 sesiones')).toBeInTheDocument();
    expect(within(dialog).getByRole('img', { name: 'Repeticiones máximas de las últimas 2 sesiones' })).toBeInTheDocument();
    expect(within(dialog).getByText('7 reps')).toBeInTheDocument();
    expect(within(dialog).getByText('9 reps')).toBeInTheDocument();
    expect(within(dialog).getByText('+2 reps')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Peso máximo' })).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/sin mejorar/)).not.toBeInTheDocument();
  });

  it('is on every exercise card and says so when the exercise has no sessions yet', async () => {
    const user = await resumeSession();

    expect(screen.getAllByRole('button', { name: /^Progreso de / })).toHaveLength(2);
    await user.click(within(exerciseCard('Press banca')).getByRole('button', { name: 'Progreso de Press banca' }));

    const dialog = screen.getByRole('dialog', { name: 'Progreso de Press banca' });
    expect(await within(dialog).findByText('Aún no hay sesiones de este ejercicio.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('img')).not.toBeInTheDocument();
  });
});
