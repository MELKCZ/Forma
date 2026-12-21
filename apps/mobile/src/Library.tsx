import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BackHandler,
  FlatList,
  InteractionManager,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient,
  Path,
  Polyline,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import type { Entry } from '@forma/domain';
import { estimateE1rm } from '@forma/domain/prediction';
import { useApp } from './AppContext';
import { exercises, muscles, type Exercise } from './exercises';
import MuscleMap from './MuscleMap';
import { LiquidSegmentControl } from './Motion';
import ExercisePreview from './ExercisePreview';
import type { AppTheme } from './theme';

type LibExercise = Exercise & { legacy?: string };
type SetType = NonNullable<Entry['setType']>;
type DetailTab = 'about' | 'history' | 'progress' | 'records';
type ProgressMetric = 'e1rm' | 'weight' | 'volume' | 'km' | 'seconds';

export type LibraryProps = {
  all: readonly Entry[];
  onClose: () => void;
  onPick?: (name: string) => void;
  initial?: string;
};

type SessionGroup = {
  key: string;
  day: string;
  sortTs: number;
  title: string;
  sets: Entry[];
  totalVolume: number;
  totalKm: number;
  totalSeconds: number;
  maxKg: number;
  maxE1rm: number;
  maxSeconds: number;
};

type ChartPoint = {
  key: string;
  day: string;
  value: number;
  label: string;
};

const BOOKMARKS_KEY = 'forma.library.bookmarks.v1';

const SET_LABEL: Record<SetType, string> = { left:'Levá', right:'Pravá', negative:'Negativní',
  normal: 'Série',
  warmup: 'Rozcvička',
  failure: 'Selhání',
  drop: 'Drop',
  cardio: 'Kardio',
  timed: 'Čas',
};

const SET_COLOR: Record<SetType, string> = { left:'#70DE85',right:'#CA85F8',negative:'#FFB144',
  normal: '#A0ABB5',
  warmup: '#64B5F6',
  failure: '#FF7070',
  drop: '#C58AF9',
  cardio: '#4DD0E1',
  timed: '#FFD166',
};

const MODE_LABEL: Record<Exercise['mode'], string> = {
  strength: 'Síla',
  cardio: 'Kardio',
  timed: 'Výdrž',
};

const DETAIL_TABS: readonly { id: DetailTab; label: string }[] = [
  { id: 'about', label: 'O cviku' },
  { id: 'history', label: 'Historie' },
  { id: 'progress', label: 'Pokrok' },
  { id: 'records', label: 'Rekordy' },
];

const MUSCLE_KEYS = Object.keys(muscles);
const LIB_EXERCISES = exercises as readonly LibExercise[];

const norm = (s: string): string =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const fmtNum = (n: number): string =>
  Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ',');

const fmtInt = (n: number): string =>
  String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

const fmtDur = (sec: number): string => {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
};

const fmtDay = (d: string): string => {
  const p = d.split('-');
  if (p.length !== 3) return d;
  return `${Number(p[2])}. ${Number(p[1])}. ${p[0]}`;
};

const fmtShortDay = (d: string): string => {
  const p = d.split('-');
  if (p.length !== 3) return d;
  return `${Number(p[2])}.${Number(p[1])}.`;
};

const fmtSet = (s: Entry): string => {
  const parts: string[] = [];
  if (typeof s.kg === 'number' && typeof s.reps === 'number') {
    parts.push(`${fmtNum(s.kg)} kg × ${s.reps}`);
  } else if (typeof s.kg === 'number') {
    parts.push(`${fmtNum(s.kg)} kg`);
  } else if (typeof s.reps === 'number') {
    parts.push(`${s.reps} opak.`);
  }
  if (typeof s.km === 'number') parts.push(`${fmtNum(s.km)} km`);
  if (typeof s.seconds === 'number') parts.push(fmtDur(s.seconds));
  if (typeof s.rpe === 'number') parts.push(`RPE ${fmtNum(s.rpe)}`);
  if (typeof s.rest === 'number') parts.push(`pauza ${fmtDur(s.rest)}`);
  return parts.length > 0 ? parts.join(' · ') : 'Zaznamenáno';
};

const calcE1rm = (kg: number, reps: number): number => estimateE1rm(kg, reps);

const summarizeGroup = (g: SessionGroup): string => {
  const parts = [
    `${g.sets.length} ${g.sets.length === 1 ? 'série' : g.sets.length < 5 ? 'série' : 'sérií'}`,
  ];
  if (g.totalVolume > 0) parts.push(`${fmtInt(g.totalVolume)} kg`);
  if (g.totalKm > 0) parts.push(`${fmtNum(g.totalKm)} km`);
  if (g.totalSeconds > 0) parts.push(fmtDur(g.totalSeconds));
  return parts.join(' · ');
};

function SearchIcon({ color = '#A0ABB5', size = 16 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={11} cy={11} r={7} stroke={color} strokeWidth={2.2} />
      <Line x1={16.5} y1={16.5} x2={21} y2={21} stroke={color} strokeWidth={2.2} strokeLinecap="round" />
    </Svg>
  );
}

