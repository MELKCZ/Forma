export type WatchStepsDay = {
  day: string;
  steps: number;
  sourceApp?: string;
};

export type StepsAnalysis = {
  todaySteps: number | null;
  goal: number;
  pctOfGoal: number | null;
  avg7d: number | null;
  total7d: number | null;
  streakDays: number;
  estDistanceKm: number | null;
  estActiveKcal: number | null;
  activityScore: number | null;
  activityLabel: string;
  sourceApp?: string;
  days: { day: string; steps: number | null }[];
  tips: string[];
};

function addDaysIso(iso: string, offset: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + offset));
  return dt.toISOString().slice(0, 10);
}

export function analyzeSteps(opts: {
  history?: readonly WatchStepsDay[];
  todaySteps?: number;
  goal?: number;
  today: string;
}): StepsAnalysis {
  const goal =
    typeof opts.goal === 'number' && Number.isFinite(opts.goal) && opts.goal >= 2000 && opts.goal <= 50000
      ? Math.round(opts.goal)
      : 10000;

  const byDay = new Map<string, { steps: number; sourceApp?: string }>();
  let sourceApp: string | undefined;
  for (const h of opts.history ?? []) {
    if (!h?.day || typeof h.steps !== 'number' || !Number.isFinite(h.steps) || h.steps < 0) continue;
    const prev = byDay.get(h.day);
    if (!prev || h.steps > prev.steps) {
      byDay.set(h.day, { steps: Math.round(h.steps), sourceApp: h.sourceApp });
    }
    if (!sourceApp && h.sourceApp) sourceApp = h.sourceApp;
  }

  if (typeof opts.todaySteps === 'number' && Number.isFinite(opts.todaySteps) && opts.todaySteps >= 0) {
    const prev = byDay.get(opts.today);
    const val = Math.round(opts.todaySteps);
    if (!prev || val >= prev.steps) {
      byDay.set(opts.today, { steps: val, sourceApp: prev?.sourceApp ?? sourceApp });
    }
  }

  const days = Array.from({ length: 7 }, (_, i) => {
    const d = addDaysIso(opts.today, i - 6);
    const hit = byDay.get(d);
    return { day: d, steps: hit ? hit.steps : null };
  });

  const known = days.map((d) => d.steps).filter((s): s is number => s !== null);
  const todayVal = days[6]?.steps ?? null;
  const total7d = known.length > 0 ? known.reduce((a, b) => a + b, 0) : null;
  const avg7d = total7d !== null ? Math.round(total7d / known.length) : null;
  const pctOfGoal = todayVal !== null ? Math.min(200, Math.round((todayVal / goal) * 100)) : null;

  let streakDays = 0;
  for (let i = days.length - 1; i >= 0; i -= 1) {
    const st = days[i].steps;
    if (st !== null && st >= goal) {
      streakDays += 1;
    } else if (i === days.length - 1 && st === null) {
      // If today has not synced yet, keep checking backwards from yesterday
      continue;
    } else {
      break;
    }
  }

  const estDistanceKm =
    todayVal !== null ? Math.round(todayVal * 0.00076 * 100) / 100 : null;
  const estActiveKcal =
    todayVal !== null ? Math.round(todayVal * 0.04) : null;

  let activityScore: number | null = null;
  if (todayVal !== null) {
    const todayRatio = Math.min(1, todayVal / goal);
    const avgRatio = avg7d !== null ? Math.min(1, avg7d / goal) : todayRatio;
    const streakBonus = Math.min(10, streakDays * 2);
    activityScore = Math.max(0, Math.min(100, Math.round(todayRatio * 68 + avgRatio * 22 + streakBonus)));
  } else if (avg7d !== null) {
    activityScore = Math.max(0, Math.min(100, Math.round(Math.min(1, avg7d / goal) * 90)));
  }

  const activityLabel =
    activityScore === null
      ? 'Chybí data'
      : activityScore >= 85
        ? 'Výborná'
        : activityScore >= 65
          ? 'Aktivní'
          : activityScore >= 40
            ? 'Střední'
            : 'Klidný den';

  const tips: string[] = [];
  if (todayVal === null) {
    tips.push('Připoj hodinky přes Health Connect pro automatické načítání kroků za posledních 7 dní.');
  } else if (todayVal < goal) {
    const left = goal - todayVal;
    const mins = Math.max(5, Math.round(left / 100));
    tips.push(`Do denního cíle zbývá ${left.toLocaleString('cs-CZ')} kroků (~${mins} min svižné chůze).`);
  } else {
    tips.push(`Denní cíl ${goal.toLocaleString('cs-CZ')} kroků splněn — skvělá základna pro regeneraci i energii.`);
  }
  if (avg7d !== null && avg7d < 7000) {
    tips.push('Krátká 10minutová procházka po hlavním jídle podporuje trávení a zvedne týdenní průměr.');
  } else if (streakDays >= 3) {
    tips.push(`Držíš sérii ${streakDays} dní nad cílem v řadě.`);
  }

  return {
    todaySteps: todayVal,
    goal,
    pctOfGoal,
    avg7d,
    total7d,
    streakDays,
    estDistanceKm,
    estActiveKcal,
    activityScore,
    activityLabel,
    sourceApp,
    days,
    tips: tips.slice(0, 2),
  };
}
