import type { Entry } from './index';

function estimateE1rm(kg: number, reps: number): number {
  if (!Number.isFinite(kg) || !Number.isFinite(reps) || kg <= 0 || reps <= 0) return 0;
  if (reps === 1) return kg;
  return kg * (1 + Math.min(reps, 30) / 30);
}

export type WorkoutRecordSummary = {
  totalRecords: number;
  byMove: Record<string, number>;
};

export function countWorkoutRecords(
  workoutId: string,
  allEntries: readonly Entry[],
): WorkoutRecordSummary {
  const workout = allEntries.find((e) => e.id === workoutId && e.kind === 'workout');
  if (!workout) return { totalRecords: 0, byMove: {} };

  const targetSets = allEntries
    .filter((e) => e.kind === 'set' && e.session === workoutId && e.setType !== 'warmup')
    .sort((a, b) => a.created - b.created);

  if (targetSets.length === 0) return { totalRecords: 0, byMove: {} };

  // Build historical bests strictly before this workout
  type MoveBest = {
    hasHistory: boolean;
    kg: number;
    e1rm: number;
    setVol: number;
    seconds: number;
    km: number;
  };

  const bests = new Map<string, MoveBest>();
  const ensure = (key: string): MoveBest => {
    let b = bests.get(key);
    if (!b) {
      b = { hasHistory: false, kg: 0, e1rm: 0, setVol: 0, seconds: 0, km: 0 };
      bests.set(key, b);
    }
    return b;
  };

  for (const e of allEntries) {
    if (e.kind !== 'set' || e.session === workoutId || e.setType === 'warmup') continue;
    if (e.created >= workout.created) continue;
    const key = e.name.trim().toLowerCase();
    if (!key) continue;
    const b = ensure(key);
    b.hasHistory = true;
    const kg = typeof e.kg === 'number' && Number.isFinite(e.kg) ? e.kg : 0;
    const reps = typeof e.reps === 'number' && Number.isFinite(e.reps) ? e.reps : 0;
    const sec = typeof e.seconds === 'number' && Number.isFinite(e.seconds) ? e.seconds : 0;
    const km = typeof e.km === 'number' && Number.isFinite(e.km) ? e.km : 0;
    if (kg > b.kg) b.kg = kg;
    if (kg > 0 && reps > 0) {
      const e1 = estimateE1rm(kg, reps);
      if (e1 > b.e1rm) b.e1rm = e1;
      const vol = kg * reps;
      if (vol > b.setVol) b.setVol = vol;
    }
    if (sec > b.seconds) b.seconds = sec;
    if (km > b.km) b.km = km;
  }

  let totalRecords = 0;
  const byMove: Record<string, number> = {};
  const firstRecordedMoves = new Set<string>();

  for (const st of targetSets) {
    const key = st.name.trim().toLowerCase();
    if (!key) continue;
    const kg = typeof st.kg === 'number' && Number.isFinite(st.kg) ? st.kg : 0;
    const reps = typeof st.reps === 'number' && Number.isFinite(st.reps) ? st.reps : 0;
    const sec = typeof st.seconds === 'number' && Number.isFinite(st.seconds) ? st.seconds : 0;
    const km = typeof st.km === 'number' && Number.isFinite(st.km) ? st.km : 0;
    const isValid = kg > 0 || reps > 0 || sec > 0 || km > 0;
    if (!isValid) continue;

    const b = ensure(key);
    if (!b.hasHistory) {
      if (!firstRecordedMoves.has(key)) {
        firstRecordedMoves.add(key);
        byMove[st.name] = (byMove[st.name] ?? 0) + 1;
        totalRecords += 1;
      }
      if (kg > b.kg) b.kg = kg;
      if (kg > 0 && reps > 0) {
        b.e1rm = Math.max(b.e1rm, estimateE1rm(kg, reps));
        b.setVol = Math.max(b.setVol, kg * reps);
      }
      if (sec > b.seconds) b.seconds = sec;
      if (km > b.km) b.km = km;
      continue;
    }

    let gained = 0;
    if (kg > 0 && kg > b.kg) {
      b.kg = kg;
      gained += 1;
    }
    if (kg > 0 && reps > 0) {
      const e1 = estimateE1rm(kg, reps);
      if (e1 > b.e1rm) {
        b.e1rm = e1;
        gained += 1;
      }
      const vol = kg * reps;
      if (vol > b.setVol) {
        b.setVol = vol;
        gained += 1;
      }
    }
    if (sec > 0 && sec > b.seconds) {
      b.seconds = sec;
      gained += 1;
    }
    if (km > 0 && km > b.km) {
      b.km = km;
      gained += 1;
    }

    if (gained > 0) {
      byMove[st.name] = (byMove[st.name] ?? 0) + gained;
      totalRecords += gained;
    }
  }

  return { totalRecords, byMove };
}
