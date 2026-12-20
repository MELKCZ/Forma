import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { Entry, ScreenProps } from '@forma/domain';
import { summary } from '@forma/domain/journal';
import { formatDecimal, formatLength, formatWeight } from '@forma/domain/preferences';
import { analyzeSleep } from '@forma/domain/sleep';
import { useApp } from './AppContext';
import { appAlert } from './DialogContext';
import { AppIcon, type IconName } from './icons';
import { LiquidSegmentControl, SurfaceCard } from './Motion';
import MuscleMap from './MuscleMap';
import Nutrition from './Nutrition';
import SleepModal from './SleepModal';
import type { AppTheme } from './theme';

type GrowthTab = 'mobility' | 'measure';

type MobilityMove = {
  name: string;
  sec: number;
  icon: IconName;
  focus: readonly string[];
  primaryMuscles: readonly string[];
  secondaryMuscles: readonly string[];
  steps: readonly string[];
  safety: string;
};

const MOVES: readonly MobilityMove[] = [
  {
    name: 'Vis na hrazdě (Dead Hang)',
    sec: 45,
    icon: 'dumbbell',
    focus: ['Dekomprese páteře', 'Ramena', 'Úchop'],
    primaryMuscles: ['lats', 'forearms'],
    secondaryMuscles: ['upperBack', 'delts'],
    steps: [
      'Uchop hrazdu na šířku ramen a nech nohy volně nebo lehce opřené špičkami.',
      'Uvolni bedra a zhluboka dýchej do spodních žeber bez zadržování dechu.',
    ],
    safety: 'Přestaň při ostré bolesti v ramenou nebo brnění prstů.',
  },
  {
    name: 'Andělé u zdi (Wall Angels)',
    sec: 60,
    icon: 'user',
    focus: ['Hrudní páteř', 'Mezilopatkové svaly'],
    primaryMuscles: ['upperBack', 'traps'],
    secondaryMuscles: ['delts'],
    steps: [
      'Stůj u zdi — paty, hýždě, lopatky a temeno zlehka přiléhají, brada mírně vzad.',
      'Posouvej pokrčené paže nahoru a dolů podél zdi bez prohnutí v bedrech.',
    ],
    safety: 'Rozsah jen do místa, kde udržíš spodní záda přirozeně neutrální.',
  },
  {
    name: 'Kočka–kráva (Cat–Cow)',
    sec: 60,
    icon: 'refresh',
    focus: ['Pohyblivost páteře', 'Pánev'],
    primaryMuscles: ['lowerBack', 'abs'],
    secondaryMuscles: ['upperBack'],
    steps: [
      'Na všech čtyřech (zápěstí pod rameny, kolena pod kyčlemi).',
      'S výdechem plynule vyhrb celá záda, s nádechem jemně povol hrudník dolů.',
    ],
    safety: 'Krk drž v prodloužení páteře bez zaklánění hlavy.',
  },
  {
    name: 'Protažení kyčlí v kleku',
    sec: 60,
    icon: 'trendUp',
    focus: ['Flexory kyčlí', 'Uvolnění beder'],
    primaryMuscles: ['quads', 'glutes'],
    secondaryMuscles: ['abs'],
    steps: [
      'Klekni na jedno koleno (podlož si ho), přední noha v pravém úhlu.',
      'Mírně podsaď pánev, zatni zadní hýždi a posuň boky o pár centimetrů vpřed.',
    ],
    safety: 'Po 30 s vyměň nohy; neprohýbej se v dolní části zad.',
  },
  {
    name: 'Otevření hrudníku vleže',
    sec: 50,
    icon: 'sparkles',
    focus: ['Rotace hrudníku', 'Ramena'],
    primaryMuscles: ['chest', 'upperBack'],
    secondaryMuscles: ['obliques'],
    steps: [
      'Lehni si na bok, pokrčená kolena u sebe, paže natažené před sebou.',
      'Pomalým obloukem otevři horní paži na druhou stranu a sleduj ji pohledem.',
    ],
    safety: 'Po 25 s vystřídej strany; pohyb dělej plynule bez švihu.',
  },
];

