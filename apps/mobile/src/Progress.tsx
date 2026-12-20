import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import type { Entry, ScreenProps } from '@forma/domain';
import { shiftDay, summary } from '@forma/domain/journal';
import { computeGamification, levelRankTitle, RARITY_LABEL } from '@forma/domain/gamification';
import { formatDecimal, formatLength, formatWeight } from '@forma/domain/preferences';
import { analyzeSleep } from '@forma/domain/sleep';
import { useApp } from './AppContext';
import Forecast from './Forecast';
import { AppIcon, type IconName } from './icons';
import { LiquidSegmentControl, SurfaceCard } from './Motion';
import { NutrientTileGrid, type NutrientTileItem } from './NutritionWidgets';
import { SleepOverviewPanel } from './SleepModal';
import type { AppTheme } from './theme';

type Section = 'charts' | 'micros' | 'ranks';
type Metric = 'mass' | 'height' | 'sleep';
type ValuedEntry = Entry & { value: number };

const SECTIONS: readonly { key: Section; label: string; icon: IconName }[] = [
  { key: 'charts', label: 'Grafy', icon: 'trendUp' },
  { key: 'micros', label: 'Minerály', icon: 'calcium' },
  { key: 'ranks', label: 'Ranky', icon: 'trophy' },
];

const METRIC_TABS: readonly { key: Metric; label: string; unit: string; icon: IconName }[] = [
  { key: 'mass', label: 'Váha', unit: 'kg', icon: 'scale' },
  { key: 'height', label: 'Výška', unit: 'cm', icon: 'ruler' },
  { key: 'sleep', label: 'Spánek', unit: 'h', icon: 'moon' },
];

const fmtDay = (day: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return m ? `${+m[3]}. ${+m[2]}.` : day;
};

const latestByDay = (days: string[], list: ValuedEntry[], period?: 'am' | 'pm'): (number | null)[] =>
  days.map((d) => {
    const found = list.find((e) => e.day === d && (period === undefined || e.period === period));
    return found ? found.value : null;
  });

const buildPath = (pts: (number | null)[], xAt: (i: number) => number, yAt: (v: number) => number): string => {
  let d = '';
  let open = false;
  for (let i = 0; i < pts.length; i++) {
    const v = pts[i];
    if (v === null) { open = false; continue; }
    d += `${open ? 'L' : 'M'}${xAt(i).toFixed(1)},${yAt(v).toFixed(1)} `;
    open = true;
  }
  return d.trim();
};

