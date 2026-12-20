import type { Entry } from './index';

export type RarityTier = 'none' | 'common' | 'rare' | 'epic' | 'legendary' | 'mythic';

export type DayRating = {
  day: string;
  score: number;
  xp: number;
  rarity: RarityTier;
  rarityLabel: string;
  highlights: string[];
};

export type GamificationBadge = {
  id: string;
  title: string;
  subtitle: string;
  unlocked: boolean;
  rarity: Exclude<RarityTier, 'none'>;
};

export type GamificationSummary = {
  byDay: Record<string, DayRating>;
  totalXp: number;
  level: number;
  xpInLevel: number;
  xpForNextLevel: number;
  progressPct: number;
  currentStreak: number;
  bestStreak: number;
  rarityCounts: Record<Exclude<RarityTier, 'none'>, number>;
  badges: GamificationBadge[];
};

export const RARITY_LABEL: Record<RarityTier, string> = {
  none: 'Bez záznamu',
  common: 'Discord Mod',
  rare: 'Gaučák v zácviku',
  epic: 'Ego Lifter',
  legendary: 'Gym Rat',
  mythic: 'GigaChad',
};

export function levelRankTitle(level: number): string {
  if (level <= 2) return 'Discord Mod';
  if (level <= 4) return 'Gaučák v zácviku';
  if (level <= 7) return 'Ego Lifter';
  if (level <= 11) return 'Gym Rat';
  if (level <= 16) return 'Iron Addict';
  return 'GigaChad';
}

