import type { Entry } from './index';
import type { UserProfileConfig } from './onboarding';

export type SleepStageSummary = {
  deepMin: number;
  remMin: number;
  lightMin: number;
  awakeMin: number;
};

export type WatchSleepSession = {
  startTime: string;
  endTime: string;
  durationHours: number;
  sourceApp?: string;
  stages?: SleepStageSummary;
};

export type SleepAnalysis = {
  targetHours: number;
  lastNightHours: number | null;
  avg7dHours: number | null;
  debtHours7d: number | null;
  consistencyPct: number | null;
  qualityScore: number | null;
  qualityLabel: string;
  recommendedBedtime: string;
  estimatedWakeTime: string;
  bedtimeReason: string;
  latestStages?: SleepStageSummary;
  sourceApp?: string;
  days: { day: string; hours: number | null; fromWatch: boolean }[];
  tips: string[];
};

function addDaysIso(iso: string, offset: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + offset));
  return dt.toISOString().slice(0, 10);
}

function isoDayLocal(tsMs: number): string {
  const d = new Date(tsMs);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatHm(totalMinutes: number): string {
  const wrapped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function roundTo5(minutes: number): number {
  return Math.round(minutes / 5) * 5;
}

export function analyzeSleep(opts: {
  entries: readonly Entry[];
  watchSessions?: readonly WatchSleepSession[];
  profile: UserProfileConfig;
  todayWorkouts?: number;
  todaySets?: number;
  today: string;
}): SleepAnalysis {
  const { entries, profile, today } = opts;
  const watchSessions = opts.watchSessions ?? [];

  // Age-aware target hours (evidence-based general ranges, never medical diagnosis)
  const baseTarget =
    profile.ageYears !== undefined && profile.ageYears < 18
      ? 9.0
      : profile.ageYears !== undefined && profile.ageYears <= 25
        ? 8.0
        : 7.75;
  const highTraining = (opts.todayWorkouts ?? 0) > 0 || (opts.todaySets ?? 0) >= 10;
  const targetHours = Math.round((baseTarget + (highTraining ? 0.5 : 0)) * 100) / 100;

  // Map latest watch session per wake-day
  const watchByDay = new Map<string, WatchSleepSession>();
  for (const ws of watchSessions) {
    const endMs = Date.parse(ws.endTime);
    if (!Number.isFinite(endMs) || !Number.isFinite(ws.durationHours) || ws.durationHours <= 0.5) continue;
    const dKey = isoDayLocal(endMs);
    const prev = watchByDay.get(dKey);
    if (!prev || ws.durationHours > prev.durationHours) {
      watchByDay.set(dKey, ws);
    }
  }

  // Map latest journal sleep entry per day
  const entryByDay = new Map<string, number>();
  for (const e of entries) {
    if (e.kind !== 'sleep' || typeof e.value !== 'number' || !Number.isFinite(e.value) || e.value <= 0) continue;
    entryByDay.set(e.day, e.value);
  }

  const days = Array.from({ length: 7 }, (_, i) => {
    const d = addDaysIso(today, i - 6);
    const ws = watchByDay.get(d);
    if (ws) return { day: d, hours: Math.round(ws.durationHours * 10) / 10, fromWatch: true };
    const manual = entryByDay.get(d);
    if (manual !== undefined) return { day: d, hours: Math.round(manual * 10) / 10, fromWatch: false };
    return { day: d, hours: null, fromWatch: false };
  });

  const knownHours = days.map((d) => d.hours).filter((h): h is number => h !== null);
  const lastNightHours =
    days[6]?.hours ?? (knownHours.length > 0 ? knownHours[knownHours.length - 1] : null);
  const avg7dHours =
    knownHours.length > 0
      ? Math.round((knownHours.reduce((a, b) => a + b, 0) / knownHours.length) * 10) / 10
      : null;

  const debtHours7d =
    knownHours.length > 0
      ? Math.round(
          Math.max(0, knownHours.reduce((acc, h) => acc + (targetHours - h), 0)) * 10,
        ) / 10
      : null;

  // Consistency score based on spread of durations (0-100)
  let consistencyPct: number | null = null;
  if (knownHours.length >= 2) {
    const mean = knownHours.reduce((a, b) => a + b, 0) / knownHours.length;
    const variance =
      knownHours.reduce((acc, h) => acc + (h - mean) * (h - mean), 0) / knownHours.length;
    const std = Math.sqrt(variance);
    consistencyPct = Math.max(0, Math.min(100, Math.round(100 - std * 28)));
  }

  const sortedWatch = [...watchSessions]
    .filter((ws) => Number.isFinite(Date.parse(ws.endTime)) && ws.durationHours > 0.5)
    .sort((a, b) => Date.parse(b.endTime) - Date.parse(a.endTime));
  const latestWatch = sortedWatch[0];
  const latestStages = latestWatch?.stages;

  // Quality score (0-100) combining duration vs target (55%), consistency (20%), stage quality (25% if watch stages exist)
  let qualityScore: number | null = null;
  if (lastNightHours !== null) {
    const durRatio = Math.min(1.08, lastNightHours / Math.max(1, targetHours));
    const durScore =
      lastNightHours <= targetHours + 1.2
        ? Math.min(100, Math.round(durRatio * 100))
        : Math.max(65, Math.round(100 - (lastNightHours - (targetHours + 1.2)) * 12));

    const cons = consistencyPct ?? durScore;

    if (latestStages) {
      const totalMin = latestStages.deepMin + latestStages.remMin + latestStages.lightMin + latestStages.awakeMin;
      if (totalMin > 60) {
        const deepPct = (latestStages.deepMin / totalMin) * 100;
        const remPct = (latestStages.remMin / totalMin) * 100;
        const awakePct = (latestStages.awakeMin / totalMin) * 100;
        const stageScore = Math.max(
          0,
          Math.min(
            100,
            Math.round(
              Math.min(1, deepPct / 18) * 40 +
                Math.min(1, remPct / 22) * 40 +
                Math.max(0, 20 - awakePct * 1.4),
            ),
          ),
        );
        qualityScore = Math.round(durScore * 0.5 + cons * 0.2 + stageScore * 0.3);
      } else {
        qualityScore = Math.round(durScore * 0.72 + cons * 0.28);
      }
    } else {
      qualityScore = Math.round(durScore * 0.72 + cons * 0.28);
    }
  }

  const qualityLabel =
    qualityScore === null
      ? 'Chybí data'
      : qualityScore >= 85
        ? 'Výborná'
        : qualityScore >= 70
          ? 'Dobrá'
          : qualityScore >= 52
            ? 'Průměrná'
            : 'Nízká';

  // Estimate wake time from watch sessions (median/avg local wake minutes), default 07:00 (420 min)
  const wakeMinutesList = sortedWatch
    .slice(0, 7)
    .map((ws) => {
      const d = new Date(Date.parse(ws.endTime));
      return d.getHours() * 60 + d.getMinutes();
    })
    .filter((m) => m >= 240 && m <= 780); // 04:00 - 13:00

  const avgWakeMin =
    wakeMinutesList.length > 0
      ? Math.round(wakeMinutesList.reduce((a, b) => a + b, 0) / wakeMinutesList.length)
      : 420;

  // Debt catch-up capped safely at +45 min per night so schedule never jumps abruptly
  const catchUpMin =
    debtHours7d !== null && debtHours7d > 1 ? Math.min(45, Math.round((debtHours7d / 4) * 60)) : 0;
  const windDownMin = 15;
  const recommendedSleepMin = Math.round(targetHours * 60) + catchUpMin;
  const bedtimeMin = roundTo5(avgWakeMin - recommendedSleepMin - windDownMin);

  const reasonParts: string[] = [`cíl ${targetHours.toFixed(1).replace('.', ',')} h`];
  if (highTraining) reasonParts.push('+30 min regenerace po tréninku');
  if (catchUpMin > 0) reasonParts.push(`+${catchUpMin} min dorovnání dluhu`);
  reasonParts.push('15 min usínání');

  const tips: string[] = [];
  if (debtHours7d !== null && debtHours7d >= 3) {
    tips.push(`Za poslední týden máš spánkový dluh ~${debtHours7d.toFixed(1).replace('.', ',')} h — zkus přidat 20–40 min dříve.`);
  }
  if (consistencyPct !== null && consistencyPct < 70) {
    tips.push('Délka spánku hodně kolísá — pravidelný čas vstávání zlepší hloubku spánku.');
  }
  if (highTraining) {
    tips.push('Po dnešním tréninku pomáhá chladnější místnost (17–19 °C) a méně modrého světla před spaním.');
  }
  if (tips.length === 0) {
    tips.push('Drž stejný čas ulehnutí ±30 min — ráno se ti bude vstávat výrazně lehčeji.');
  }

  return {
    targetHours,
    lastNightHours,
    avg7dHours,
    debtHours7d,
    consistencyPct,
    qualityScore,
    qualityLabel,
    recommendedBedtime: formatHm(bedtimeMin),
    estimatedWakeTime: formatHm(avgWakeMin),
    bedtimeReason: reasonParts.join(' · '),
    latestStages,
    sourceApp: latestWatch?.sourceApp,
    days,
    tips: tips.slice(0, 2),
  };
}