export default function Progress(props: ScreenProps) {
  const { prefs, theme, profile, watchSnap, watchBusy, connectedWatchName, syncWatchNow } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const [section, setSection] = useState<Section>('charts');
  const [tab, setTab] = useState<Metric>('mass');
  const { width } = useWindowDimensions();
  const activeTab = METRIC_TABS.find((t) => t.key === tab) ?? METRIC_TABS[0];
  const cw = Math.max(220, width - 64);
  const ch = 104;

  const fmtMetric = (v: number) =>
    tab === 'mass'
      ? formatWeight(v, prefs.units, prefs.locale, 1)
      : tab === 'height'
        ? formatLength(v, prefs.units, prefs.locale)
        : `${formatDecimal(v, prefs.locale, 1)}\u00A0h`;

  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => shiftDay(props.day, i - 13)), [props.day]);

  const records = useMemo(() => {
    const filtered = props.all.filter(
      (e): e is ValuedEntry => e.kind === tab && e.day <= props.day && typeof e.value === 'number' && Number.isFinite(e.value),
    );
    return filtered.sort((a, b) => (b.day > a.day ? 1 : b.day < a.day ? -1 : b.updated - a.updated || b.created - a.created));
  }, [props.all, props.day, tab]);

  const primary = useMemo(() => latestByDay(days, records, tab === 'height' ? 'am' : undefined), [days, records, tab]);
  const secondary = useMemo(() => (tab === 'height' ? latestByDay(days, records, 'pm') : []), [days, records, tab]);

  const chart = useMemo(() => {
    const vals = [...primary, ...secondary].filter((v): v is number => v !== null);
    if (vals.length === 0) return null;
    const rawMin = Math.min(...vals);
    const rawMax = Math.max(...vals);
    const min = rawMin === rawMax ? rawMin - 0.5 : rawMin;
    const max = rawMin === rawMax ? rawMax + 0.5 : rawMax;
    const xAt = (i: number) => 10 + (i / 13) * (cw - 20);
    const yAt = (v: number) => 12 + (1 - (v - min) / (max - min)) * (ch - 24);
    return {
      min: rawMin, max: rawMax, xAt, yAt,
      p1: buildPath(primary, xAt, yAt),
      p2: tab === 'height' ? buildPath(secondary, xAt, yAt) : '',
    };
  }, [primary, secondary, tab, cw]);

  const microTiles = useMemo<NutrientTileItem[]>(() => {
    const defs: readonly [
      'calcium' | 'vitaminD' | 'magnesium' | 'zinc' | 'iron' | 'phosphorus',
      string,
      string,
      IconName,
      string,
      number,
    ][] = [
      ['calcium', 'Vápník', 'mg', 'calcium', theme.calcium, 0],
      ['vitaminD', 'Vitamin D', 'µg', 'sun', theme.warn, 1],
      ['magnesium', 'Hořčík', 'mg', 'magnesium', '#A78BFA', 0],
      ['zinc', 'Zinek', 'mg', 'zinc', '#4ECDC4', 1],
      ['iron', 'Železo', 'mg', 'iron', '#F87171', 1],
      ['phosphorus', 'Fosfor', 'mg', 'phosphorus', '#FB923C', 0],
    ];
    return defs.map(([key, label, unit, icon, color, decimals]) => {
      const res = summary(props.entries, key);
      return {
        key,
        icon,
        label,
        value:
          res.value === undefined
            ? '—'
            : `${formatDecimal(res.value, prefs.locale, decimals)}\u00A0${unit}`,
        color,
        missing: res.value === undefined,
        partial: res.known > 0 && res.known < res.count,
        badge: res.count > 0 ? `${res.known}/${res.count}` : undefined,
      };
    });
  }, [props.entries, prefs.locale, theme]);

  const todayWorkoutsCount = useMemo(
    () => props.entries.filter((e) => e.kind === 'workout' && e.ended).length,
    [props.entries],
  );
  const todaySetsCount = useMemo(
    () => props.entries.filter((e) => e.kind === 'set' && e.setType !== 'warmup').length,
    [props.entries],
  );
  const sleepAnalysis = useMemo(
    () =>
      analyzeSleep({
        entries: props.all,
        watchSessions: watchSnap?.sleepSessions,
        profile,
        todayWorkouts: todayWorkoutsCount,
        todaySets: todaySetsCount,
        today: props.day,
      }),
    [props.all, watchSnap?.sleepSessions, profile, todayWorkoutsCount, todaySetsCount, props.day],
  );

  const gami = useMemo(
    () => (prefs.visibility.gamification ? computeGamification(props.all, props.day) : null),
    [props.all, props.day, prefs.visibility.gamification],
  );

  const visibleSections = useMemo(
    () =>
      SECTIONS.filter((sec) => {
        if (sec.key === 'micros' && !prefs.visibility.micros) return false;
        if (sec.key === 'ranks' && !prefs.visibility.gamification && !prefs.visibility.forecasts) return false;
        return true;
      }),
    [prefs.visibility.micros, prefs.visibility.gamification, prefs.visibility.forecasts],
  );

  const activeSection: Section = visibleSections.some((v) => v.key === section)
    ? section
    : visibleSections[0]?.key ?? 'charts';

  return (
    <ScrollView style={s.root} contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
      {/* Compact 1-row Rank & Level Strip */}
      {gami && (
        <Pressable style={s.rankStrip} onPress={() => setSection('ranks')}>
          <View style={[s.lvlBadge, { borderColor: theme.rarity.legendary + '88', backgroundColor: theme.rarity.legendary + '1C' }]}>
            <Text style={[s.lvlNum, { color: theme.rarity.legendary }]}>L{gami.level}</Text>
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <View style={s.rowBetween}>
              <Text style={s.rankTitle} numberOfLines={1}>
                {levelRankTitle(gami.level)} · {gami.totalXp} XP
              </Text>
              <Text style={s.muted}>{gami.currentStreak}d série</Text>
            </View>
            <View style={s.barTrack}>
              <View style={[s.barFill, { width: `${Math.max(4, gami.progressPct)}%`, backgroundColor: theme.rarity.legendary }]} />
            </View>
          </View>
        </Pressable>
      )}

      {/* Top Section Switcher (no endless scroll!) */}
      <LiquidSegmentControl<Section>
        items={visibleSections.map((item) => ({
          key: item.key,
          label: item.label,
          icon: item.icon,
        }))}
        activeKey={activeSection}
        onChange={setSection}
      />

      {activeSection === 'charts' && (
        <>
          <LiquidSegmentControl<Metric>
            items={METRIC_TABS.map((item) => ({
              key: item.key,
              label: item.label,
              icon: item.icon,
            }))}
            activeKey={tab}
            onChange={setTab}
            compact
          />

          {tab === 'sleep' ? (
            <SleepOverviewPanel
              analysis={sleepAnalysis}
              connectedWatchName={connectedWatchName}
              heartRateMin={watchSnap?.heartRateMin}
              heartRateAvg={watchSnap?.heartRateAvg}
              syncing={watchBusy}
              onLogSleep={() => props.add('sleep')}
              onSyncWatch={() => void syncWatchNow(props.save)}
            />
          ) : (
            <SurfaceCard style={s.card}>
              <View style={s.rowBetween}>
                <View>
                  <Text style={s.cardTitle}>{activeTab.label} ({activeTab.unit})</Text>
                  <Text style={s.muted}>14 dní do {fmtDay(props.day)}</Text>
                </View>
                <Pressable onPress={() => props.add(tab)} style={s.addBtn}>
                  <Text style={s.addTxt}>+ Přidat</Text>
                </Pressable>
              </View>

              {tab === 'height' && (
                <View style={s.legendRow}>
                  <View style={s.legendItem}><View style={[s.dot, { backgroundColor: theme.accent }]} /><Text style={s.muted}>Ráno</Text></View>
                  <View style={s.legendItem}><View style={[s.dot, { backgroundColor: theme.info }]} /><Text style={s.muted}>Večer</Text></View>
                </View>
              )}

              {chart ? (
                <View style={s.chartBox}>
                  <View style={s.rowBetween}>
                    <Text style={s.axis}>{fmtMetric(chart.max)}</Text>
                    <Text style={s.axis}>{fmtMetric(chart.min)}</Text>
                  </View>
                  <Svg width={cw} height={ch}>
                    <Line x1={10} y1={12} x2={cw - 10} y2={12} stroke={theme.borderSubtle} strokeWidth={1} />
                    <Line x1={10} y1={ch / 2} x2={cw - 10} y2={ch / 2} stroke={theme.borderSubtle} strokeWidth={1} />
                    <Line x1={10} y1={ch - 12} x2={cw - 10} y2={ch - 12} stroke={theme.borderSubtle} strokeWidth={1} />
                    {chart.p2 ? <Path d={chart.p2} stroke={theme.info} strokeWidth={2.2} fill="none" strokeLinecap="round" /> : null}
                    {chart.p1 ? <Path d={chart.p1} stroke={theme.accent} strokeWidth={2.5} fill="none" strokeLinecap="round" /> : null}
                    {secondary.map((v, i) => (v === null ? null : <Circle key={`pm-${i}`} cx={chart.xAt(i)} cy={chart.yAt(v)} r={3.5} fill={theme.info} />))}
                    {primary.map((v, i) => (v === null ? null : <Circle key={`am-${i}`} cx={chart.xAt(i)} cy={chart.yAt(v)} r={3.5} fill={theme.accent} />))}
                  </Svg>
                  <View style={s.rowBetween}>
                    <Text style={s.axis}>{fmtDay(days[0])}</Text>
                    <Text style={s.axis}>{fmtDay(days[13])}</Text>
                  </View>
                </View>
              ) : (
                <View style={s.emptyChart}>
                  <Text style={s.muted}>Žádné záznamy za posledních 14 dní.</Text>
                </View>
              )}
            </SurfaceCard>
          )}

          <SurfaceCard style={s.card}>
            <Text style={s.cardTitle}>Poslední záznamy</Text>
            {records.length === 0 ? (
              <Text style={s.emptyTxt}>Zatím prázdné — přidej první hodnotu.</Text>
            ) : (
              records.slice(0, 5).map((entry, idx) => {
                const periodLabel = tab === 'height' ? (entry.period === 'am' ? ' · Ráno' : entry.period === 'pm' ? ' · Večer' : '') : '';
                return (
                  <Pressable key={entry.id} onPress={() => props.edit(entry)} style={[s.item, idx > 0 && s.itemBorder]}>
                    <Text style={s.itemDate}>{fmtDay(entry.day)}{periodLabel}</Text>
                    <Text style={s.itemVal}>{fmtMetric(entry.value)}</Text>
                  </Pressable>
                );
              })
            )}
          </SurfaceCard>
        </>
      )}

      {activeSection === 'micros' && prefs.visibility.micros && (
        <SurfaceCard style={s.card}>
          <Text style={s.cardTitle}>Minerály a vitaminy dnes</Text>
          <NutrientTileGrid items={microTiles} />
        </SurfaceCard>
      )}

      {activeSection === 'ranks' && (
        <>
          {gami && (
            <SurfaceCard style={s.card}>
              <View style={s.rowBetween}>
                <Text style={s.cardTitle}>Hodnosti & Odznaky</Text>
                <Text style={s.muted}>Nejlepší série: {gami.bestStreak} dní</Text>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {(['common', 'rare', 'epic', 'legendary', 'mythic'] as const).map((key) => (
                  <View
                    key={key}
                    style={{
                      backgroundColor: theme.rarity[key] + '1F',
                      borderWidth: 1,
                      borderColor: theme.rarity[key] + '66',
                      borderRadius: 10,
                      paddingHorizontal: 9,
                      paddingVertical: 5,
                    }}
                  >
                    <Text style={{ color: theme.rarity[key], fontSize: 11.5, fontWeight: '800' }}>
                      {RARITY_LABEL[key]}: {gami.rarityCounts[key]}
                    </Text>
                  </View>
                ))}
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {gami.badges.map((b) => (
                  <View
                    key={b.id}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 5,
                      borderRadius: 10,
                      paddingHorizontal: 9,
                      paddingVertical: 5,
                      backgroundColor: b.unlocked ? theme.rarity[b.rarity] + '22' : theme.surfaceSubtle,
                      borderWidth: 1,
                      borderColor: b.unlocked ? theme.rarity[b.rarity] + '77' : theme.borderSubtle,
                      opacity: b.unlocked ? 1 : 0.45,
                    }}
                  >
                    <AppIcon name={b.unlocked ? 'award' : 'shield'} size={12} color={b.unlocked ? theme.rarity[b.rarity] : theme.textDim} />
                    <Text style={{ color: b.unlocked ? theme.text : theme.textMuted, fontSize: 11.5, fontWeight: '700' }}>
                      {b.title}
                    </Text>
                  </View>
                ))}
              </View>
            </SurfaceCard>
          )}
          {prefs.visibility.forecasts && <Forecast {...props} />}
        </>
      )}
    </ScrollView>
  );
}

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' },
    content: { padding: 14, gap: 12, paddingBottom: 92 },
    rankStrip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: theme.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    lvlBadge: {
      width: 36,
      height: 36,
      borderRadius: 11,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    lvlNum: { fontSize: 13, fontWeight: '900', fontVariant: ['tabular-nums'] },
    rankTitle: { color: theme.text, fontSize: 13.5, fontWeight: '800' },
    barTrack: { height: 5, borderRadius: 3, backgroundColor: theme.surface, overflow: 'hidden' },
    barFill: { height: '100%', borderRadius: 3 },
    seg: {
      flexDirection: 'row',
      backgroundColor: theme.card,
      borderRadius: 14,
      padding: 4,
      borderWidth: 1,
      borderColor: theme.border,
    },
    segBtn: {
      flex: 1,
      flexDirection: 'row',
      gap: 5,
      paddingVertical: 9,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    segActive: { backgroundColor: theme.accent },
    segTxt: { color: theme.textMuted, fontSize: 13, fontWeight: '700' },
    segTxtActive: { color: theme.onAccent, fontWeight: '800' },
    metricRow: { flexDirection: 'row', gap: 8 },
    metricChip: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      paddingVertical: 8,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.card,
    },
    metricChipTxt: { color: theme.textMuted, fontSize: 12.5, fontWeight: '700' },
    card: {
      backgroundColor: theme.card,
      borderRadius: 20,
      padding: 15,
      borderWidth: 1,
      borderColor: theme.border,
      gap: 10,
    },
    rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    cardTitle: { color: theme.text, fontSize: 15.5, fontWeight: '800' },
    muted: { color: theme.textMuted, fontSize: 12 },
    addBtn: { backgroundColor: theme.accent, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999 },
    addTxt: { color: theme.onAccent, fontSize: 13, fontWeight: '800' },
    legendRow: { flexDirection: 'row', gap: 14 },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    dot: { width: 8, height: 8, borderRadius: 4 },
    chartBox: { gap: 4 },
    axis: { color: theme.textMuted, fontSize: 11, fontVariant: ['tabular-nums'] },
    emptyChart: { height: 88, justifyContent: 'center', alignItems: 'center' },
    emptyTxt: { color: theme.textMuted, fontSize: 13 },
    item: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 9 },
    itemBorder: { borderTopWidth: 1, borderTopColor: theme.borderSubtle },
    itemDate: { color: theme.text, fontSize: 14, fontWeight: '600' },
    itemVal: { color: theme.accent, fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  });