function BookmarkIcon({ active, size = 18 }: { active: boolean; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6.5 3.5H17.5C18.3 3.5 19 4.2 19 5V20.5L12 16.2L5 20.5V5C5 4.2 5.7 3.5 6.5 3.5Z"
        fill={active ? '#B6F361' : 'transparent'}
        stroke={active ? '#B6F361' : '#A0ABB5'}
        strokeWidth={2}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

type MuscleChipProps = {
  muscleKey: string;
  label: string;
  selected: boolean;
  iconsReady: boolean;
  onPress: (key: string) => void;
};

const MuscleFilterChip = memo(function MuscleFilterChip({
  muscleKey,
  label,
  selected,
  iconsReady,
  onPress,
}: MuscleChipProps) {
  const { theme } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  return (
    <Pressable
      onPress={() => onPress(muscleKey)}
      style={[s.muscleChip, selected && s.muscleChipOn]}
    >
      <View style={s.muscleIconBox}>
        {iconsReady ? (
          <MuscleMap atlas primary={[muscleKey]} secondary={[]} height={50} />
        ) : (
          <View style={s.musclePlaceholder} />
        )}
      </View>
      <Text style={[s.muscleChipTxt, selected && s.muscleChipTxtOn]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
});

type ExerciseCardProps = {
  item: LibExercise;
  cardWidth: number;
  bookmarked: boolean;
  canPick: boolean;
  onOpen: (name: string) => void;
  onToggleBookmark: (name: string) => void;
  onPick?: (name: string) => void;
};

const ExerciseCard = memo(function ExerciseCard({
  item,
  cardWidth,
  bookmarked,
  canPick,
  onOpen,
  onToggleBookmark,
  onPick,
}: ExerciseCardProps) {
  const { theme } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const muscleCaption = item.primary.map((m) => muscles[m] ?? m).join(', ');
  return (
    <Pressable
      onPress={() => onOpen(item.name)}
      style={({ pressed }) => [s.gridCard, { width: cardWidth }, pressed && s.cardPressed]}
    >
      <View style={s.poseStage}>
        <ExercisePreview exercise={item} height={Math.max(228,cardWidth*1.52)} radius={14} />
        <Pressable
          onPress={() => onToggleBookmark(item.name)}
          hitSlop={10}
          style={[s.bookmarkPill, bookmarked && s.bookmarkPillOn]}
          accessibilityLabel={bookmarked ? `Odebrat ${item.name} z uložených` : `Uložit ${item.name}`}
        >
          <BookmarkIcon active={bookmarked} size={16} />
        </Pressable>
      </View>
      <View style={s.cardBody}>
        <Text style={s.cardTitle} numberOfLines={2}>
          {item.name}
        </Text>
        <Text style={s.cardCaption} numberOfLines={1}>
          {muscleCaption || item.equipment}
        </Text>
        <View style={s.cardFooter}>
          <Text style={s.cardEquip} numberOfLines={1}>
            {item.equipment}
          </Text>
          {canPick && onPick ? (
            <Pressable
              onPress={() => onPick(item.name)}
              hitSlop={8}
              style={s.cardAddBtn}
            >
              <Text style={s.cardAddTxt}>+ Vybrat</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
});

function ProgressSvgChart({
  points,
  unit,
  formatVal,
  chartWidth,
}: {
  points: ChartPoint[];
  unit: string;
  formatVal: (v: number) => string;
  chartWidth: number;
}) {
  const { theme } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const [selectedIdx, setSelectedIdx] = useState<number>(points.length - 1);

  useEffect(() => {
    setSelectedIdx(points.length - 1);
  }, [points.length]);

  if (points.length === 0) {
    return (
      <View style={s.emptyBox}>
        <Text style={s.emptyTitle}>Zatím bez dat pro graf</Text>
        <Text style={s.emptySub}>
          Zapiš alespoň jednu sérii tohoto cviku a uvidíš vývoj výkonnosti v čase.
        </Text>
      </View>
    );
  }

  const H = 190;
  const padL = 44;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = Math.max(120, chartWidth - padL - padR);
  const plotH = H - padT - padB;

  const vals = points.map((p) => p.value);
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const span = rawMax - rawMin;
  const minVal = span === 0 ? Math.max(0, rawMin * 0.85) : Math.max(0, rawMin - span * 0.14);
  const maxVal = span === 0 ? (rawMax === 0 ? 10 : rawMax * 1.15) : rawMax + span * 0.14;
  const range = Math.max(0.001, maxVal - minVal);

  const coords = points.map((pt, i) => {
    const x =
      points.length === 1
        ? padL + plotW / 2
        : padL + (i / (points.length - 1)) * plotW;
    const y = padT + plotH - ((pt.value - minVal) / range) * plotH;
    return { x, y, pt };
  });

  const polylineStr = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const firstCoord = coords[0];
  const lastCoord = coords[coords.length - 1];
  const areaPath =
    coords.length > 1 && firstCoord && lastCoord
      ? `M ${firstCoord.x.toFixed(1)} ${(padT + plotH).toFixed(1)} ` +
        coords.map((c) => `L ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ') +
        ` L ${lastCoord.x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';

  const safeIdx = Math.min(Math.max(0, selectedIdx), points.length - 1);
  const activePoint = coords[safeIdx];
  const yTicks = [0, 0.5, 1].map((t) => ({
    y: padT + plotH * (1 - t),
    val: minVal + range * t,
  }));

  const firstVal = points[0]?.value ?? 0;
  const lastVal = points[points.length - 1]?.value ?? 0;
  const delta = lastVal - firstVal;

  return (
    <View style={s.chartCard}>
      <View style={s.chartHeader}>
        <View>
          <Text style={s.kicker}>VYBRANÝ ZÁZNAM</Text>
          <Text style={s.chartValue}>
            {activePoint ? `${formatVal(activePoint.pt.value)}${unit ? ` ${unit}` : ''}` : '—'}
          </Text>
          <Text style={s.mutedSm}>
            {activePoint ? `${fmtDay(activePoint.pt.day)} · ${activePoint.pt.label}` : ''}
          </Text>
        </View>
        {points.length > 1 ? (
          <View style={s.deltaPill}>
            <Text style={[s.deltaTxt, delta < 0 && s.deltaNeg]}>
              {delta >= 0 ? '+' : ''}
              {formatVal(delta)}
              {unit ? ` ${unit}` : ''} celkem
            </Text>
          </View>
        ) : null}
      </View>

      <Svg width={chartWidth} height={H}>
        <Defs>
          <LinearGradient id="formaChartFill" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={theme.accent} stopOpacity={0.32} />
            <Stop offset="100%" stopColor={theme.accent} stopOpacity={0.0} />
          </LinearGradient>
        </Defs>

        {yTicks.map((tick, idx) => (
          <React.Fragment key={idx}>
            <Line
              x1={padL}
              y1={tick.y}
              x2={padL + plotW}
              y2={tick.y}
              stroke={theme.border}
              strokeWidth={1}
              strokeDasharray="3 4"
            />
            <SvgText
              x={padL - 8}
              y={tick.y + 4}
              fill={theme.textMuted}
              fontSize={10}
              textAnchor="end"
            >
              {formatVal(tick.val)}
            </SvgText>
          </React.Fragment>
        ))}

        {areaPath ? <Path d={areaPath} fill="url(#formaChartFill)" /> : null}

        {coords.length > 1 ? (
          <Polyline
            points={polylineStr}
            fill="none"
            stroke={theme.accent}
            strokeWidth={2.5}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ) : null}

        {activePoint ? (
          <Line
            x1={activePoint.x}
            y1={padT}
            x2={activePoint.x}
            y2={padT + plotH}
            stroke={theme.accentBorder}
            strokeWidth={1}
          />
        ) : null}

        {coords.map((c, idx) => {
          const isSel = idx === safeIdx;
          return (
            <Circle
              key={c.pt.key}
              cx={c.x}
              cy={c.y}
              r={isSel ? 5.5 : 3.5}
              fill={isSel ? theme.accent : theme.bg}
              stroke={theme.accent}
              strokeWidth={2}
              onPress={() => setSelectedIdx(idx)}
            />
          );
        })}

        {firstCoord ? (
          <SvgText
            x={firstCoord.x}
            y={H - 8}
            fill={theme.textMuted}
            fontSize={10}
            textAnchor={coords.length === 1 ? 'middle' : 'start'}
          >
            {fmtShortDay(firstCoord.pt.day)}
          </SvgText>
        ) : null}

        {coords.length > 1 && lastCoord ? (
          <SvgText
            x={lastCoord.x}
            y={H - 8}
            fill={theme.textMuted}
            fontSize={10}
            textAnchor="end"
          >
            {fmtShortDay(lastCoord.pt.day)}
          </SvgText>
        ) : null}
      </Svg>

      {points.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chartPointRow}>
          {points.map((pt, idx) => {
            const on = idx === safeIdx;
            return (
              <Pressable
                key={pt.key}
                onPress={() => setSelectedIdx(idx)}
                style={[s.chartPointChip, on && s.chartPointChipOn]}
              >
                <Text style={[s.chartPointTxt, on && s.chartPointTxtOn]}>
                  {fmtShortDay(pt.day)} · {formatVal(pt.value)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
    </View>
  );
}

export default function Library({ all, onClose, onPick, initial }: LibraryProps) {
  const { theme } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const { width } = useWindowDimensions();
  const [query, setQuery] = useState('');
  const [muscleFilter, setMuscleFilter] = useState<string | null>(null);
  const [onlyBookmarked, setOnlyBookmarked] = useState(false);
  const [bookmarks, setBookmarks] = useState<Set<string>>(() => new Set());
  const [iconsReady, setIconsReady] = useState(false);
  const [detailName, setDetailName] = useState<string | null>(() =>
    initial && initial.trim() ? initial.trim() : null,
  );
  const [detailTab, setDetailTab] = useState<DetailTab>('about');
  const [pickedMuscle, setPickedMuscle] = useState<string | null>(null);
  const [metric, setMetric] = useState<ProgressMetric>('e1rm');
  const lastBackTs = useRef(0);

  useEffect(() => {
    if (initial && initial.trim()) {
      setDetailName(initial.trim());
      setDetailTab('about');
      setPickedMuscle(null);
    }
  }, [initial]);

  useEffect(() => {
    let active = true;
    SecureStore.getItemAsync(BOOKMARKS_KEY)
      .then((raw) => {
        if (!active || !raw) return;
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const next = new Set(
            parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0),
          );
          setBookmarks(next);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const task = InteractionManager.runAfterInteractions(() => {
      if (!cancelled) setIconsReady(true);
    });
    const timer = setTimeout(() => {
      if (!cancelled) setIconsReady(true);
    }, 120);
    return () => {
      cancelled = true;
      task.cancel();
      clearTimeout(timer);
    };
  }, []);

  const exLookup = useMemo(() => {
    const map = new Map<string, LibExercise>();
    for (const ex of LIB_EXERCISES) {
      map.set(ex.name.toLowerCase(), ex);
      if (ex.legacy) {
        map.set(ex.legacy.toLowerCase(), ex);
      }
    }
    return map;
  }, []);

  const resolveExercise = useCallback(
    (name: string): LibExercise | undefined => exLookup.get(name.trim().toLowerCase()),
    [exLookup],
  );

  const handleBack = useCallback((): boolean => {
    const now = Date.now();
    if (now - lastBackTs.current < 120) return true;
    lastBackTs.current = now;
    if (detailName !== null) {
      setDetailName(null);
      setPickedMuscle(null);
      return true;
    }
    onClose();
    return true;
  }, [detailName, onClose]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', handleBack);
    return () => sub.remove();
  }, [handleBack]);

  const toggleBookmark = useCallback((rawName: string) => {
    const canonical = resolveExercise(rawName)?.name ?? rawName.trim();
    const key = canonical.toLowerCase();
    setBookmarks((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      void SecureStore.setItemAsync(BOOKMARKS_KEY, JSON.stringify(Array.from(next))).catch(
        () => undefined,
      );
      return next;
    });
  }, [resolveExercise]);

  const isBookmarked = useCallback(
    (rawName: string): boolean => {
      const canonical = resolveExercise(rawName)?.name ?? rawName.trim();
      return bookmarks.has(canonical.toLowerCase());
    },
    [bookmarks, resolveExercise],
  );

  const openDetail = useCallback(
    (rawName: string) => {
      Keyboard.dismiss();
      const resolved = resolveExercise(rawName);
      const targetName = resolved?.name ?? rawName.trim();
      setDetailName(targetName);
      setDetailTab('about');
      setPickedMuscle(null);
      if (resolved?.mode === 'cardio') setMetric('km');
      else if (resolved?.mode === 'timed') setMetric('seconds');
      else setMetric('e1rm');
    },
    [resolveExercise],
  );

  const handlePick = useCallback(
    (name: string) => {
      if (!onPick) return;
      onPick(name);
    },
    [onPick],
  );

  const workoutNamesById = useMemo(() => {
    const m = new Map<string, string>();
    for (const e of all) {
      if (e.kind === 'workout') m.set(e.id, e.name);
    }
    return m;
  }, [all]);

  const recentMoves = useMemo(() => {
    const sets = all
      .filter((e) => e.kind === 'set' && e.name.trim().length > 0)
      .slice()
      .sort((a, b) => b.day.localeCompare(a.day) || b.created - a.created);

    const out: { key: string; name: string; ex?: LibExercise; lastSet: Entry }[] = [];
    const seen = new Set<string>();

    for (const st of sets) {
      const ex = resolveExercise(st.name);
      const canonical = ex?.name ?? st.name.trim();
      const k = canonical.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ key: k, name: canonical, ex, lastSet: st });
      if (out.length >= 10) break;
    }
    return out;
  }, [all, resolveExercise]);

  const filteredExercises = useMemo(() => {
    const q = norm(query.trim());
    return LIB_EXERCISES.filter((ex) => {
      if (onlyBookmarked && !bookmarks.has(ex.name.toLowerCase())) return false;
      if (
        muscleFilter &&
        !ex.primary.includes(muscleFilter) &&
        !ex.secondary.includes(muscleFilter)
      ) {
        return false;
      }
      if (!q) return true;
      if (norm(ex.name).includes(q)) return true;
      if (ex.legacy && norm(ex.legacy).includes(q)) return true;
      if (norm(ex.equipment).includes(q)) return true;
      if (norm(MODE_LABEL[ex.mode]).includes(q)) return true;
      return [...ex.primary, ...ex.secondary].some((id) =>
        norm(muscles[id] ?? id).includes(q),
      );
    });
  }, [query, muscleFilter, onlyBookmarked, bookmarks]);

  const trimmedQuery = query.trim();
  const hasExactMatch = useMemo(() => {
    if (!trimmedQuery) return false;
    const qLower = trimmedQuery.toLowerCase();
    return LIB_EXERCISES.some(
      (ex) =>
        ex.name.toLowerCase() === qLower ||
        (ex.legacy ? ex.legacy.toLowerCase() === qLower : false),
    );
  }, [trimmedQuery]);

  const detailEx = useMemo(
    () => (detailName ? resolveExercise(detailName) : undefined),
    [detailName, resolveExercise],
  );
  const detailDisplayTitle = detailEx?.name ?? detailName ?? '';

  const detailSets = useMemo(() => {
    if (!detailName) return [];
    const targetLower = detailDisplayTitle.toLowerCase();
    const legacyLower = detailEx?.legacy?.toLowerCase();
    return all
      .filter((e) => {
        if (e.kind !== 'set') return false;
        const n = e.name.trim().toLowerCase();
        return n === targetLower || (legacyLower !== undefined && n === legacyLower);
      })
      .slice()
      .sort((a, b) => a.day.localeCompare(b.day) || a.created - b.created);
  }, [all, detailName, detailDisplayTitle, detailEx]);

  const detailSessions = useMemo(() => {
    const groups = new Map<string, Entry[]>();
    for (const st of detailSets) {
      const gKey = st.session ?? `day:${st.day}`;
      const list = groups.get(gKey) ?? [];
      list.push(st);
      groups.set(gKey, list);
    }

    const out: SessionGroup[] = [];
    groups.forEach((list, gKey) => {
      list.sort((a, b) => a.created - b.created);
      const first = list[0];
      const last = list[list.length - 1];
      if (!first || !last) return;
      let totalVolume = 0;
      let totalKm = 0;
      let totalSeconds = 0;
      let maxKg = 0;
      let maxE1rm = 0;
      let maxSeconds = 0;

      for (const st of list) {
        const isWarmup = st.setType === 'warmup';
        if (typeof st.kg === 'number' && !isWarmup && st.kg > maxKg) maxKg = st.kg;
        if (typeof st.kg === 'number' && typeof st.reps === 'number' && !isWarmup) {
          totalVolume += st.kg * st.reps;
          const e1rm = calcE1rm(st.kg, st.reps);
          if (e1rm > maxE1rm) maxE1rm = e1rm;
        }
        if (typeof st.km === 'number') totalKm += st.km;
        if (typeof st.seconds === 'number') {
          totalSeconds += st.seconds;
          if (st.seconds > maxSeconds) maxSeconds = st.seconds;
        }
      }

      const wId = first.session;
      const wTitle = wId ? workoutNamesById.get(wId) : undefined;
      out.push({
        key: gKey,
        day: first.day,
        sortTs: last.created,
        title: wTitle ?? 'Trénink',
        sets: list,
        totalVolume,
        totalKm,
        totalSeconds,
        maxKg,
        maxE1rm,
        maxSeconds,
      });
    });

    return out.sort((a, b) => a.day.localeCompare(b.day) || a.sortTs - b.sortTs);
  }, [detailSets, workoutNamesById]);

  const historySessions = useMemo(() => detailSessions.slice().reverse(), [detailSessions]);

  const availableMetrics = useMemo<{ id: ProgressMetric; label: string }[]>(() => {
    const hasKg = detailSets.some((s) => typeof s.kg === 'number' && s.kg > 0);
    const hasKm = detailSets.some((s) => typeof s.km === 'number' && s.km > 0);
    const hasSec = detailSets.some((s) => typeof s.seconds === 'number' && s.seconds > 0);

    if (detailEx?.mode === 'cardio' || (hasKm && !hasKg)) {
      return [
        { id: 'km', label: 'Vzdálenost (km)' },
        { id: 'seconds', label: 'Čas (s)' },
      ];
    }
    if (detailEx?.mode === 'timed' || (hasSec && !hasKg)) {
      return [
        { id: 'seconds', label: 'Nejdelší výdrž (s)' },
        { id: 'volume', label: 'Celkem sérií / objem' },
      ];
    }
    return [
      { id: 'e1rm', label: 'Odhad 1RM' },
      { id: 'weight', label: 'Max váha' },
      { id: 'volume', label: 'Objem tréninku' },
    ];
  }, [detailEx, detailSets]);

  useEffect(() => {
    if (availableMetrics.length > 0 && !availableMetrics.some((m) => m.id === metric)) {
      setMetric(availableMetrics[0]?.id ?? 'e1rm');
    }
  }, [availableMetrics, metric]);

  const chartData = useMemo<{ points: ChartPoint[]; unit: string; formatVal: (v: number) => string }>(() => {
    const pts: ChartPoint[] = [];
    for (const g of detailSessions) {
      if (metric === 'e1rm' && g.maxE1rm > 0) {
        pts.push({ key: g.key, day: g.day, value: g.maxE1rm, label: g.title });
      } else if (metric === 'weight' && g.maxKg > 0) {
        pts.push({ key: g.key, day: g.day, value: g.maxKg, label: g.title });
      } else if (metric === 'volume' && g.totalVolume > 0) {
        pts.push({ key: g.key, day: g.day, value: g.totalVolume, label: g.title });
      } else if (metric === 'km' && g.totalKm > 0) {
        pts.push({ key: g.key, day: g.day, value: g.totalKm, label: g.title });
      } else if (metric === 'seconds' && g.maxSeconds > 0) {
        pts.push({ key: g.key, day: g.day, value: g.maxSeconds, label: g.title });
      }
    }
    if (metric === 'volume') {
      return { points: pts, unit: 'kg', formatVal: fmtInt };
    }
    if (metric === 'km') {
      return { points: pts, unit: 'km', formatVal: fmtNum };
    }
    if (metric === 'seconds') {
      return { points: pts, unit: '', formatVal: fmtDur };
    }
    return { points: pts, unit: 'kg', formatVal: fmtNum };
  }, [detailSessions, metric]);

  const recordsData = useMemo(() => {
    let bestKg: { val: number; sub: string; day: string } | null = null;
    let bestE1rm: { val: number; sub: string; day: string } | null = null;
    let bestSetVol: { val: number; sub: string; day: string } | null = null;
    let bestReps: { val: number; sub: string; day: string } | null = null;
    let bestSec: { val: number; sub: string; day: string } | null = null;
    let bestKm: { val: number; sub: string; day: string } | null = null;
    let bestPace: { val: number; sub: string; day: string } | null = null;
    let totalVol = 0;
    let totalKm = 0;
    let totalSec = 0;

    for (const st of detailSets) {
      const isWarmup = st.setType === 'warmup';
      if (typeof st.km === 'number') totalKm += st.km;
      if (typeof st.seconds === 'number') totalSec += st.seconds;
      if (typeof st.kg === 'number' && typeof st.reps === 'number' && !isWarmup) {
        totalVol += st.kg * st.reps;
      }

      if (isWarmup) continue;

      if (typeof st.kg === 'number' && st.kg > 0) {
        if (!bestKg || st.kg > bestKg.val) {
          bestKg = { val: st.kg, sub: fmtSet(st), day: st.day };
        }
      }
      if (typeof st.kg === 'number' && typeof st.reps === 'number' && st.kg > 0 && st.reps > 0) {
        const e1 = calcE1rm(st.kg, st.reps);
        if (!bestE1rm || e1 > bestE1rm.val) {
          bestE1rm = { val: e1, sub: `${fmtNum(st.kg)} kg × ${st.reps}`, day: st.day };
        }
        const sv = st.kg * st.reps;
        if (!bestSetVol || sv > bestSetVol.val) {
          bestSetVol = { val: sv, sub: `${fmtNum(st.kg)} kg × ${st.reps}`, day: st.day };
        }
      }
      if (typeof st.reps === 'number' && st.reps > 0) {
        if (!bestReps || st.reps > bestReps.val) {
          bestReps = { val: st.reps, sub: fmtSet(st), day: st.day };
        }
      }
      if (typeof st.seconds === 'number' && st.seconds > 0) {
        if (!bestSec || st.seconds > bestSec.val) {
          bestSec = { val: st.seconds, sub: fmtSet(st), day: st.day };
        }
      }
      if (typeof st.km === 'number' && st.km > 0) {
        if (!bestKm || st.km > bestKm.val) {
          bestKm = { val: st.km, sub: fmtSet(st), day: st.day };
        }
        if (typeof st.seconds === 'number' && st.seconds > 0) {
          const paceSecPerKm = st.seconds / st.km;
          if (!bestPace || paceSecPerKm < bestPace.val) {
            bestPace = { val: paceSecPerKm, sub: `${fmtNum(st.km)} km za ${fmtDur(st.seconds)}`, day: st.day };
          }
        }
      }
    }

    let bestSessionVol: { val: number; day: string; title: string } | null = null;
    for (const g of detailSessions) {
      if (g.totalVolume > 0 && (!bestSessionVol || g.totalVolume > bestSessionVol.val)) {
        bestSessionVol = { val: g.totalVolume, day: g.day, title: g.title };
      }
    }

    return {
      bestKg,
      bestE1rm,
      bestSetVol,
      bestSessionVol,
      bestReps,
      bestSec,
      bestKm,
      bestPace,
      totalVol,
      totalKm,
      totalSec,
      sessionsCount: detailSessions.length,
      setsCount: detailSets.length,
    };
  }, [detailSets, detailSessions]);

  const cardWidth = Math.max(136, Math.floor((width - 32 - 12) / 2));
  const chartWidth = Math.max(240, width - 64);

  const toggleMuscleFilter = useCallback((key: string) => {
    setMuscleFilter((prev) => (prev === key ? null : key));
  }, []);

  const renderMuscleItem = useCallback(
    ({ item }: { item: string }) => (
      <MuscleFilterChip
        muscleKey={item}
        label={muscles[item] ?? item}
        selected={muscleFilter === item}
        iconsReady={iconsReady}
        onPress={toggleMuscleFilter}
      />
    ),
    [iconsReady, muscleFilter, toggleMuscleFilter],
  );

  const renderExerciseCard = useCallback(
    ({ item }: { item: LibExercise }) => (
      <ExerciseCard
        item={item}
        cardWidth={cardWidth}
        bookmarked={bookmarks.has(item.name.toLowerCase())}
        canPick={Boolean(onPick)}
        onOpen={openDetail}
        onToggleBookmark={toggleBookmark}
        onPick={handlePick}
      />
    ),
    [bookmarks, cardWidth, handlePick, onPick, openDetail, toggleBookmark],
  );

  const showRecent =
    !trimmedQuery && !muscleFilter && !onlyBookmarked && recentMoves.length > 0;

  const listHeader = useMemo(() => {
    if (!showRecent) return null;
    return (
      <View style={s.recentSection}>
        <View style={s.rowBetween}>
          <Text style={s.kicker}>NEDÁVNÉ CVIKY</Text>
          <Text style={s.mutedXs}>{recentMoves.length} naposledy</Text>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.recentRow}
        >
          {recentMoves.map((rec) => (
            <Pressable
              key={rec.key}
              onPress={() => openDetail(rec.name)}
              style={({ pressed }) => [s.recentCard, pressed && s.cardPressed]}
            >
              <View style={s.rowBetween}>
                <Text style={s.recentDate}>{fmtShortDay(rec.lastSet.day)}</Text>
                <Pressable onPress={() => toggleBookmark(rec.name)} hitSlop={8}>
                  <BookmarkIcon active={isBookmarked(rec.name)} size={14} />
                </Pressable>
              </View>
              {rec.ex && <ExercisePreview exercise={rec.ex} height={96} radius={10} />}
              <Text style={s.recentTitle} numberOfLines={2}>
                {rec.name}
              </Text>
              <Text style={s.recentStat} numberOfLines={1}>
                {fmtSet(rec.lastSet)}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
        <Text style={[s.kicker, { marginTop: 6 }]}>VŠECHNY CVIKY ({filteredExercises.length})</Text>
      </View>
    );
  }, [
    filteredExercises.length,
    isBookmarked,
    openDetail,
    recentMoves,
    showRecent,
    toggleBookmark,
  ]);

  const detailBookmarked = detailName ? isBookmarked(detailDisplayTitle) : false;

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={() => {
        handleBack();
      }}
    >
      <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
        <View style={s.stage}>
          <View
            style={s.container}
            pointerEvents={detailName !== null ? 'none' : 'auto'}
            importantForAccessibility={detailName !== null ? 'no-hide-descendants' : 'auto'}
          >
            <View style={s.topBar}>
              <Pressable onPress={onClose} hitSlop={10} style={s.backPill}>
                <Text style={s.backPillTxt}>‹ Zavřít</Text>
              </Pressable>
              <View style={s.topCenter}>
                <Text style={s.topTitle}>Knihovna cviků</Text>
                <Text style={s.mutedXs}>
                  {filteredExercises.length} z {LIB_EXERCISES.length} cviků
                </Text>
              </View>
              <Pressable
                onPress={() => setOnlyBookmarked((v) => !v)}
                style={[s.favToggle, onlyBookmarked && s.favToggleOn]}
                hitSlop={8}
              >
                <BookmarkIcon active={onlyBookmarked} size={15} />
                <Text style={[s.favToggleTxt, onlyBookmarked && s.favToggleTxtOn]}>
                  {bookmarks.size}
                </Text>
              </Pressable>
            </View>

            <View style={s.controlsWrap}>
              <View style={s.searchBox}>
                <SearchIcon />
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Hledat cvik, sval nebo vybavení…"
                  placeholderTextColor={theme.textDim}
                  style={s.searchInput}
                  returnKeyType="search"
                  autoCorrect={false}
                />
                {query.length > 0 ? (
                  <Pressable onPress={() => setQuery('')} hitSlop={10} style={s.clearBtn}>
                    <Text style={s.clearBtnTxt}>×</Text>
                  </Pressable>
                ) : null}
              </View>

              {onPick && trimmedQuery.length > 0 && !hasExactMatch ? (
                <Pressable
                  onPress={() => handlePick(trimmedQuery)}
                  style={s.customPickCard}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={s.customPickTitle}>+ Přidat vlastní cvik „{trimmedQuery}“</Text>
                  <Text style={s.mutedXs}>Vlastní název bez ilustrace</Text>
                  </View>
                  <Text style={s.limeArrow}>›</Text>
                </Pressable>
              ) : null}

              <View style={s.filterBarWrap}>
                <FlatList
                  horizontal
                  data={MUSCLE_KEYS}
                  keyExtractor={(item) => item}
                  renderItem={renderMuscleItem}
                  showsHorizontalScrollIndicator={false}
                  initialNumToRender={6}
                  maxToRenderPerBatch={4}
                  windowSize={3}
                  contentContainerStyle={s.muscleList}
                  ListHeaderComponent={
                    <Pressable
                      onPress={() => setMuscleFilter(null)}
                      style={[s.muscleChip, s.allMuscleChip, muscleFilter === null && s.muscleChipOn]}
                    >
                      <Text
                        style={[
                          s.allMuscleTxt,
                          muscleFilter === null && s.muscleChipTxtOn,
                        ]}
                      >
                        Všechny{'\n'}partie
                      </Text>
                    </Pressable>
                  }
                />
              </View>
            </View>

            <FlatList
              data={filteredExercises}
              keyExtractor={(item) => item.name}
              renderItem={renderExerciseCard}
              numColumns={2}
              columnWrapperStyle={s.gridRow}
              contentContainerStyle={s.gridContent}
              ListHeaderComponent={listHeader}
              keyboardShouldPersistTaps="handled"
              initialNumToRender={6}
              maxToRenderPerBatch={6}
              windowSize={5}
              removeClippedSubviews={false}
              ListEmptyComponent={
                <View style={s.emptyBox}>
                  <Text style={s.emptyTitle}>Žádný cvik neodpovídá filtru</Text>
                  <Text style={s.emptySub}>
                    Zkus upravit hledaný výraz nebo zrušit filtr svalové partie.
                  </Text>
                  <Pressable
                    onPress={() => {
                      setQuery('');
                      setMuscleFilter(null);
                      setOnlyBookmarked(false);
                    }}
                    style={s.resetBtn}
                  >
                    <Text style={s.resetBtnTxt}>Zobrazit všechny cviky</Text>
                  </Pressable>
                </View>
              }
            />
          </View>
          {detailName !== null ? (
            <View style={s.detailOverlay}>
            <View style={s.topBar}>
              <Pressable onPress={() => { handleBack(); }} hitSlop={10} style={s.backPill}>
                <Text style={s.backPillTxt}>‹ Knihovna</Text>
              </Pressable>
              <View style={s.topCenter}>
                <Text style={s.topTitle} numberOfLines={1}>
                  {detailDisplayTitle}
                </Text>
                <Text style={s.mutedXs} numberOfLines={1}>
                  {detailEx
                    ? `${detailEx.equipment} · ${MODE_LABEL[detailEx.mode]}${
                        detailEx.legacy && detailEx.legacy !== detailEx.name
                          ? ` · ${detailEx.legacy}`
                          : ''
                      }`
                    : 'Vlastní cvik'}
                </Text>
              </View>
              <Pressable
                onPress={() => toggleBookmark(detailDisplayTitle)}
                hitSlop={10}
                style={[s.favToggle, detailBookmarked && s.favToggleOn]}
              >
                <BookmarkIcon active={detailBookmarked} size={17} />
              </Pressable>
            </View>

            <View style={s.tabBarWrap}>
              <LiquidSegmentControl
                items={DETAIL_TABS.map((t) => ({ key: t.id, label: t.label }))}
                activeKey={detailTab}
                onChange={setDetailTab}
                compact
                inModal
              />
            </View>

            <ScrollView
              style={s.detailScroll}
              contentContainerStyle={s.detailContent}
              showsVerticalScrollIndicator={false}
            >
              {detailTab === 'about' ? (
                <>
                  {detailEx ? (
                    <View style={s.detailHeroCard}>
                      <ExercisePreview exercise={detailEx} height={340} radius={16} />
                      <View style={s.badgeRow}>
                        <View style={s.metaBadge}>
                          <Text style={s.metaBadgeTxt}>{detailEx.equipment}</Text>
                        </View>
                        <View style={[s.metaBadge, s.metaBadgeLime]}>
                          <Text style={s.metaBadgeLimeTxt}>{MODE_LABEL[detailEx.mode]}</Text>
                        </View>
                      </View>
                    </View>
                  ) : (
                    <View style={s.detailCard}>
                      <Text style={s.emptyTitle}>Vlastní cvik</Text>
                      <Text style={s.emptySub}>
                        Tento cvik není v základní knihovně. Historii, graf pokroku i osobní rekordy
                        přesto sledujeme automaticky podle zapsaných sérií.
                      </Text>
                    </View>
                  )}

                  {detailEx ? (
                    <>
                      <View style={s.detailCard}>
                        <Text style={s.kicker}>ZAPOJENÉ SVALY</Text>
                        <View style={s.muscleMapStage}>
                          <MuscleMap atlas
                            primary={detailEx.primary}
                            secondary={detailEx.secondary}
                            height={220}
                            onSelect={setPickedMuscle}
                          />
                        </View>
                        {pickedMuscle ? (
                          <View style={s.pickedMuscleBanner}>
                            <Text style={s.pickedMuscleTxt}>
                              Vybraný sval: {muscles[pickedMuscle] ?? pickedMuscle}
                            </Text>
                          </View>
                        ) : null}
                        <View style={s.muscleLegendGrid}>
                          <View style={s.legendCol}>
                            <View style={s.legendHead}>
                              <View style={[s.dot, { backgroundColor: '#F34530' }]} />
                              <Text style={s.kicker}>HLAVNÍ SVALY</Text>
                            </View>
                            <Text style={s.bodyTxt}>
                              {detailEx.primary.map((m) => muscles[m] ?? m).join(', ') || 'Neuvedeno'}
                            </Text>
                          </View>
                          <View style={s.legendCol}>
                            <View style={s.legendHead}>
                              <View style={[s.dot, { backgroundColor: '#38BDF8' }]} />
                              <Text style={s.kicker}>POMOCNÉ SVALY</Text>
                            </View>
                            <Text style={s.mutedBodyTxt}>
                              {detailEx.secondary.map((m) => muscles[m] ?? m).join(', ') || 'Žádné'}
                            </Text>
                          </View>
                        </View>
                      </View>

                      <View style={s.detailCard}>
                        <Text style={s.kicker}>TECHNIKA PROVEDENÍ</Text>
                        {detailEx.steps.map((step, idx) => (
                          <View key={idx} style={s.stepRow}>
                            <View style={s.stepNumBox}>
                              <Text style={s.stepNumTxt}>{idx + 1}</Text>
                            </View>
                            <Text style={s.stepBodyTxt}>{step}</Text>
                          </View>
                        ))}
                      </View>
                    </>
                  ) : null}
                </>
              ) : null}

              {detailTab === 'history' ? (
                historySessions.length === 0 ? (
                  <View style={s.emptyBox}>
                    <Text style={s.emptyTitle}>Zatím bez historie</Text>
                    <Text style={s.emptySub}>
                      Jakmile zapíšeš série tohoto cviku v tréninku, objeví se zde přehled všech
                      jednotlivých tréninků.
                    </Text>
                  </View>
                ) : (
                  historySessions.map((grp) => (
                    <View key={grp.key} style={s.detailCard}>
                      <View style={s.rowBetween}>
                        <View style={{ flex: 1 }}>
                          <Text style={s.histTitle}>{fmtDay(grp.day)}</Text>
                          <Text style={s.mutedSm}>{grp.title}</Text>
                        </View>
                        <Text style={s.histSummary}>{summarizeGroup(grp)}</Text>
                      </View>
                      <View style={s.setList}>
                        {grp.sets.map((st, idx) => {
                          const t: SetType =
                            st.setType ??
                            (detailEx?.mode === 'cardio'
                              ? 'cardio'
                              : detailEx?.mode === 'timed'
                                ? 'timed'
                                : 'normal');
                          return (
                            <View key={st.id} style={s.setRow}>
                              <Text style={s.setIdx}>{idx + 1}.</Text>
                              <View style={[s.typePill, { borderColor: SET_COLOR[t] }]}>
                                <Text style={[s.typeTxt, { color: SET_COLOR[t] }]}>
                                  {SET_LABEL[t]}
                                </Text>
                              </View>
                              <Text style={s.setStats} numberOfLines={1}>
                                {fmtSet(st)}
                              </Text>
                            </View>
                          );
                        })}
                      </View>
                    </View>
                  ))
                )
              ) : null}

              {detailTab === 'progress' ? (
                <>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={s.metricRow}
                  >
                    {availableMetrics.map((m) => {
                      const on = m.id === metric;
                      return (
                        <Pressable
                          key={m.id}
                          onPress={() => setMetric(m.id)}
                          style={[s.metricChip, on && s.metricChipOn]}
                        >
                          <Text style={[s.metricChipTxt, on && s.metricChipTxtOn]}>
                            {m.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  <ProgressSvgChart
                    points={chartData.points}
                    unit={chartData.unit}
                    formatVal={chartData.formatVal}
                    chartWidth={chartWidth}
                  />
                </>
              ) : null}

              {detailTab === 'records' ? (
                detailSets.length === 0 ? (
                  <View style={s.emptyBox}>
                    <Text style={s.emptyTitle}>Zatím bez osobních rekordů</Text>
                    <Text style={s.emptySub}>
                      Po prvním zapsaném tréninku zde uvidíš maximum váhy, odhadované 1RM i
                      nejvyšší objem.
                    </Text>
                  </View>
                ) : (
                  <>
                    <View style={s.prGrid}>
                      {recordsData.bestKg ? (
                        <View style={s.prCard}>
                          <Text style={s.prBadge}>PR · MAX VÁHA</Text>
                          <Text style={s.prValue}>{fmtNum(recordsData.bestKg.val)} kg</Text>
                          <Text style={s.mutedSm} numberOfLines={1}>
                            {recordsData.bestKg.sub}
                          </Text>
                          <Text style={s.mutedXs}>{fmtDay(recordsData.bestKg.day)}</Text>
                        </View>
                      ) : null}

                      {recordsData.bestE1rm ? (
                        <View style={s.prCard}>
                          <Text style={s.prBadge}>PR · ODHAD 1RM</Text>
                          <Text style={s.prValue}>{fmtNum(recordsData.bestE1rm.val)} kg</Text>
                          <Text style={s.mutedSm} numberOfLines={1}>
                            ze série {recordsData.bestE1rm.sub}
                          </Text>
                          <Text style={s.mutedXs}>{fmtDay(recordsData.bestE1rm.day)}</Text>
                        </View>
                      ) : null}

                      {recordsData.bestSetVol ? (
                        <View style={s.prCard}>
                          <Text style={s.prBadge}>PR · OBJEM SÉRIE</Text>
                          <Text style={s.prValue}>{fmtInt(recordsData.bestSetVol.val)} kg</Text>
                          <Text style={s.mutedSm} numberOfLines={1}>
                            {recordsData.bestSetVol.sub}
                          </Text>
                          <Text style={s.mutedXs}>{fmtDay(recordsData.bestSetVol.day)}</Text>
                        </View>
                      ) : null}

                      {recordsData.bestSessionVol ? (
                        <View style={s.prCard}>
                          <Text style={s.prBadge}>PR · OBJEM TRÉNINKU</Text>
                          <Text style={s.prValue}>{fmtInt(recordsData.bestSessionVol.val)} kg</Text>
                          <Text style={s.mutedSm} numberOfLines={1}>
                            {recordsData.bestSessionVol.title}
                          </Text>
                          <Text style={s.mutedXs}>{fmtDay(recordsData.bestSessionVol.day)}</Text>
                        </View>
                      ) : null}

                      {recordsData.bestReps ? (
                        <View style={s.prCard}>
                          <Text style={s.prBadge}>PR · NEJVÍCE OPAKOVÁNÍ</Text>
                          <Text style={s.prValue}>{recordsData.bestReps.val}× </Text>
                          <Text style={s.mutedSm} numberOfLines={1}>
                            {recordsData.bestReps.sub}
                          </Text>
                          <Text style={s.mutedXs}>{fmtDay(recordsData.bestReps.day)}</Text>
                        </View>
                      ) : null}

                      {recordsData.bestSec ? (
                        <View style={s.prCard}>
                          <Text style={s.prBadge}>PR · NEJDELŠÍ ČAS</Text>
                          <Text style={s.prValue}>{fmtDur(recordsData.bestSec.val)}</Text>
                          <Text style={s.mutedSm} numberOfLines={1}>
                            {recordsData.bestSec.sub}
                          </Text>
                          <Text style={s.mutedXs}>{fmtDay(recordsData.bestSec.day)}</Text>
                        </View>
                      ) : null}

                      {recordsData.bestKm ? (
                        <View style={s.prCard}>
                          <Text style={s.prBadge}>PR · NEJDELŠÍ TRASA</Text>
                          <Text style={s.prValue}>{fmtNum(recordsData.bestKm.val)} km</Text>
                          <Text style={s.mutedSm} numberOfLines={1}>
                            {recordsData.bestKm.sub}
                          </Text>
                          <Text style={s.mutedXs}>{fmtDay(recordsData.bestKm.day)}</Text>
                        </View>
                      ) : null}

                      {recordsData.bestPace ? (
                        <View style={s.prCard}>
                          <Text style={s.prBadge}>PR · NEJRYCHLEJŠÍ TEMPO</Text>
                          <Text style={s.prValue}>{fmtDur(recordsData.bestPace.val)} / km</Text>
                          <Text style={s.mutedSm} numberOfLines={1}>
                            {recordsData.bestPace.sub}
                          </Text>
                          <Text style={s.mutedXs}>{fmtDay(recordsData.bestPace.day)}</Text>
                        </View>
                      ) : null}
                    </View>

                    <View style={s.detailCard}>
                      <Text style={s.kicker}>CELKOVÁ STATISTIKA</Text>
                      <View style={s.statRow}>
                        <View style={s.statCell}>
                          <Text style={s.statVal}>{recordsData.sessionsCount}</Text>
                          <Text style={s.mutedXs}>tréninků</Text>
                        </View>
                        <View style={s.statCell}>
                          <Text style={s.statVal}>{recordsData.setsCount}</Text>
                          <Text style={s.mutedXs}>sérií</Text>
                        </View>
                        {recordsData.totalVol > 0 ? (
                          <View style={s.statCell}>
                            <Text style={s.statVal}>{fmtInt(recordsData.totalVol)} kg</Text>
                            <Text style={s.mutedXs}>celkový objem</Text>
                          </View>
                        ) : recordsData.totalKm > 0 ? (
                          <View style={s.statCell}>
                            <Text style={s.statVal}>{fmtNum(recordsData.totalKm)} km</Text>
                            <Text style={s.mutedXs}>celkem uběhnuto</Text>
                          </View>
                        ) : recordsData.totalSec > 0 ? (
                          <View style={s.statCell}>
                            <Text style={s.statVal}>{fmtDur(recordsData.totalSec)}</Text>
                            <Text style={s.mutedXs}>celkový čas</Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                  </>
                )
              ) : null}
            </ScrollView>

            {onPick ? (
              <View style={s.detailFooter}>
                <Pressable
                  onPress={() => handlePick(detailDisplayTitle)}
                  style={s.primaryCta}
                >
                  <Text style={s.primaryCtaTxt}>+ Vybrat cvik</Text>
                </Pressable>
              </View>
            ) : null}
            </View>
          ) : null}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const makeStyles = (theme: AppTheme) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.bg },
  stage: { flex: 1, position: 'relative' },
  container: { flex: 1, backgroundColor: theme.bg },
  detailOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: theme.bg,
    zIndex: 20,
    elevation: 20,
  },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },

  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 10,
    gap: 10,
  },
  backPill: {
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  backPillTxt: { color: theme.text, fontSize: 13, fontWeight: '700' },
  topCenter: { flex: 1, alignItems: 'center' },
  topTitle: { color: theme.text, fontSize: 17, fontWeight: '800' },
  favToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  favToggleOn: { borderColor: theme.accent, backgroundColor: theme.accentSoft },
  favToggleTxt: { color: theme.textMuted, fontSize: 12, fontWeight: '700' },
  favToggleTxtOn: { color: theme.accent },

  controlsWrap: { paddingHorizontal: 16, gap: 10, paddingBottom: 8 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: theme.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.border,
    paddingHorizontal: 14,
    paddingVertical: 4,
  },
  searchInput: {
    flex: 1,
    color: theme.text,
    fontSize: 15,
    paddingVertical: 10,
  },
  clearBtn: { paddingHorizontal: 6, paddingVertical: 4 },
  clearBtnTxt: { color: theme.textMuted, fontSize: 20, fontWeight: '600', lineHeight: 22 },

  customPickCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: theme.accentSoft,
    borderWidth: 1,
    borderColor: theme.accentBorder,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  customPickTitle: { color: theme.accent, fontSize: 14, fontWeight: '700' },
  limeArrow: { color: theme.accent, fontSize: 20, fontWeight: '700' },

  filterBarWrap: { marginHorizontal: -16 },
  muscleList: { paddingHorizontal: 16, gap: 8, paddingVertical: 2 },
  muscleChip: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.border,
    paddingHorizontal: 10,
    paddingVertical: 8,
    minWidth: 74,
    gap: 4,
  },
  allMuscleChip: { minWidth: 70, justifyContent: 'center' },
  muscleChipOn: { borderColor: theme.accent, backgroundColor: theme.accentSoft },
  muscleIconBox: { height: 50, justifyContent: 'center', alignItems: 'center' },
  musclePlaceholder: { width: 42, height: 50, borderRadius: 10, backgroundColor: theme.surfaceSubtle },
  muscleChipTxt: { color: theme.textMuted, fontSize: 11, fontWeight: '600', textAlign: 'center' },
  allMuscleTxt: { color: theme.textMuted, fontSize: 12, fontWeight: '700', textAlign: 'center', lineHeight: 16 },
  muscleChipTxtOn: { color: theme.accent, fontWeight: '700' },

  gridContent: { paddingHorizontal: 16, paddingBottom: 28, gap: 12 },
  gridRow: { gap: 12, justifyContent: 'flex-start' },
  gridCard: {
    backgroundColor: theme.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.border,
    overflow: 'hidden',
  },
  cardPressed: { opacity: 0.86 },
  poseStage: {
    backgroundColor: theme.surfaceSubtle,
    margin: 1,
    marginBottom: 0,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    paddingVertical: 4,
  },
  bookmarkPill: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bookmarkPillOn: { borderColor: theme.accentBorder, backgroundColor: theme.accentSoft },
  cardBody: { padding: 12, gap: 4 },
  cardTitle: { color: theme.text, fontSize: 16, fontWeight: '700', lineHeight: 18 },
  cardCaption: { color: theme.textMuted, fontSize: 12 },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    marginTop: 4,
  },
  cardEquip: { color: theme.textDim, fontSize: 11, fontWeight: '600', flex: 1 },
  cardAddBtn: {
    backgroundColor: theme.accentSoft,
    borderWidth: 1,
    borderColor: theme.accentBorder,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  cardAddTxt: { color: theme.accent, fontSize: 11, fontWeight: '700' },

  recentSection: { gap: 8, marginBottom: 4 },
  recentRow: { gap: 10, paddingVertical: 2 },
  recentCard: {
    width: 162,
    backgroundColor: theme.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 12,
    gap: 6,
  },
  recentDate: { color: theme.accent, fontSize: 11, fontWeight: '700' },
  recentTitle: { color: theme.text, fontSize: 13, fontWeight: '700', lineHeight: 17 },
  recentStat: { color: theme.textMuted, fontSize: 12 },

  kicker: { color: theme.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  mutedSm: { color: theme.textMuted, fontSize: 12 },
  mutedXs: { color: theme.textDim, fontSize: 11 },
  bodyTxt: { color: theme.text, fontSize: 14, lineHeight: 20 },
  mutedBodyTxt: { color: theme.textMuted, fontSize: 14, lineHeight: 20 },

  tabBarWrap: { paddingHorizontal: 16, paddingBottom: 10 },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: theme.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 4,
    gap: 4,
  },
  tabItem: { flex: 1, borderRadius: 12, paddingVertical: 9, alignItems: 'center' },
  tabItemOn: { backgroundColor: theme.accent },
  tabTxt: { color: theme.textMuted, fontSize: 13, fontWeight: '700' },
  tabTxtOn: { color: theme.onAccent, fontWeight: '800' },

  detailScroll: { flex: 1 },
  detailContent: { paddingHorizontal: 16, paddingBottom: 32, gap: 14 },
  detailHeroCard: {
    backgroundColor: theme.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 16,
    alignItems: 'center',
    gap: 12,
  },
  badgeRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'center' },
  metaBadge: {
    backgroundColor: theme.surfaceSubtle,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 99,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  metaBadgeTxt: { color: theme.text, fontSize: 12, fontWeight: '600' },
  metaBadgeLime: { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder },
  metaBadgeLimeTxt: { color: theme.accent, fontSize: 12, fontWeight: '700' },

  detailCard: {
    backgroundColor: theme.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 16,
    gap: 12,
  },
  muscleMapStage: { alignItems: 'center', paddingVertical: 4 },
  pickedMuscleBanner: {
    backgroundColor: theme.accentSoft,
    borderWidth: 1,
    borderColor: theme.accentBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignSelf: 'center',
  },
  pickedMuscleTxt: { color: theme.accent, fontSize: 13, fontWeight: '700' },
  muscleLegendGrid: { flexDirection: 'row', gap: 14 },
  legendCol: { flex: 1, gap: 4 },
  legendHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },

  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  stepNumBox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: theme.accentSoft,
    borderWidth: 1,
    borderColor: theme.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stepNumTxt: { color: theme.accent, fontSize: 12, fontWeight: '800' },
  stepBodyTxt: { flex: 1, color: theme.text, fontSize: 14, lineHeight: 21 },

  histTitle: { color: theme.text, fontSize: 15, fontWeight: '700' },
  histSummary: { color: theme.accent, fontSize: 12, fontWeight: '700' },
  setList: { gap: 6 },
  setRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.surfaceSubtle,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  setIdx: { color: theme.textMuted, fontSize: 12, fontWeight: '700', width: 20 },
  typePill: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 8, paddingVertical: 2 },
  typeTxt: { fontSize: 10, fontWeight: '700' },
  setStats: { color: theme.text, fontSize: 13, fontWeight: '600', flex: 1 },

  metricRow: { gap: 8 },
  metricChip: {
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 99,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  metricChipOn: { backgroundColor: theme.accentSoft, borderColor: theme.accent },
  metricChipTxt: { color: theme.textMuted, fontSize: 12, fontWeight: '700' },
  metricChipTxtOn: { color: theme.accent },

  chartCard: {
    backgroundColor: theme.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 16,
    gap: 12,
  },
  chartHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  chartValue: { color: theme.text, fontSize: 22, fontWeight: '800', marginTop: 2 },
  deltaPill: {
    backgroundColor: theme.accentSoft,
    borderWidth: 1,
    borderColor: theme.accentBorder,
    borderRadius: 99,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  deltaTxt: { color: theme.accent, fontSize: 12, fontWeight: '700' },
  deltaNeg: { color: theme.danger },
  chartPointRow: { gap: 6 },
  chartPointChip: {
    backgroundColor: theme.surfaceSubtle,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: theme.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  chartPointChipOn: { borderColor: theme.accent, backgroundColor: theme.accentSoft },
  chartPointTxt: { color: theme.textMuted, fontSize: 11, fontWeight: '600' },
  chartPointTxtOn: { color: theme.accent },

  prGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  prCard: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: theme.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 14,
    gap: 4,
  },
  prBadge: { color: theme.accent, fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  prValue: { color: theme.text, fontSize: 21, fontWeight: '800', marginTop: 2 },

  statRow: { flexDirection: 'row', gap: 12 },
  statCell: {
    flex: 1,
    backgroundColor: theme.surfaceSubtle,
    borderRadius: 14,
    padding: 12,
    gap: 3,
  },
  statVal: { color: theme.text, fontSize: 17, fontWeight: '800' },

  emptyBox: {
    backgroundColor: theme.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 20,
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  emptyTitle: { color: theme.text, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  emptySub: { color: theme.textMuted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  resetBtn: {
    marginTop: 6,
    backgroundColor: theme.accentSoft,
    borderWidth: 1,
    borderColor: theme.accentBorder,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  resetBtnTxt: { color: theme.accent, fontSize: 13, fontWeight: '700' },

  detailFooter: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
    borderTopWidth: 1,
    borderTopColor: theme.borderSubtle,
    backgroundColor: theme.bg,
  },
  primaryCta: {
    backgroundColor: theme.accent,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryCtaTxt: { color: theme.onAccent, fontSize: 15, fontWeight: '800' },
});
