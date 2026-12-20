import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ScreenProps } from '@forma/domain';
import { shiftDay } from '@forma/domain/journal';
import { calcMuscleRecovery, type RecoveryReport, type RecoveryStatus } from '@forma/domain/recovery';
import { useApp } from './AppContext';
import { exercises, muscles } from './exercises';
import { AppIcon } from './icons';
import MuscleMap from './MuscleMap';
import type { AppTheme } from './theme';

type SourceRow = { name: string; pri: number; sec: number; dates: Set<string> };
type MuscleStat = { id: string; pri: number; sec: number };
type ViewMode = 'recovery' | 'load';

const FEATURED_MUSCLES = [
  'chest',
  'delts',
  'lats',
  'upperBack',
  'biceps',
  'triceps',
  'quads',
  'hamstrings',
  'glutes',
  'abs',
  'calves',
  'forearms',
] as const;

const fmtDay = (d: string) => {
  const [, m, day] = d.split('-');
  return m && day ? `${Number(day)}. ${Number(m)}.` : d;
};

const statusLabel = (st: RecoveryStatus) =>
  st === 'fresh' ? 'Čerstvý' : st === 'recovering' ? 'Regeneruje' : 'Zatížený';

function LoadMapInner({ day, all, recovery: recoveryProp }: ScreenProps & { recovery?: RecoveryReport }) {
  const { theme } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const [mode, setMode] = useState<ViewMode>('recovery');
  const [selected, setSelected] = useState<string | null>(null);
  const [showFullMap, setShowFullMap] = useState(false);

  const loadData = useMemo(() => {
    const byName = new Map(exercises.map((ex) => [ex.name.trim().toLowerCase(), ex] as const));
    const days = Array.from({ length: 7 }, (_, i) => shiftDay(day, -i));
    const daySet = new Set(days);
    const stats = new Map<string, MuscleStat>();
    const sources = new Map<string, Map<string, SourceRow>>();
    let workSets = 0;

    const hit = (id: string, exName: string, entryDay: string, role: 'pri' | 'sec') => {
      const st = stats.get(id) ?? { id, pri: 0, sec: 0 };
      st[role] += 1;
      stats.set(id, st);
      const perEx = sources.get(id) ?? new Map<string, SourceRow>();
      const row = perEx.get(exName) ?? { name: exName, pri: 0, sec: 0, dates: new Set() };
      row[role] += 1;
      row.dates.add(entryDay);
      perEx.set(exName, row);
      sources.set(id, perEx);
    };

    for (const e of all) {
      if (e.kind !== 'set' || !daySet.has(e.day)) continue;
      const ex = byName.get(e.name.trim().toLowerCase());
      if (e.setType === 'warmup' || e.setType === 'cardio' || e.setType === 'timed' || ex?.mode === 'cardio' || ex?.mode === 'timed') {
        continue;
      }
      workSets += 1;
      if (!ex) continue;
      ex.primary.forEach((id) => hit(id, ex.name, e.day, 'pri'));
      ex.secondary.forEach((id) => hit(id, ex.name, e.day, 'sec'));
    }
    const list = Array.from(stats.values()).sort((a, b) => (b.pri - a.pri) || (b.sec - a.sec));
    return {
      range: `${fmtDay(days[6] ?? day)} – ${fmtDay(day)}`,
      workSets,
      list,
      priIds: list.filter((m) => m.pri > 0).map((m) => m.id),
      secIds: list.filter((m) => m.sec > 0).map((m) => m.id),
      sources,
    };
  }, [all, day]);

  const recovery = useMemo(
    () => recoveryProp ?? calcMuscleRecovery(all, Date.now(), exercises),
    [recoveryProp, all],
  );

  const recoveryStates = useMemo(() => {
    const out: Record<string, RecoveryStatus> = {};
    for (const m of recovery.muscles) out[m.id] = m.status;
    return out;
  }, [recovery]);

  const toggle = (id: string) => setSelected((cur) => (cur === id ? null : id));
  const activeStat = selected ? loadData.list.find((m) => m.id === selected) : undefined;
  const activeRec = selected ? recovery.byId[selected] : undefined;
  const activeRows = selected
    ? Array.from(loadData.sources.get(selected)?.values() ?? []).sort((a, b) => b.pri + b.sec - (a.pri + a.sec))
    : [];

  const statusColor = (st: RecoveryStatus) =>
    st === 'fresh' ? theme.recoveryFresh : st === 'recovering' ? theme.recoveryMid : theme.recoveryHigh;

  return (
    <View style={s.card}>
      <View style={s.row}>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>Regenerace svalů</Text>
          <Text style={s.muted}>
            {mode === 'recovery' ? 'Podívej se, které partie jsou připravené cvičit' : `${loadData.workSets} pracovních sérií (${loadData.range})`}
          </Text>
        </View>
        <View style={[s.ringBadge, { borderColor: theme.recoveryFresh }]}>
          <Text style={[s.ringTxt, { color: theme.recoveryFresh }]}>{recovery.avgPct}%</Text>
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.iconStrip}>
        {FEATURED_MUSCLES.map((id) => {
          const rec = recovery.byId[id];
          const pct = rec?.pct ?? 100;
          const st: RecoveryStatus = rec?.status ?? 'fresh';
          const col = statusColor(st);
          const on = selected === id;
          return (
            <Pressable
              key={id}
              onPress={() => toggle(id)}
              style={[
                s.muscleCard,
                on && { borderColor: col, backgroundColor: col + '18' },
              ]}
              accessibilityRole="button"
              accessibilityLabel={`${muscles[id] ?? id} ${pct} procent`}
            >
              <MuscleMap primary={[id]} secondary={[]} height={66} />
              <Text style={s.muscleLbl} numberOfLines={1}>
                {muscles[id] ?? id}
              </Text>
              <View style={[s.pctPill, { backgroundColor: col }]}>
                <Text style={s.pctPillTxt}>{pct}%</Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>

      {selected && (
        <View style={s.detail}>
          <View style={s.row}>
            <Text style={s.selTitle}>{muscles[selected] ?? selected}</Text>
            <Pressable onPress={() => setSelected(null)} hitSlop={8}>
              <Text style={s.clear}>Zavřít</Text>
            </Pressable>
          </View>
          {activeRec && (
            <Text style={[s.white12, { color: statusColor(activeRec.status), fontWeight: '800' }]}>
              {statusLabel(activeRec.status)} · {activeRec.pct} %
              {activeRec.hoursSinceLast !== null ? ` · naposledy před ${activeRec.hoursSinceLast} h` : ' · plně zregenerováno'}
            </Text>
          )}
          <Text style={s.muted}>
            Za 7 dní: primární {activeStat?.pri ?? 0}× · sekundární {activeStat?.sec ?? 0}×
          </Text>
          {activeRows.slice(0, 3).map((r) => (
            <View key={r.name} style={s.srcRow}>
              <Text style={s.srcName}>{r.name}</Text>
              <Text style={s.muted}>
                {[r.pri > 0 ? `primární ${r.pri}×` : '', r.sec > 0 ? `sekundární ${r.sec}×` : ''].filter(Boolean).join(' · ')}
              </Text>
            </View>
          ))}
        </View>
      )}

      <View style={s.footerRow}>
        <Pressable
          onPress={() => setMode((m) => (m === 'recovery' ? 'load' : 'recovery'))}
          style={s.smallPill}
        >
          <Text style={s.smallPillTxt}>
            {mode === 'recovery' ? 'Zobrazit 7denní zátěž' : 'Přepnout na regeneraci'}
          </Text>
        </Pressable>
        <Pressable
          onPress={() => setShowFullMap((v) => !v)}
          style={s.smallPill}
        >
          <Text style={[s.smallPillTxt, { color: theme.accent }]}>
            {showFullMap ? 'Skrýt celé tělo' : 'Celá mapa'}
          </Text>
          <AppIcon name={showFullMap ? 'chevronUp' : 'chevronDown'} size={13} color={theme.accent} />
        </Pressable>
      </View>

      {showFullMap && (
        <View style={{ paddingTop: 4 }}>
          <MuscleMap
            primary={selected ? [selected] : mode === 'load' ? loadData.priIds : []}
            secondary={mode === 'load' && !selected ? loadData.secIds : []}
            recoveryStates={mode === 'recovery' ? recoveryStates : undefined}
            height={172}
            onSelect={toggle}
          />
          <Text style={[s.muted, { textAlign: 'center', marginTop: 4 }]}>
            Orientační odhad ze sérií za 96 h a spánku (nejde o zdravotní diagnózu).
          </Text>
        </View>
      )}
    </View>
  );
}

const LoadMap = React.memo(LoadMapInner);
export default LoadMap;

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    card: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 20,
      padding: 15,
      gap: 12,
    },
    row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
    title: { color: theme.text, fontSize: 18, fontWeight: '900' },
    muted: { color: theme.textMuted, fontSize: 12, lineHeight: 16 },
    white12: { color: theme.text, fontSize: 12.5 },
    ringBadge: {
      width: 54,
      height: 54,
      borderRadius: 27,
      borderWidth: 3.5,
      backgroundColor: theme.surfaceSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    ringTxt: { fontSize: 13.5, fontWeight: '900', fontVariant: ['tabular-nums'] },
    iconStrip: { gap: 8, paddingRight: 4 },
    muscleCard: {
      width: 82,
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
      paddingVertical: 8,
      paddingHorizontal: 6,
      alignItems: 'center',
      gap: 5,
    },
    muscleLbl: { color: theme.textMuted, fontSize: 10.5, fontWeight: '700' },
    pctPill: {
      borderRadius: 99,
      paddingHorizontal: 10,
      paddingVertical: 3,
      minWidth: 48,
      alignItems: 'center',
    },
    pctPillTxt: { color: '#07110B', fontSize: 11.5, fontWeight: '900', fontVariant: ['tabular-nums'] },
    detail: {
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 13,
      padding: 12,
      gap: 5,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
    },
    selTitle: { color: theme.accent, fontSize: 15, fontWeight: '800' },
    clear: { color: theme.accent, fontSize: 12, fontWeight: '700' },
    srcRow: { borderTopWidth: 1, borderTopColor: theme.borderSubtle, paddingTop: 5, gap: 2 },
    srcName: { color: theme.text, fontSize: 12.5, fontWeight: '700' },
    footerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    smallPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 10,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
    },
    smallPillTxt: { color: theme.textMuted, fontSize: 11.5, fontWeight: '700' },
  });