function addDaysIso(iso: string, delta: number): string {
  const dt = new Date(iso + 'T12:00:00Z');
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

export function evaluateDay(day: string, dayEntries: readonly Entry[]): DayRating {
  const realEntries = dayEntries.filter((e) => e.kind !== 'planner' && e.kind !== 'template');
  if (realEntries.length === 0) {
    return {
      day,
      score: 0,
      xp: 0,
      rarity: 'none',
      rarityLabel: RARITY_LABEL.none,
      highlights: [],
    };
  }

  let score = 0;
  let xp = 0;
  const highlights: string[] = [];

  const hasDoneWorkout = realEntries.some((e) => e.kind === 'workout' && Boolean(e.ended));
  const workSetsCount = realEntries.filter(
    (e) => e.kind === 'set' && e.setType !== 'warmup',
  ).length;
  const mobilityCount = realEntries.filter((e) => e.kind === 'mobility').length;
  const hasSleep = realEntries.some(
    (e) => e.kind === 'sleep' && typeof e.value === 'number' && Number.isFinite(e.value),
  );
  const foods = realEntries.filter((e) => e.kind === 'food');
  const completeFoods = foods.filter(
    (e) =>
      typeof e.kcal === 'number' &&
      typeof e.protein === 'number' &&
      typeof e.carbs === 'number' &&
      typeof e.fat === 'number',
  );
  const hasMeasure = realEntries.some(
    (e) => (e.kind === 'height' || e.kind === 'mass') && typeof e.value === 'number',
  );

  // Positive-habit XP only — NEVER penalizes lack of caloric deficit or weight targets.
  if (hasDoneWorkout) {
    score += 35;
    xp += 50;
    highlights.push('Dokončený trénink');
  } else if (workSetsCount > 0) {
    score += 20;
    xp += 25;
    highlights.push(`${workSetsCount} prac. sérií`);
  }

  if (mobilityCount > 0) {
    score += 20;
    xp += 25;
    highlights.push(`Mobilita (${mobilityCount})`);
  }

  if (hasSleep) {
    score += 15;
    xp += 20;
    highlights.push('Zapsaný spánek');
  }

  if (foods.length > 0) {
    score += 15;
    xp += 15;
    highlights.push(`Strava (${foods.length})`);
    if (completeFoods.length >= 2) {
      score += 10;
      xp += 15;
      highlights.push('Úplné údaje o jídlech');
    }
  }

  if (hasMeasure) {
    score += 5;
    xp += 10;
    highlights.push('Měření těla');
  }

  const finalScore = Math.min(100, score);
  const rarity: RarityTier =
    finalScore >= 95
      ? 'mythic'
      : finalScore >= 80
        ? 'legendary'
        : finalScore >= 60
          ? 'epic'
          : finalScore >= 35
            ? 'rare'
            : finalScore >= 1
              ? 'common'
              : 'none';

  return {
    day,
    score: finalScore,
    xp,
    rarity,
    rarityLabel: RARITY_LABEL[rarity],
    highlights,
  };
}

export function computeGamification(
  all: readonly Entry[],
  today: string,
): GamificationSummary {
  const grouped = new Map<string, Entry[]>();
  let totalWorkoutsDone = 0;
  let totalMobility = 0;
  let totalFoods = 0;

  for (const e of all) {
    if (e.kind === 'planner' || e.kind === 'template') continue;
    if (e.day > today) continue;
    const arr = grouped.get(e.day) ?? [];
    arr.push(e);
    grouped.set(e.day, arr);
    if (e.kind === 'workout' && e.ended) totalWorkoutsDone += 1;
    if (e.kind === 'mobility') totalMobility += 1;
    if (e.kind === 'food') totalFoods += 1;
  }

  const byDay: Record<string, DayRating> = {};
  const rarityCounts: GamificationSummary['rarityCounts'] = {
    common: 0,
    rare: 0,
    epic: 0,
    legendary: 0,
    mythic: 0,
  };

  let totalXp = 0;
  const activeDays: string[] = [];

  for (const [day, list] of grouped.entries()) {
    const r = evaluateDay(day, list);
    byDay[day] = r;
    totalXp += r.xp;
    if (r.rarity !== 'none') {
      rarityCounts[r.rarity] += 1;
      activeDays.push(day);
    }
  }

  activeDays.sort();

  // Best streak
  let bestStreak = 0;
  let run = 0;
  let prev = '';
  for (const d of activeDays) {
    if (prev && addDaysIso(prev, 1) === d) run += 1;
    else run = 1;
    if (run > bestStreak) bestStreak = run;
    prev = d;
  }

  // Current streak (from today, or yesterday if today not logged yet)
  let currentStreak = 0;
  let cursor = byDay[today] && byDay[today].rarity !== 'none' ? today : addDaysIso(today, -1);
  while (byDay[cursor] && byDay[cursor].rarity !== 'none') {
    currentStreak += 1;
    cursor = addDaysIso(cursor, -1);
  }

  // Level curve: level N starts at 90 * (N-1)^2 XP
  const level = Math.floor(Math.sqrt(totalXp / 90)) + 1;
  const curLevelStart = 90 * (level - 1) * (level - 1);
  const nextLevelStart = 90 * level * level;
  const xpInLevel = Math.max(0, totalXp - curLevelStart);
  const xpForNextLevel = Math.max(90, nextLevelStart - curLevelStart);
  const progressPct = Math.min(100, Math.round((xpInLevel / xpForNextLevel) * 100));

  const badges: GamificationBadge[] = [
    {
      id: 'first_workout',
      title: 'První trénink',
      subtitle: 'Dokončený 1. trénink',
      unlocked: totalWorkoutsDone >= 1,
      rarity: 'common',
    },
    {
      id: 'streak_7',
      title: '7denní série',
      subtitle: 'Aktivní celý týden v kuse',
      unlocked: bestStreak >= 7,
      rarity: 'rare',
    },
    {
      id: 'workouts_10',
      title: 'Desítka',
      subtitle: '10 dokončených tréninků',
      unlocked: totalWorkoutsDone >= 10,
      rarity: 'epic',
    },
    {
      id: 'first_legendary',
      title: 'Legendární den',
      subtitle: 'Skóre dne 80+ bodů',
      unlocked: rarityCounts.legendary + rarityCounts.mythic >= 1,
      rarity: 'legendary',
    },
    {
      id: 'mobility_15',
      title: 'Mistr postoje',
      subtitle: '15 záznamů mobility',
      unlocked: totalMobility >= 15,
      rarity: 'epic',
    },
    {
      id: 'food_50',
      title: 'Důsledný deník',
      subtitle: '50 zapsaných jídel',
      unlocked: totalFoods >= 50,
      rarity: 'mythic',
    },
  ];

  return {
    byDay,
    totalXp,
    level,
    xpInLevel,
    xpForNextLevel,
    progressPct,
    currentStreak,
    bestStreak,
    rarityCounts,
    badges,
  };
}