const fmt = (v: number | undefined, unit: string, dec = 1) =>
  v === undefined ? '—' : `${(dec ? v.toFixed(dec) : String(Math.round(v))).replace('.', ',')}${unit ? ` ${unit}` : ''}`;

const latest = (entries: Entry[], kind: Entry['kind'], period?: 'am' | 'pm') =>
  entries.reduce<Entry | undefined>(
    (b, e) =>
      e.kind === kind && (period === undefined || e.period === period) &&
      (!b || e.updated > b.updated || (e.updated === b.updated && e.created >= b.created)) ? e : b,
    undefined,
  );

export default function Growth(props: ScreenProps) {
  const { prefs, theme, profile, watchSnap, watchBusy, connectedWatchName, syncWatchNow } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const [tab, setTab] = useState<GrowthTab>('mobility');
  const [sleepOpen, setSleepOpen] = useState(false);
  const busyRef = useRef(false);
  const [busyName, setBusyName] = useState<string | null>(null);
  const [timer, setTimer] = useState<{ name: string; endAt: number } | null>(null);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (!timer) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [timer]);

  const am = latest(props.entries, 'height', 'am');
  const pm = latest(props.entries, 'height', 'pm');
  const mass = latest(props.entries, 'mass');
  const sleep = latest(props.entries, 'sleep');
  const sleepAnalysis = useMemo(
    () =>
      analyzeSleep({
        entries: props.all,
        watchSessions: watchSnap?.sleepSessions,
        profile,
        todayWorkouts: props.entries.filter((e) => e.kind === 'workout' && e.ended).length,
        todaySets: props.entries.filter((e) => e.kind === 'set' && e.setType !== 'warmup').length,
        today: props.day,
      }),
    [props.all, props.entries, watchSnap?.sleepSessions, profile, props.day],
  );
  const sleepDisplayHours = sleep?.value ?? sleepAnalysis.lastNightHours ?? undefined;
  const protein = summary(props.entries, 'protein');
  const calcium = summary(props.entries, 'calcium');
  const doneCount = MOVES.filter((m) => props.entries.some((e) => e.kind === 'mobility' && e.name === m.name)).length;

  const toggleMove = async (name: string, sec: number, existing?: Entry) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyName(name);
    try {
      if (existing) await props.remove(existing.id);
      else await props.save({ kind: 'mobility', name, value: sec });
    } catch {
      appAlert('Chyba', 'Záznam mobility se nepodařilo uložit.');
    } finally {
      busyRef.current = false;
      setBusyName(null);
    }
  };

  const toggleTimer = (name: string, sec: number) => {
    if (timer?.name === name) { setTimer(null); return; }
    const ts = Date.now();
    setNow(ts);
    setTimer({ name, endAt: ts + sec * 1000 });
  };

  return (
    <ScrollView style={s.scroll} contentContainerStyle={s.wrap} showsVerticalScrollIndicator={false}>
      {/* Compact Top Tab Switcher */}
      <LiquidSegmentControl<GrowthTab>
        items={[
          { key: 'mobility', label: `Mobilita (${doneCount}/${MOVES.length})`, icon: 'sparkles' },
          { key: 'measure', label: 'Měření', icon: 'ruler' },
        ]}
        activeKey={tab}
        onChange={setTab}
        compact
      />

      {tab === 'mobility' ? (
        <>
          <SurfaceCard style={s.noteBar}>
            <AppIcon name="shield" size={14} color={theme.growthAccent} />
            <Text style={s.noteTxt}>
              Rutina podporuje postoj a pohyblivost; neprodlužuje kosti po uzavření růstových plotének. Při bolesti přestaň.
            </Text>
          </SurfaceCard>

          {MOVES.map((m) => {
            const done = props.entries.find((e) => e.kind === 'mobility' && e.name === m.name);
            const active = timer !== null && timer.name === m.name;
            const left = timer && active ? Math.max(0, Math.ceil((timer.endAt - now) / 1000)) : m.sec;
            const busy = busyName !== null;
            return (
              <SurfaceCard key={m.name} style={[s.moveCard, done && { borderColor: theme.growthAccent + '88' }]}>
                <View style={s.moveHead}>
                  <View style={s.mapThumb}>
                    <MuscleMap
                      primary={[...m.primaryMuscles]}
                      secondary={[...m.secondaryMuscles]}
                      height={70}
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
                    <View style={s.rowBetween}>
                      <Text style={[s.moveName, { flex: 1, minWidth: 0 }]} numberOfLines={2}>{m.name}</Text>
                      <Text style={s.moveSec}>{m.sec} s</Text>
                    </View>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
                      {m.focus.map((f) => (
                        <View key={f} style={s.focusChip}>
                          <Text style={s.focusTxt}>{f}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                </View>

                <View style={s.stepsBox}>
                  {m.steps.map((step, i) => (
                    <Text key={i} style={s.stepTxt}>{i + 1}. {step}</Text>
                  ))}
                  <Text style={s.safetyTxt}>{m.safety}</Text>
                </View>

                <View style={s.moveActions}>
                  <Pressable
                    style={[s.timerBtn, active && s.timerActive]}
                    onPress={() => toggleTimer(m.name, m.sec)}
                  >
                    <AppIcon name="timer" size={14} color={active ? theme.accent : theme.textMuted} />
                    <Text style={[s.timerTxt, active && s.timerTxtActive]}>
                      {active ? `${left} s · Stop` : `Start ${m.sec} s`}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={[s.doneBtn, done && s.doneBtnOn, busy && s.disabled]}
                    disabled={busy}
                    onPress={() => void toggleMove(m.name, m.sec, done)}
                  >
                    {done && <AppIcon name="check" size={14} color={theme.onAccent} strokeWidth={2.6} />}
                    <Text style={[s.doneTxt, done && s.doneTxtOn]}>{done ? 'Splněno' : 'Splnit'}</Text>
                  </Pressable>
                </View>
              </SurfaceCard>
            );
          })}
        </>
      ) : (
        <>
          <SurfaceCard style={s.card}>
            <Text style={s.cardTitle}>Výška (ráno a večer)</Text>
            <View style={s.row}>
              {([{ label: 'Ráno', period: 'am', entry: am }, { label: 'Večer', period: 'pm', entry: pm }] as const).map((item) => (
                <View key={item.period} style={s.tile}>
                  <Pressable style={s.tileBody} onPress={() => (item.entry ? props.edit(item.entry) : props.add('height', { period: item.period }))}>
                    <Text style={s.tileLabel}>{item.label}</Text>
                    <Text style={s.tileVal}>{formatLength(item.entry?.value, prefs.units, prefs.locale)}</Text>
                  </Pressable>
                  <Pressable style={s.quickBtn} onPress={() => props.add('height', { period: item.period })}>
                    <Text style={s.quickTxt}>+ {item.label}</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          </SurfaceCard>

          <View style={s.row}>
            {([{ kind: 'mass', label: 'Hmotnost', entry: mass }, { kind: 'sleep', label: 'Spánek', entry: sleep }] as const).map((item) => (
              <SurfaceCard key={item.kind} style={[s.card, s.halfCard]}>
                <Pressable
                  style={s.tileBody}
                  onPress={() => {
                    if (item.kind === 'sleep') {
                      setSleepOpen(true);
                    } else {
                      item.entry ? props.edit(item.entry) : props.add(item.kind);
                    }
                  }}
                >
                  <Text style={s.tileLabel}>{item.label}</Text>
                  <Text style={s.tileVal}>
                    {item.kind === 'mass'
                      ? formatWeight(item.entry?.value, prefs.units, prefs.locale, 1)
                      : sleepDisplayHours === undefined
                        ? '—'
                        : `${formatDecimal(sleepDisplayHours, prefs.locale, 1)}\u00A0h`}
                  </Text>
                </Pressable>
                <Pressable style={s.quickBtn} onPress={() => props.add(item.kind)}>
                  <Text style={s.quickTxt}>+ Přidat</Text>
                </Pressable>
              </SurfaceCard>
            ))}
          </View>

          <SurfaceCard style={s.card}>
            <Text style={s.cardTitle}>Výživa pro kosti a svaly</Text>
            <View style={s.row}>
              <View style={s.tile}>
                <View style={s.tileBody}>
                  <Text style={s.tileLabel}>Bílkoviny</Text>
                  <Text style={s.tileVal}>{fmt(protein.value, 'g', 1)}</Text>
                </View>
              </View>
              <View style={s.tile}>
                <View style={s.tileBody}>
                  <Text style={s.tileLabel}>Vápník</Text>
                  <Text style={s.tileVal}>{fmt(calcium.value, 'mg', 0)}</Text>
                </View>
              </View>
            </View>
            {prefs.visibility.micros && <Nutrition {...props} />}
          </SurfaceCard>
        </>
      )}

      {sleepOpen && (
        <SleepModal
          analysis={sleepAnalysis}
          connectedWatchName={connectedWatchName}
          heartRateMin={watchSnap?.heartRateMin}
          heartRateAvg={watchSnap?.heartRateAvg}
          syncing={watchBusy}
          onLogSleep={() => {
            setSleepOpen(false);
            props.add('sleep');
          }}
          onSyncWatch={() => void syncWatchNow(props.save)}
          onClose={() => setSleepOpen(false)}
        />
      )}
    </ScrollView>
  );
}

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    scroll: { flex: 1, backgroundColor: 'transparent' },
    wrap: { padding: 14, paddingBottom: 92, gap: 12 },
    disabled: { opacity: 0.5 },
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
      gap: 6,
      paddingVertical: 9,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    segActive: { backgroundColor: theme.accent },
    segTxt: { color: theme.textMuted, fontSize: 13, fontWeight: '700' },
    segTxtActive: { color: theme.onAccent, fontWeight: '800' },
    noteBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: theme.card,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    noteTxt: { flex: 1, color: theme.textMuted, fontSize: 12, lineHeight: 16 },
    moveCard: {
      backgroundColor: theme.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 13,
      gap: 10,
    },
    moveHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    mapThumb: {
      width: 68,
      height: 76,
      borderRadius: 13,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
    moveName: { flex: 1, color: theme.text, fontSize: 15, fontWeight: '800' },
    moveSec: { color: theme.growthAccent, fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
    focusChip: {
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 7,
      paddingHorizontal: 7,
      paddingVertical: 2,
    },
    focusTxt: { color: theme.textMuted, fontSize: 10.5, fontWeight: '700' },
    stepsBox: {
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 12,
      padding: 10,
      gap: 4,
    },
    stepTxt: { color: theme.text, fontSize: 12.5, lineHeight: 18 },
    safetyTxt: { color: theme.textDim, fontSize: 11, marginTop: 2 },
    moveActions: { flexDirection: 'row', gap: 8 },
    timerBtn: {
      flex: 1,
      flexDirection: 'row',
      gap: 6,
      minHeight: 42,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.surfaceSubtle,
    },
    timerActive: { borderColor: theme.accent, backgroundColor: theme.accentSoft },
    timerTxt: { color: theme.text, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
    timerTxtActive: { color: theme.accent },
    doneBtn: {
      flex: 1,
      flexDirection: 'row',
      gap: 5,
      minHeight: 42,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.accentBorder,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.accentSoft,
    },
    doneBtnOn: { backgroundColor: theme.accent, borderColor: theme.accent },
    doneTxt: { color: theme.accent, fontSize: 13, fontWeight: '800' },
    doneTxtOn: { color: theme.onAccent },
    card: {
      backgroundColor: theme.card,
      borderRadius: 20,
      padding: 15,
      borderWidth: 1,
      borderColor: theme.border,
      gap: 10,
    },
    halfCard: { flex: 1, padding: 0, overflow: 'hidden', gap: 0 },
    cardTitle: { color: theme.text, fontSize: 15.5, fontWeight: '800' },
    row: { flexDirection: 'row', gap: 10 },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    tile: {
      flex: 1,
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: theme.border,
      overflow: 'hidden',
    },
    tileBody: { padding: 13, gap: 4 },
    tileLabel: { color: theme.textMuted, fontSize: 12, fontWeight: '600' },
    tileVal: { color: theme.text, fontSize: 19, fontWeight: '800', fontVariant: ['tabular-nums'] },
    quickBtn: {
      borderTopWidth: 1,
      borderTopColor: theme.borderSubtle,
      paddingVertical: 10,
      alignItems: 'center',
      backgroundColor: theme.accentSoft,
    },
    quickTxt: { color: theme.accent, fontSize: 13, fontWeight: '800' },
  });
