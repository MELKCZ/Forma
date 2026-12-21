import { appAlert } from './DialogContext';
import Party from './Party';
import LiveSets,{LiveStats} from './LiveSets';
import {Finish,Feed} from './Social';
import {SafeAreaView} from 'react-native-safe-area-context';
import React, { useMemo, useState } from 'react';
import { Share, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { Draft, Entry, ScreenProps } from '@forma/domain';
import { generateWorkoutSplit } from '@forma/domain/autoPlanner';
import { encodeMovesWithPhoto } from '@forma/domain/cloudMedia';
import { suggestExercisesForToday } from '@forma/domain/planner';
import { scoreWorkoutPlan } from '@forma/domain/planScore';
import { weightMultiplier } from '@forma/domain/prediction';
import { calcMuscleRecovery } from '@forma/domain/recovery';
import { useApp } from './AppContext';
import {
  deleteCloudWorkout,
  deleteCloudWorkoutsByMatch,
  isCloudConfigured,
  isCloudMediaUri,
  publishWorkoutToCloud,
  queuePendingCloudDelete,
  uploadPhotoToCloud,
} from './cloud';
import { compressPhotoForCloud } from './photoCache';
import Friends from './Friends';
import { AppIcon } from './icons';
import { exercises, muscles } from './exercises';
import { LiquidSegmentControl, SpringPressable, SurfaceCard } from './Motion';
import MuscleMap from './MuscleMap';
import Profile from './Profile';
import type { AppTheme } from './theme';
import LoadMap from './LoadMap';
import ExercisePreview from './ExercisePreview';
import Library from './Library';
import WorkoutShareModal, { type ShareWorkoutPayload } from './WorkoutShareModal';
import { workoutMessage } from './workoutShare';

type Exercise = (typeof exercises)[number];
type SetType = NonNullable<Entry['setType']>;
type SheetState = { mode: 'pick' } | { mode: 'template'; heading: string } | null;
type HistoryItem = { key: string; title: string; day: string; sortTs: number; badge: string; sets: Entry[]; moves: string[]; legacy: boolean };

const SET_LABEL: Record<SetType, string> = { left:'Levá', right:'Pravá', negative:'Negativní', normal: 'Série', warmup: 'Rozcvička', failure: 'Selhání', drop: 'Drop', cardio: 'Kardio', timed: 'Čas' };
const SET_COLOR: Record<SetType, string> = { left:'#70DE85',right:'#CA85F8',negative:'#FFB144', normal: '#A0ABB5', warmup: '#64B5F6', failure: '#FF7070', drop: '#C58AF9', cardio: '#4DD0E1', timed: '#FFD166' };
const MODE_LABEL: Record<Exercise['mode'], string> = { strength: 'Síla', cardio: 'Kardio', timed: 'Čas' };

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const uniq = (list: string[]): string[] => {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    const v = raw.trim();
    const k = v.toLowerCase();
    if (v && !seen.has(k)) { seen.add(k); out.push(v); }
  }
  return out;
};
const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ','));
const fmtInt = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const fmtDur = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
};
const fmtDay = (d: string) => {
  const p = d.split('-');
  return p.length === 3 ? `${Number(p[2])}. ${Number(p[1])}. ${p[0]}` : d;
};
const fmtTime = (ts: number) => {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const fmtMin = (a: number, b: number) => `${Math.max(1, Math.round((b - a) / 60000))} min`;
const fmtSet = (s: Entry) => {
  const p: string[] = [];
  const mult = weightMultiplier(s.name);
  if (typeof s.kg === 'number' && typeof s.reps === 'number') {
    p.push(mult === 2 ? `${fmtNum(s.kg)} kg (×2) × ${s.reps}` : `${fmtNum(s.kg)} kg × ${s.reps}`);
  } else if (typeof s.kg === 'number') {
    p.push(mult === 2 ? `${fmtNum(s.kg)} kg (×2)` : `${fmtNum(s.kg)} kg`);
  } else if (typeof s.reps === 'number') p.push(`${s.reps} opak.`);
  if (typeof s.km === 'number') p.push(`${fmtNum(s.km)} km`);
  if (typeof s.seconds === 'number') p.push(fmtDur(s.seconds));
  if (typeof s.rpe === 'number') p.push(`RPE ${fmtNum(s.rpe)}`);
  if (typeof s.rest === 'number') p.push(`pauza ${fmtDur(s.rest)}`);
  return p.length ? p.join(' · ') : 'Zaznamenáno';
};
const summarize = (sets: Entry[]) => {
  let vol = 0; let km = 0; let sec = 0;
  for (const s of sets) {
    if (s.setType !== 'warmup' && typeof s.kg === 'number' && typeof s.reps === 'number') {
      vol += s.kg * weightMultiplier(s.name) * s.reps;
    }
    if (typeof s.km === 'number') km += s.km;
    if (typeof s.seconds === 'number') sec += s.seconds;
  }
  const p = [`${sets.length} ${sets.length === 1 ? 'série' : sets.length < 5 ? 'série' : 'sérií'}`];
  if (vol > 0) p.push(`${fmtInt(vol)} kg`);
  if (km > 0) p.push(`${fmtNum(km)} km`);
  if (sec > 0) p.push(fmtDur(sec));
  return p.join(' · ');
};
const toWorkoutDraft = (w: Entry, patch: Partial<Pick<Draft, 'name' | 'moves' | 'ended'>>): Draft => {
  const { day: _d, created: _c, updated: _u, zone: _z, offset: _o, ...base } = w;
  return { ...base, ...patch, kind: 'workout', name: patch.name ?? base.name };
};
const buildPreset = (session: string, name: string, last?: Entry, ex?: Exercise): Partial<Draft> => {
  const setType: SetType = last?.setType ?? (ex?.mode === 'cardio' ? 'cardio' : ex?.mode === 'timed' ? 'timed' : 'normal');
  const p: Partial<Draft> = { session, name, setType };
  if (typeof last?.kg === 'number') p.kg = last.kg;
  if (typeof last?.reps === 'number') p.reps = last.reps;
  if (typeof last?.seconds === 'number') p.seconds = last.seconds;
  if (typeof last?.km === 'number') p.km = last.km;
  if (typeof last?.rpe === 'number') p.rpe = last.rpe;
  if (typeof last?.rest === 'number') p.rest = last.rest;
  return p;
};

export default function Gym(
  props: ScreenProps & {
    openActiveWorkout?: (moveName?: string | null) => void;
    onOpenNotifications?: () => void;
  },
) {
  const { prefs, theme, profile, cloudSession, incomingWorkoutInvites } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const { day, entries, all, save, remove, edit, add } = props;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetState>(null);
  const [editTemplateId, setEditTemplateId] = useState<string | null>(null);
  const [sharePayload, setSharePayload] = useState<ShareWorkoutPayload | null>(null);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [tplName, setTplName] = useState('');
  const [detailName, setDetailName] = useState<string | null>(null);
  const [topTab, setTopTab] = useState<'friends' | 'me'>(prefs.visibility.social ? 'friends' : 'me');
  const [visitedTabs, setVisitedTabs] = useState<{ friends: boolean; me: boolean }>(() => ({
    friends: prefs.visibility.social,
    me: !prefs.visibility.social,
  }));
  const handleSelectTopTab = (next: 'friends' | 'me') => {
    setVisitedTabs((prev) => (prev[next] ? prev : { ...prev, [next]: true }));
    setTopTab(next);
  };
  const [startSheetOpen, setStartSheetOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [friendsOpen, setFriendsOpen] = useState(false);
  const [pickerMode, setPickerMode] = useState<'cards' | 'deck'>('deck');
  const [deckIdx, setDeckIdx] = useState(0);
  const [panel, setPanel] = useState<'party' | 'finish' | null>(null);
  const [library, setLibrary] = useState(false);
  const share = (title: string, moves: string[], item?: HistoryItem) => {
    const message = workoutMessage(title, moves, item ? item.badge + ' · ' + summarize(item.sets) : 'Šablona',
      move => item?.sets.filter(st => st.name.toLowerCase() === move.toLowerCase())
        .map(st => SET_LABEL[st.setType ?? 'normal'] + '  ' + fmtSet(st)) ?? []);
    void Share.share({title, message}).catch(() => appAlert('Nepodařilo se otevřít sdílení.'));
  };
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [histLimit, setHistLimit] = useState(10);

  const exByName = useMemo(() => new Map(exercises.map((e) => [e.name.toLowerCase(), e])), []);
  const allEntries = useMemo(() => {
    const m = new Map<string, Entry>();
    for (const e of all) m.set(e.id, e);
    for (const e of entries) m.set(e.id, e);
    return Array.from(m.values());
  }, [all, entries]);

  const { customTemplates, dayActive, setsBySession, historyItems } = useMemo(() => {
    const tpls: Entry[] = [];
    const workouts: Entry[] = [];
    const sets: Entry[] = [];
    for (const e of allEntries) {
      if (e.kind === 'template') tpls.push(e);
      else if (e.kind === 'workout') workouts.push(e);
      else if (e.kind === 'set') sets.push(e);
    }
    tpls.sort((a, b) => b.updated - a.updated);
    const wIds = new Set(workouts.map((w) => w.id));
    const bySession = new Map<string, Entry[]>();
    const legacyByDay = new Map<string, Entry[]>();
    for (const s of sets) {
      if (s.session && wIds.has(s.session)) {
        const list = bySession.get(s.session) ?? [];
        list.push(s);
        bySession.set(s.session, list);
      } else {
        const list = legacyByDay.get(s.day) ?? [];
        list.push(s);
        legacyByDay.set(s.day, list);
      }
    }
    bySession.forEach((l) => l.sort((a, b) => a.created - b.created));
    legacyByDay.forEach((l) => l.sort((a, b) => a.created - b.created));

    const activeOnDay = workouts.filter((w) => w.day === day && !w.ended).sort((a, b) => b.created - a.created);
    const hist: HistoryItem[] = [];
    for (const w of workouts) {
      if (w.day === day && !w.ended) continue;
      const wSets = bySession.get(w.id) ?? [];
      hist.push({
        key: w.id, title: w.name, day: w.day, sortTs: w.ended ?? w.created,
        badge: w.ended ? fmtMin(w.created, w.ended) : 'Nedokončený',
        sets: wSets, moves: uniq([...(w.moves ?? []), ...wSets.map((s) => s.name)]), legacy: false,
      });
    }
    legacyByDay.forEach((gSets, d) => {
      hist.push({
        key: `legacy-${d}`, title: 'Starší záznamy', day: d,
        sortTs: Math.max(...gSets.map((s) => s.created)), badge: 'Bez relace',
        sets: gSets, moves: uniq(gSets.map((s) => s.name)), legacy: true,
      });
    });
    hist.sort((a, b) => b.day.localeCompare(a.day) || b.sortTs - a.sortTs);
    return { customTemplates: tpls, dayActive: activeOnDay, setsBySession: bySession, historyItems: hist };
  }, [allEntries, day]);

  const active = useMemo(() => dayActive.find((w) => w.id === focusedId) ?? dayActive[0], [dayActive, focusedId]);
  const activeSets = useMemo(() => (active ? setsBySession.get(active.id) ?? [] : []), [active, setsBySession]);
  const activeMoves = useMemo(() => (active ? uniq([...(active.moves ?? []), ...activeSets.map((s) => s.name)]) : []), [active, activeSets]);

  const prevByName = useMemo(() => {
    const groups = new Map<string, Map<string, Entry[]>>();
    for (const e of allEntries) {
      if (e.kind !== 'set' || e.day>day || (active && e.session === active.id)) continue;
      const k = e.name.toLowerCase();
      const gKey = e.session ?? `day:${e.day}`;
      const byGroup = groups.get(k) ?? new Map<string, Entry[]>();
      const list = byGroup.get(gKey) ?? [];
      list.push(e);
      byGroup.set(gKey, list);
      groups.set(k, byGroup);
    }
    const latest = new Map<string, { day: string; sets: Entry[] }>();
    groups.forEach((byGroup, k) => {
      let best: Entry[] | null = null;
      let bestTs = -1;
      byGroup.forEach((list) => {
        list.sort((a, b) => a.created - b.created);
        const ts = list[list.length - 1]?.created ?? 0;
        if (ts > bestTs) { bestTs = ts; best = list; }
      });
      if (best && (best as Entry[]).length) {
        const arr = best as Entry[];
        latest.set(k, { day: arr[0].day, sets: arr });
      }
    });
    return latest;
  }, [allEntries, active,day]);

  const filteredExercises = useMemo(() => {
    const q = norm(query.trim());
    if (!q) return exercises;
    return exercises.filter((ex) =>
      norm(ex.name).includes(q) || norm(ex.legacy).includes(q) || norm(ex.equipment).includes(q) ||
      [...ex.primary, ...ex.secondary].some((id) => norm(muscles[id] ?? id).includes(q))
    );
  }, [query]);

  const run = async (fn: () => Promise<void>, title?: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Nepodařilo se uložit změnu.';
      setError(msg);
      if (title) appAlert(title, msg);
    } finally {
      setBusy(false);
    }
  };

  const recovery = useMemo(() => calcMuscleRecovery(allEntries, Date.now(), exercises), [allEntries]);
  const suggestions = useMemo(
    () => suggestExercisesForToday(exercises, recovery.muscles, allEntries, day, 6),
    [recovery.muscles, allEntries, day],
  );
  const pickedPlanScore = useMemo(() => scoreWorkoutPlan(picked, exercises), [picked]);

  const deleteWorkoutWithSets = async (workoutId: string) => {
    const target = allEntries.find((e) => e.id === workoutId);
    const linkedSets = allEntries.filter((e) => e.kind === 'set' && e.session === workoutId);
    for (const st of linkedSets) {
      await remove(st.id);
    }
    await remove(workoutId);
    if (focusedId === workoutId) setFocusedId(null);
    if (target && target.kind === 'workout' && isCloudConfigured() && cloudSession) {
      let cloudId: string | undefined;
      if (target.settings) {
        try {
          const cfg = JSON.parse(target.settings) as { cloudId?: unknown };
          if (typeof cfg.cloudId === 'string' && cfg.cloudId.trim()) cloudId = cfg.cloudId.trim();
        } catch {
          // ignore
        }
      }
      try {
        if (cloudId) {
          await deleteCloudWorkout(cloudId);
        } else {
          await deleteCloudWorkoutsByMatch(target.day, target.name);
        }
      } catch {
        await queuePendingCloudDelete({ cloudId, day: target.day, title: target.name });
      }
    }
  };

  const confirmDeleteWorkout = (workoutId: string, title: string) => {
    appAlert('Smazat trénink?', `Trénink „${title}“ i všechny jeho série budou trvale smazány.`, [
      { text: 'Zrušit', style: 'cancel' },
      {
        text: 'Smazat',
        style: 'destructive',
        onPress: () => void run(() => deleteWorkoutWithSets(workoutId)),
      },
    ]);
  };

  const startWorkout = (name: string, moves: string[]) => run(async () => {
    const cleanMoves = uniq(moves);
    try {
      const created = await save({ kind: 'workout', name, moves: cleanMoves });
      setFocusedId(created.id);
      setStartSheetOpen(false);
      props.openActiveWorkout?.(null);
    } catch (err) {
      setStartSheetOpen(false);
      throw err;
    }
  }, 'Trénink nelze spustit');

  const handleFabPress = () => {
    if (active) {
      props.openActiveWorkout?.(null);
      return;
    }
    setStartSheetOpen(true);
  };
  const removeEmptyMove = (name: string) => {
    if (!active) return;
    const next = activeMoves.filter((m) => m.toLowerCase() !== name.toLowerCase());
    void run(async () => { await save(toWorkoutDraft(active, { moves: next })); });
  };
  const repeatLast = (name: string, last: Entry, ex?: Exercise) => {
    if (!active) return;
    void run(async () => { await save({ ...buildPreset(active.id, name, last, ex), kind: 'set', name,deadline:last.rest?Date.now()+last.rest*1000:undefined }); });
  };
  const openPicker = () => { setQuery(''); setPicked([]); setDeckIdx(0); setSheet({ mode: 'pick' }); };
  const openTemplate = (heading: string, initName = '', initMoves: string[] = [], templateId: string | null = null) => {
    setQuery(''); setTplName(initName); setPicked(uniq(initMoves)); setDeckIdx(0); setEditTemplateId(templateId); setSheet({ mode: 'template', heading });
  };
  const togglePick = (name: string) => {
    const k = name.toLowerCase();
    setPicked((prev) => (prev.some((x) => x.toLowerCase() === k) ? prev.filter((x) => x.toLowerCase() !== k) : [...prev, name]));
  };
  const addCustomQuery = () => {
    const v = query.trim();
    if (!v) return;
    if (!picked.some((x) => x.toLowerCase() === v.toLowerCase())) setPicked((p) => [...p, v]);
    setQuery('');
  };
  const commitSheet = () => {
    if (!sheet) return;
    if (sheet.mode === 'pick') {
      if (!active || !picked.length) return;
      const next = uniq([...activeMoves, ...picked]);
      void run(async () => { await save(toWorkoutDraft(active, { moves: next })); setSheet(null); });
    } else {
      const name = tplName.trim();
      if (!name || !picked.length) return;
      void run(async () => {
        await save({ id: editTemplateId ?? undefined, kind: 'template', name, moves: uniq(picked) });
        setEditTemplateId(null);
        setSheet(null);
      });
    }
  };
  const confirmDeleteTemplate = (tpl: Entry) => {
    appAlert('Smazat šablonu', `Opravdu smazat šablonu „${tpl.name}“?`, [
      { text: 'Zrušit', style: 'cancel' },
      { text: 'Smazat', style: 'destructive', onPress: () => void run(() => remove(tpl.id)) },
    ]);
  };

  const autoGenerateTemplates = () => {
    const generated = generateWorkoutSplit(profile, exercises);
    void run(async () => {
      const existingByName = new Map(customTemplates.map((t) => [t.name.toLowerCase(), t]));
      for (const tpl of generated) {
        const existing = existingByName.get(tpl.name.toLowerCase());
        await save({
          id: existing?.id,
          kind: 'template',
          name: tpl.name,
          moves: tpl.moves,
        });
      }
      appAlert(
        'Tréninkový plán připraven',
        `Vygenerováno ${generated.length} odlišných šablon (${profile.trainingDaysPerWeek}× týdně).`,
      );
    });
  };


  const trimmedQ = query.trim();
  const hasExactMatch = trimmedQ.length > 0 && exercises.some((e) => e.name.toLowerCase() === trimmedQ.toLowerCase());

  const showFriendsTab = prefs.visibility.social;
  const effectiveTab: 'friends' | 'me' = showFriendsTab ? topTab : 'me';

  return (
    <View style={s.screen}>
      {showFriendsTab && incomingWorkoutInvites.length > 0 && (
        <Pressable
          style={[
            s.activeStrip,
            {
              backgroundColor: theme.recoveryFresh + '1F',
              borderColor: theme.recoveryFresh + '66',
            },
          ]}
          onPress={() => props.onOpenNotifications?.()}
          accessibilityRole="button"
        >
          <View style={[s.liveDot, { backgroundColor: theme.recoveryFresh }]} />
          <View style={{ flex: 1 }}>
            <Text style={[s.activeStripTxt, { color: theme.recoveryFresh }]} numberOfLines={1}>
              Pozvánka do tréninku ({incomingWorkoutInvites.length})
            </Text>
            <Text style={s.mutedSm} numberOfLines={1}>
              {(incomingWorkoutInvites[0].hostProfile?.display_name ?? 'Přítel')} · {incomingWorkoutInvites[0].workout.title}
            </Text>
          </View>
          <Text style={[s.activeStripLink, { color: theme.recoveryFresh }]}>Otevřít</Text>
          <AppIcon name="chevronRight" size={16} color={theme.recoveryFresh} />
        </Pressable>
      )}
      {active && (
        <Pressable
          style={s.activeStrip}
          onPress={() => props.openActiveWorkout?.(null)}
          accessibilityRole="button"
        >
          <View style={s.liveDot} />
          <View style={{ flex: 1 }}>
            <Text style={s.activeStripTxt} numberOfLines={1}>
              Probíhá: {active.name}
            </Text>
            <Text style={s.mutedSm} numberOfLines={1}>
              {activeMoves.length} cviků · {activeSets.length} sérií · od {fmtTime(active.created)}
            </Text>
          </View>
          <Text style={s.activeStripLink}>Otevřít</Text>
          <AppIcon name="chevronRight" size={16} color={theme.accent} />
        </Pressable>
      )}
      {showFriendsTab && (
        <View style={s.topSwitcher}>
          <View style={{ width: 68 }} />
          <View style={{ flex: 1, maxWidth: 224 }}>
            <LiquidSegmentControl<'friends' | 'me'>
              items={[
                { key: 'friends', label: 'Přátelé', icon: 'users' },
                { key: 'me', label: 'Já', icon: 'user' },
              ]}
              activeKey={effectiveTab}
              onChange={handleSelectTopTab}
              compact
            />
          </View>
          <View style={{ flexDirection: 'row', gap: 4, width: 68, justifyContent: 'flex-end', paddingRight: 8 }}>
            <Pressable onPress={() => setFriendsOpen(true)} style={s.topIconBtn} accessibilityLabel="Přátelé a hledání">
              <AppIcon name="userPlus" size={18} color={theme.textMuted} />
            </Pressable>
            <Pressable onPress={() => setProfileOpen(true)} style={s.topIconBtn} accessibilityLabel="Veřejný profil">
              <AppIcon name="award" size={18} color={theme.gymAccent} />
            </Pressable>
          </View>
        </View>
      )}

      {(visitedTabs.friends || effectiveTab === 'friends') && showFriendsTab && (
        <View style={{ flex: 1, display: effectiveTab === 'friends' ? 'flex' : 'none' }}>
          <Pressable
            onPress={() => setFriendsOpen(true)}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              marginHorizontal: 14,
              marginTop: 10,
              backgroundColor: theme.card,
              borderRadius: theme.cardRadius,
              borderWidth: 1,
              borderColor: theme.border,
              paddingHorizontal: 13,
              paddingVertical: 10,
            }}
          >
            <AppIcon name="users" size={16} color={theme.accent} />
            <Text style={{ flex: 1, color: theme.text, fontSize: 13, fontWeight: '800' }}>
              Moji přátelé · přidat & spravovat
            </Text>
            <AppIcon name="chevronRight" size={15} color={theme.textMuted} />
          </Pressable>
          <Feed all={allEntries} embedded isActive={effectiveTab === 'friends'} save={save} onDeleteWorkout={deleteWorkoutWithSets} />
        </View>
      )}
      {(visitedTabs.me || effectiveTab === 'me') && (
        <ScrollView
          style={[s.screen, { display: effectiveTab === 'me' ? 'flex' : 'none' }]}
          contentContainerStyle={s.content}
          keyboardShouldPersistTaps="handled"
        >
          {error ? (
            <View style={s.errBox}>
              <Text style={s.errTxt}>{error}</Text>
              <Pressable onPress={() => setError(null)} hitSlop={8}><Text style={s.errClose}>×</Text></Pressable>
            </View>
          ) : null}

          <LoadMap {...props} recovery={recovery} />

          <Pressable onPress={() => setLibrary(true)} accessibilityRole="button">
            <SurfaceCard style={s.libraryBanner}>
              <View style={[s.menuIconWrap, { backgroundColor: theme.surfaceSubtle, borderColor: theme.border }]}>
                <AppIcon name="book" size={18} color={theme.info} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.menuTileTitle}>Knihovna cviků</Text>
                <Text style={s.mutedSm}>{exercises.length} cviků · technika, svaly a rekordy</Text>
              </View>
              <AppIcon name="chevronRight" size={18} color={theme.gymAccent} />
            </SurfaceCard>
          </Pressable>

          {suggestions.length > 0 && (
            <SurfaceCard style={s.card}>
              <View style={s.rowBetween}>
                <View>
                  <Text style={s.kicker}>NAVRŽENO PODLE REGENERACE</Text>
                  <Text style={s.h1}>Doporučené cviky na dnešek</Text>
                </View>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tplRow}>
                {suggestions.map((sg) => {
                  const ex = exByName.get(sg.name.toLowerCase());
                  return (
                    <Pressable
                      key={sg.name}
                      style={s.suggestCard}
                      onPress={() => {
                        if (active) {
                          void run(async () => {
                            await save(toWorkoutDraft(active, { moves: uniq([...activeMoves, sg.name]) }));
                            props.openActiveWorkout?.(sg.name);
                          });
                        } else {
                          void startWorkout('Volný trénink', [sg.name]);
                        }
                      }}
                    >
                      <View style={s.suggestPose}>
                        {ex && <ExercisePreview exercise={ex} height={76} radius={10} />}
                      </View>
                      <Text style={s.tplTitle} numberOfLines={1}>{sg.name}</Text>
                      <Text style={s.mutedSm} numberOfLines={2}>{sg.reason}</Text>
                      <View style={s.miniLime}>
                        <Text style={s.miniLimeTxt}>{active ? '+ Přidat do tréninku' : 'Začít s cvikem'}</Text>
                      </View>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </SurfaceCard>
          )}

          <SurfaceCard style={s.card}>
            <View style={s.rowBetween}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.kicker}>MOJE ŠABLONY · {fmtDay(day).toUpperCase()}</Text>
                <Text style={s.h1}>Vlastní tréninky & šablony</Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable
                style={[s.limeBtn, { flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, paddingVertical: 11 }, busy && s.dim]}
                disabled={busy}
                onPress={() => openTemplate('Nová vlastní šablona')}
              >
                <AppIcon name="plus" size={16} color={theme.onAccent} strokeWidth={2.5} />
                <Text style={[s.limeBtnTxt, { fontSize: 13.5 }]}>Vytvořit vlastní</Text>
              </Pressable>
              <Pressable
                style={[
                  s.outlineBtn,
                  { flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, paddingHorizontal: 10 },
                  busy && s.dim,
                ]}
                disabled={busy}
                onPress={autoGenerateTemplates}
              >
                <AppIcon name="sparkles" size={15} color={theme.gymAccent} />
                <Text style={s.outlineBtnTxt} numberOfLines={1}>
                  Vygenerovat ({profile.trainingDaysPerWeek}×)
                </Text>
              </Pressable>
            </View>
            {customTemplates.length === 0 ? (
              <Text style={s.emptyTxt}>
                Vytvoř si vlastní tréninkový plán tlačítkem „Vytvořit vlastní“ nebo nech algoritmus sestavit split za tebe.
              </Text>
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tplRow}>
                {customTemplates.map((tpl) => {
                  const mv = uniq(tpl.moves ?? []);
                  const sc = scoreWorkoutPlan(mv, exercises);
                  return (
                    <View key={tpl.id} style={[s.tplCard, { width: 208 }]}>
                      <View style={s.rowBetween}>
                        <Text style={s.tplScoreBadge}>{sc.overall}/100 · {sc.grade}</Text>
                        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                          <Pressable
                            disabled={busy}
                            onPress={() => openTemplate('Upravit šablonu', tpl.name, mv, tpl.id)}
                            hitSlop={8}
                            accessibilityLabel="Upravit šablonu"
                          >
                            <AppIcon name="edit" size={14} color={theme.textMuted} />
                          </Pressable>
                          <Pressable disabled={busy} onPress={() => confirmDeleteTemplate(tpl)} hitSlop={8} accessibilityLabel="Smazat šablonu">
                            <AppIcon name="trash" size={14} color={theme.danger} />
                          </Pressable>
                        </View>
                      </View>
                      <Text style={s.tplTitle} numberOfLines={1}>{tpl.name}</Text>
                      <Text style={s.mutedSm} numberOfLines={2}>
                        {mv.length} cviků · ~{sc.estMinutes} min · tlak {sc.pushCount}/{sc.pullCount} tah
                      </Text>
                      <Text style={[s.mutedSm, { color: theme.gymAccent }]} numberOfLines={2}>
                        {sc.tips[0]}
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 7, marginTop: 2 }}>
                        <Pressable
                          style={[s.ghostBtn, { width: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 0 }]}
                          onPress={() => share(tpl.name, mv)}
                          accessibilityLabel="Sdílet šablonu"
                        >
                          <AppIcon name="share" size={15} color={theme.text} />
                        </Pressable>
                        <Pressable
                          style={[s.miniLime, { flex: 1 }, busy && s.dim]}
                          disabled={busy}
                          onPress={() => {
                            if (active) {
                              openTemplate('Upravit šablonu', tpl.name, mv, tpl.id);
                            } else {
                              void startWorkout(tpl.name, mv);
                            }
                          }}
                        >
                          <Text style={s.miniLimeTxt}>{active ? 'Upravit' : 'Spustit'}</Text>
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
              </ScrollView>
            )}
          </SurfaceCard>

          {active ? (
            <Pressable
              style={[s.card, s.activeBorder, { flexDirection: 'row', alignItems: 'center', gap: 12 }]}
              onPress={() => props.openActiveWorkout?.(null)}
            >
              <View style={s.liveDot} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.liveKicker}>PROBÍHAJÍCÍ TRÉNINK · OD {fmtTime(active.created)}</Text>
                <Text style={s.h1} numberOfLines={1}>{active.name}</Text>
                <Text style={s.mutedSm}>{activeMoves.length} cviků · {summarize(activeSets)}</Text>
              </View>
              <View style={s.endBtn}>
                <Text style={s.endBtnTxt}>Otevřít</Text>
              </View>
            </Pressable>
          ) : null}

        <SurfaceCard style={s.card}>
          <Text style={s.kicker}>HISTORIE TRÉNINKŮ</Text>
          {historyItems.length === 0 ? (
            <Text style={s.emptyTxt}>Zatím žádné dokončené tréninky ani dřívější série.</Text>
          ) : (
            historyItems.slice(0, histLimit).map((item) => {
              const isOpen = Boolean(expanded[item.key]);
              return (
                <View key={item.key} style={s.histCard}>
                  <Pressable style={s.rowBetween} onPress={() => setExpanded((p) => ({ ...p, [item.key]: !p[item.key] }))}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.histTitle}>{item.title}</Text>
                      <Text style={s.mutedSm}>{fmtDay(item.day)} · {item.badge} · {item.moves.length} cviků</Text>
                      <Text style={s.histSummary}>{summarize(item.sets)}</Text>
                    </View>
                    <Text style={s.chevron}>{isOpen ? '▲' : '▼'}</Text>
                  </Pressable>
                  {item.moves.length > 0 && !isOpen ? (
                    <Text style={s.mutedSm} numberOfLines={2}>{item.moves.join(' · ')}</Text>
                  ) : null}
                  {isOpen ? (
                    <View style={s.histBody}>
                      {item.moves.map((mName) => {
                        const mSets = item.sets.filter((x) => x.name.toLowerCase() === mName.toLowerCase());
                        return (
                          <View key={mName} style={s.histEx}>
                            <Pressable onPress={() => { setDetailName(mName); }}>
                              <Text style={s.histExName}>{mName} {mSets.length ? `(${mSets.length})` : ''}</Text>
                            </Pressable>
                            {mSets.map((st, i) => {
                              const t: SetType = st.setType ?? 'normal';
                              return (
                                <Pressable key={st.id} style={s.setRow} onPress={() => edit(st)}>
                                  <Text style={s.setIdx}>{i + 1}.</Text>
                                  <View style={[s.typePill, { borderColor: SET_COLOR[t] }]}>
                                    <Text style={[s.typeTxt, { color: SET_COLOR[t] }]}>{SET_LABEL[t]}</Text>
                                  </View>
                                  <Text style={s.setStats} numberOfLines={1}>{fmtSet(st)}</Text>
                                </Pressable>
                              );
                            })}
                          </View>
                        );
                      })}
                    </View>
                  ) : null}
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                    {item.moves.length > 0 && (
                      <Pressable
                        style={[s.outlineBtn, { flex: 1, flexDirection: 'row', justifyContent: 'center', gap: 6 }]}
                        onPress={() => {
                          const vol = item.sets.reduce(
                            (acc, st) =>
                              st.setType !== 'warmup' && typeof st.kg === 'number' && typeof st.reps === 'number'
                                ? acc + st.kg * weightMultiplier(st.name) * st.reps
                                : acc,
                            0,
                          );
                          const durMatch = item.badge.match(/(\d+)/);
                          setSharePayload({
                            title: item.title,
                            day: item.day,
                            durationMin: durMatch ? Number(durMatch[1]) : undefined,
                            volumeKg: Math.round(vol),
                            setsCount: item.sets.length,
                            moves: item.moves,
                            fallbackText: workoutMessage(
                              item.title,
                              item.moves,
                              item.badge + ' · ' + summarize(item.sets),
                              (move) =>
                                item.sets
                                  .filter((st) => st.name.toLowerCase() === move.toLowerCase())
                                  .map((st) => SET_LABEL[st.setType ?? 'normal'] + '  ' + fmtSet(st)),
                            ),
                          });
                        }}
                      >
                        <AppIcon name="share" size={14} color={theme.accent} />
                        <Text style={s.outlineBtnTxt}>Sdílet</Text>
                      </Pressable>
                    )}
                    {item.moves.length > 0 && (
                      <Pressable style={[s.saveTplBtn, { flex: 1, alignItems: 'center' }, busy && s.dim]} disabled={busy} onPress={() => openTemplate('Uložit jako šablonu', item.legacy ? `Trénink ${fmtDay(item.day)}` : item.title, item.moves)}>
                        <Text style={s.saveTplTxt}>Šablona</Text>
                      </Pressable>
                    )}
                    {!item.legacy && (
                      <Pressable
                        style={[s.delHistBtn, { minHeight: 38, justifyContent: 'center' }]}
                        disabled={busy}
                        onPress={() => confirmDeleteWorkout(item.key, item.title)}
                        accessibilityLabel="Smazat trénink"
                      >
                        <AppIcon name="trash" size={15} color={theme.danger} />
                      </Pressable>
                    )}
                  </View>
                </View>
              );
            })
          )}
          {historyItems.length > histLimit ? (
            <Pressable style={s.outlineBtn} onPress={() => setHistLimit((n) => n + 15)}>
              <Text style={s.outlineBtnTxt}>Zobrazit starší ({historyItems.length - histLimit})</Text>
            </Pressable>
          ) : null}
        </SurfaceCard>
        </ScrollView>
      )}

      {(!active || effectiveTab === 'friends') && (
        <View style={s.fabWrap}>
          <SpringPressable
            style={[s.fab, busy && s.dim]}
            disabled={busy}
            onPress={handleFabPress}
            accessibilityRole="button"
            accessibilityLabel={active ? 'Pokračovat v tréninku' : 'Nový trénink'}
          >
            <AppIcon name={active ? 'dumbbell' : 'plus'} size={18} color={theme.onAccent} strokeWidth={2.5} />
            <Text style={s.fabTxt}>{active ? 'Pokračovat' : 'Nový trénink'}</Text>
          </SpringPressable>
        </View>
      )}

      <Modal visible={startSheetOpen} transparent animationType="slide" onRequestClose={() => setStartSheetOpen(false)}>
        <Pressable style={s.modalBg} onPress={() => setStartSheetOpen(false)}>
          <Pressable style={s.modalSheet} onPress={() => {}}>
            <View style={s.sheetHandle} />
            <View style={s.rowBetween}>
              <Text style={s.h1}>Nový trénink</Text>
              <Pressable onPress={() => setStartSheetOpen(false)} hitSlop={10}>
                <Text style={s.closeTxt}>Zavřít</Text>
              </Pressable>
            </View>
            <Pressable
              style={[s.limeBtn, { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 7, paddingVertical: 12 }]}
              onPress={() => {
                setStartSheetOpen(false);
                openTemplate('Nová vlastní šablona');
              }}
            >
              <AppIcon name="plus" size={16} color={theme.onAccent} strokeWidth={2.5} />
              <Text style={[s.limeBtnTxt, { fontSize: 14 }]}>Vytvořit vlastní trénink / šablonu</Text>
            </Pressable>
            {customTemplates.length > 0 && (
              <>
                <Text style={s.subLabel}>MOJE ŠABLONY</Text>
                <ScrollView style={{ maxHeight: 165 }} contentContainerStyle={{ gap: 8 }}>
                  {customTemplates.map((tpl) => {
                    const mv = uniq(tpl.moves ?? []);
                    return (
                      <Pressable
                        key={tpl.id}
                        style={s.startTplRow}
                        disabled={busy}
                        onPress={() => void startWorkout(tpl.name, mv)}
                      >
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={s.libName} numberOfLines={1}>{tpl.name}</Text>
                          <Text style={s.mutedSm}>{mv.length} cviků</Text>
                        </View>
                        <Text style={s.limeTxt}>Spustit ›</Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </>
            )}
            <Text style={s.subLabel}>RYCHLÝ START PODLE ZAMĚŘENÍ</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {([
                ['Horní tělo (Upper)', ['Bench Press', 'Pull-Up', 'Barbell Overhead Press', 'Seated Cable Row', 'EZ-Bar Curl']],
                ['Dolní tělo (Leg day)', ['Barbell Back Squat', 'Dumbbell Romanian Deadlift', 'Leg Press', 'Lying Leg Curl', 'Standing Machine Calf Raise']],
                ['Celé tělo (Full body)', ['Barbell Back Squat', 'Bench Press', 'Seated Cable Row', 'Barbell Overhead Press', 'Forearm Plank']],
                ['Push · Tlak', ['Bench Press', 'Incline Dumbbell Press', 'Barbell Overhead Press', 'Dumbbell Lateral Raise', 'Rope Triceps Pushdown']],
                ['Pull · Tah', ['Pull-Up', 'Bent-Over Barbell Row', 'Cable Face Pull', 'EZ-Bar Curl', 'Dead Hang']],
                ['Volný trénink', []],
              ] as const).map(([label, moves]) => (
                <Pressable
                  key={label}
                  style={[
                    s.startTile,
                    label === 'Volný trénink' && { borderColor: theme.gymAccent, backgroundColor: theme.accentSoft },
                  ]}
                  disabled={busy}
                  onPress={() => void startWorkout(label, [...moves])}
                >
                  <Text style={[s.ghostBtnTxt, { fontWeight: '800', fontSize: 13 }]} numberOfLines={1}>
                    {label}
                  </Text>
                </Pressable>
              ))}
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {profileOpen && <Profile all={allEntries} today={day} save={save} onClose={() => setProfileOpen(false)} />}
      {friendsOpen && <Friends all={allEntries} onClose={() => setFriendsOpen(false)} />}

      <Modal visible={Boolean(sheet)} animationType="slide" transparent onRequestClose={() => !busy && setSheet(null)}>
        <View style={s.modalBg}>
          <View style={s.modalSheet}>
            <View style={s.sheetHandle} />
            <View style={s.rowBetween}>
              <Text style={s.h1}>{sheet?.mode === 'template' ? sheet.heading : 'Přidat cviky do tréninku'}</Text>
              <Pressable disabled={busy} onPress={() => setSheet(null)} hitSlop={10}><Text style={s.closeTxt}>Zavřít</Text></Pressable>
            </View>
            {sheet?.mode === 'template' ? (
              <TextInput value={tplName} onChangeText={setTplName} placeholder="Název šablony (např. Horní tělo A)" placeholderTextColor={theme.textDim} style={s.input} />
            ) : null}
            {sheet?.mode === 'template' && picked.length > 0 && (
              <View style={s.planScoreBox}>
                <View style={s.rowBetween}>
                  <Text style={s.limeTxt}>Hodnocení plánu: {pickedPlanScore.overall}/100 ({pickedPlanScore.grade})</Text>
                  <Text style={s.mutedSm}>~{pickedPlanScore.estMinutes} min</Text>
                </View>
                <Text style={s.mutedSm}>
                  Tlak {pickedPlanScore.pushCount} : {pickedPlanScore.pullCount} tah · Horní {pickedPlanScore.upperCount} : {pickedPlanScore.lowerCount} dolní · Axiální: {pickedPlanScore.axialLoad}
                </Text>
                <Text style={s.mutedSm}>{pickedPlanScore.tips[0]}</Text>
              </View>
            )}
            <LiquidSegmentControl<'deck' | 'cards'>
              items={[
                { key: 'deck', label: 'Karty (Výběr)' },
                { key: 'cards', label: 'Seznam karet' },
              ]}
              activeKey={pickerMode}
              onChange={setPickerMode}
              compact
              inModal
            />
            {picked.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ flexGrow: 0, flexShrink: 0, minHeight: 40, maxHeight: 48 }}
                contentContainerStyle={{ gap: 6, alignItems: 'center', paddingVertical: 4, paddingRight: 6 }}
              >
                {picked.map((name) => (
                  <Pressable key={name} style={[s.chip, s.chipOn, { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32, justifyContent: 'center' }]} onPress={() => togglePick(name)}>
                    <Text style={[s.chipTxt, s.chipTxtOn]} numberOfLines={1}>{name} ×</Text>
                  </Pressable>
                ))}
              </ScrollView>
            ) : null}
            <TextInput value={query} onChangeText={(t) => { setQuery(t); setDeckIdx(0); }} placeholder="Hledat cvik, sval nebo vybavení..." placeholderTextColor={theme.textDim} style={s.input} />
            {pickerMode === 'deck' && filteredExercises.length > 0 ? (() => {
              const cur = filteredExercises[Math.min(deckIdx, filteredExercises.length - 1)];
              const isPicked = picked.some((x) => x.toLowerCase() === cur.name.toLowerCase());
              return (
                <View style={s.exDeckCard}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, overflow: 'hidden' }}>
                    <View style={{ flex: 1, minWidth: 0, overflow: 'hidden', borderRadius: 12 }}>
                      <ExercisePreview exercise={cur} height={118} radius={12} />
                    </View>
                    <View style={{ width: 92, flexShrink: 0, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
                      <MuscleMap primary={cur.primary} secondary={cur.secondary} height={102} />
                    </View>
                  </View>
                  <Text style={s.h1}>{cur.name}</Text>
                  <Text style={s.mutedSm}>{cur.equipment} · {MODE_LABEL[cur.mode]} · {cur.primary.map((m) => muscles[m] ?? m).join(', ')}</Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Pressable
                      disabled={deckIdx === 0}
                      style={[s.ghostBtn, { flex: 1, alignItems: 'center', opacity: deckIdx === 0 ? 0.35 : 1 }]}
                      onPress={() => setDeckIdx((i) => Math.max(0, i - 1))}
                    >
                      <Text style={s.ghostBtnTxt}>Zpět</Text>
                    </Pressable>
                    <Pressable
                      style={[s.outlineBtn, { flex: 1 }]}
                      onPress={() => setDeckIdx((i) => (i + 1) % filteredExercises.length)}
                    >
                      <Text style={s.outlineBtnTxt}>Přeskočit</Text>
                    </Pressable>
                    <Pressable
                      style={[s.limeBtn, { flex: 1, paddingVertical: 9 }]}
                      onPress={() => {
                        if (!isPicked) togglePick(cur.name);
                        setDeckIdx((i) => (i + 1) % filteredExercises.length);
                      }}
                    >
                      <Text style={s.limeBtnTxt}>{isPicked ? 'Další' : 'Přidat'}</Text>
                    </Pressable>
                  </View>
                  <Text style={[s.mutedSm, { textAlign: 'center' }]}>{Math.min(deckIdx, filteredExercises.length - 1) + 1} / {filteredExercises.length}</Text>
                </View>
              );
            })() : (
              <ScrollView style={s.modalList} keyboardShouldPersistTaps="handled">
                {trimmedQ && !hasExactMatch ? (
                  <Pressable style={s.customRow} onPress={addCustomQuery}>
                    <Text style={s.limeTxt}>+ Přidat vlastní cvik „{trimmedQ}“</Text>
                  </Pressable>
                ) : null}
                {filteredExercises.map((ex) => {
                  const isPicked = picked.some((x) => x.toLowerCase() === ex.name.toLowerCase());
                  const inActive = sheet?.mode === 'pick' && activeMoves.some((x) => x.toLowerCase() === ex.name.toLowerCase());
                  return (
                    <View key={ex.name} style={[s.libRow, isPicked && s.libRowOn]}>
                      <Pressable style={{ width: 52, alignItems: 'center' }} onPress={() => setDetailName(ex.name)}>
                        <ExercisePreview exercise={ex} height={54} radius={9} />
                      </Pressable>
                      <Pressable style={{ flex: 1, paddingVertical: 4 }} onPress={() => setDetailName(ex.name)}>
                        <Text style={s.libName}>{ex.name}</Text>
                        <Text style={s.mutedSm}>{ex.equipment} · {MODE_LABEL[ex.mode]}</Text>
                        <Text style={s.mutedSm} numberOfLines={1}>{ex.primary.map((m) => muscles[m] ?? m).join(', ')}</Text>
                      </Pressable>
                      <Pressable style={{ paddingVertical: 14, paddingHorizontal: 6, flexDirection: 'row', alignItems: 'center', gap: 4 }} disabled={inActive} onPress={() => togglePick(ex.name)}>
                        {isPicked && <AppIcon name="check" size={14} color={theme.accent} strokeWidth={2.5} />}
                        <Text style={isPicked ? s.limeTxt : s.mutedSm}>{inActive ? 'V tréninku' : isPicked ? 'Vybráno' : '+ Vybrat'}</Text>
                      </Pressable>
                    </View>
                  );
                })}
              </ScrollView>
            )}
            <Pressable
              style={[s.limeBtn, (busy || !picked.length || (sheet?.mode === 'template' && !tplName.trim())) && s.dim]}
              disabled={busy || !picked.length || (sheet?.mode === 'template' && !tplName.trim())}
              onPress={commitSheet}
            >
              <Text style={s.limeBtnTxt}>{sheet?.mode === 'template' ? `Uložit šablonu (${picked.length})` : `Přidat do tréninku (${picked.length})`}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {panel==='finish'&&active&&<Finish workout={active} sets={activeSets} all={allEntries} onCancel={()=>setPanel(null)}
        onDiscard={async () => {
          await deleteWorkoutWithSets(active.id);
          setPanel(null);
        }}
        onFinish={async(name,settings)=>{
          const endedTs = Date.now();
          await save({...toWorkoutDraft(active,{name,ended:endedTs}),settings});
          setFocusedId(null);
          setPanel(null);
          if (prefs.visibility.social) setTopTab('friends');
          if (isCloudConfigured() && cloudSession) {
            try {
              const cfg = JSON.parse(settings) as {
                visibility?: string;
                durationMin?: number;
                volumeKg?: number;
                setsCount?: number;
                category?: string;
                difficulty?: string;
                difficultyNum?: number;
                text?: string;
                photo?: string;
                moves?: string[];
                cloudId?: string;
              };
              if (cfg.visibility === 'friends' || cfg.visibility === 'public') {
                let photoUrl: string | undefined;
                if (cfg.photo) {
                  if (isCloudMediaUri(cfg.photo)) photoUrl = cfg.photo;
                  else if (cfg.photo.startsWith('file://')) {
                    photoUrl = await uploadPhotoToCloud(cfg.photo, 'workout', cfg.visibility).catch(() => undefined);
                  }
                }
                const cleanMoves = cfg.moves ?? activeMoves;
                const cloudMoves = photoUrl
                  ? cleanMoves
                  : encodeMovesWithPhoto(
                      cleanMoves,
                      cfg.photo ? await compressPhotoForCloud(cfg.photo, 640, 68) : undefined,
                      72,
                    );
                const cloudId = await publishWorkoutToCloud({
                  title: name,
                  day: active.day,
                  duration_min: cfg.durationMin,
                  volume_kg: cfg.volumeKg ?? 0,
                  sets_count: cfg.setsCount ?? activeSets.length,
                  category: cfg.category,
                  difficulty: cfg.difficulty,
                  difficulty_num: cfg.difficultyNum,
                  public_text: cfg.text,
                  moves_json: cloudMoves,
                  photo_url: photoUrl ?? null,
                  visibility: cfg.visibility,
                });
                if (cloudId) {
                  await save({
                    ...toWorkoutDraft(active, { name, ended: endedTs }),
                    settings: JSON.stringify({ ...cfg, ...(photoUrl ? { photo: photoUrl } : {}), cloudId }),
                  });
                }
              }
            } catch {
              appAlert(
                'Uloženo v telefonu',
                'Trénink je bezpečně uložen lokálně. Na feed přátel se nahraje automaticky při dalším připojení k internetu.',
              );
            }
          }
        }}/>}
      {panel==='party'&&active&&<Party workout={active} sets={activeSets} onClose={()=>setPanel(null)}
        onAdopt={async name=>{await save(toWorkoutDraft(active,{moves:uniq([...activeMoves,name])}))}}/>}
      {(library || detailName) && <Library all={allEntries} initial={detailName ?? undefined}
        onClose={()=>{setLibrary(false);setDetailName(null)}}
        onPick={detailName ? undefined : (name)=>{
          if(!name.trim() || name.length>96){appAlert('Použij název do 96 znaků.');return;}
          if(sheet){setPicked(prev=>uniq([...prev,name])); setLibrary(false)}
          else if(active){void run(async()=>{await save(toWorkoutDraft(active,{moves:uniq([...activeMoves,name])})); setLibrary(false)})}
          else appAlert(name,'Kam chceš cvik přidat?',[
            {text:'Zrušit',style:'cancel'},
            {text:'Nová šablona',onPress:()=>{setLibrary(false);openTemplate('Nová šablona','',[name])}},
            {text:'Zahájit trénink',onPress:()=>{setLibrary(false);void startWorkout('Volný trénink',[name])}},
          ])
        }} />}
      <WorkoutShareModal payload={sharePayload} onClose={() => setSharePayload(null)} />
    </View>
  );
}

const makeStyles = (theme: AppTheme) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: 'transparent' },
  content: { padding: 16, gap: 14, paddingBottom: 104 },
  topSwitcher: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 10,
    gap: 8,
    backgroundColor: 'transparent',
  },
  topIconBtn: {
    width: 34,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  libraryBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
  },
  suggestCard: {
    width: 176,
    backgroundColor: theme.cardElevated,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 11,
    gap: 6,
  },
  suggestPose: {
    backgroundColor: theme.surfaceSubtle,
    borderRadius: 11,
    alignItems: 'center',
    paddingVertical: 6,
  },
  tplScoreBadge: {
    color: theme.gymAccent,
    fontSize: 10.5,
    fontWeight: '900',
    backgroundColor: theme.accentSoft,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  delHistBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.dangerBg,
    borderWidth: 1,
    borderColor: theme.dangerBorder,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  planScoreBox: {
    backgroundColor: theme.accentSoft,
    borderWidth: 1,
    borderColor: theme.accentBorder,
    borderRadius: 12,
    padding: 10,
    gap: 3,
  },
  pickerTab: {
    flex: 1,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surfaceSubtle,
    paddingVertical: 8,
    alignItems: 'center',
  },
  pickerTabOn: { backgroundColor: theme.accent, borderColor: theme.accent },
  pickerTabTxt: { color: theme.textMuted, fontSize: 12.5, fontWeight: '700' },
  exDeckCard: {
    backgroundColor: theme.surfaceSubtle,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 14,
    gap: 10,
    overflow: 'hidden',
  },
  topTabBtn: {
    alignItems: 'center',
    paddingTop: 6,
    minWidth: 96,
  },
  topTabInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingBottom: 10,
  },
  topTabTxt: {
    color: theme.textMuted,
    fontSize: 16,
    fontWeight: '700',
  },
  topTabTxtOn: {
    color: theme.text,
    fontWeight: '900',
  },
  topTabLine: {
    width: '100%',
    height: 3,
    borderRadius: 2,
    backgroundColor: 'transparent',
  },
  activeStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: theme.accentSoft,
    borderWidth: 1,
    borderColor: theme.accentBorder,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.accent,
  },
  activeStripTxt: {
    flex: 1,
    color: theme.text,
    fontSize: 13,
    fontWeight: '700',
  },
  activeStripLink: {
    color: theme.accent,
    fontSize: 12.5,
    fontWeight: '800',
  },
  menuGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  menuTile: {
    flex: 1,
    backgroundColor: theme.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 14,
    gap: 7,
  },
  menuIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuTileTitle: {
    color: theme.text,
    fontSize: 15,
    fontWeight: '800',
  },
  fabWrap: {
    position: 'absolute',
    right: 16,
    bottom: 16,
  },
  fab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: theme.accent,
    borderRadius: 26,
    minHeight: 52,
    paddingHorizontal: 18,
    elevation: 6,
    shadowColor: '#000000',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  fabTxt: {
    color: theme.onAccent,
    fontSize: 14.5,
    fontWeight: '900',
  },
  modalTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  modalBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minWidth: 64,
    minHeight: 40,
  },
  card: { padding: 16, gap: 12 },
  activeBorder: { borderColor: theme.accentBorder },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  kicker: { color: theme.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  liveKicker: { color: theme.accent, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  h1: { color: theme.text, fontSize: 18, fontWeight: '700' },
  subLabel: { color: theme.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.8, marginTop: 4 },
  mutedSm: { color: theme.textMuted, fontSize: 12 },
  bodyTxt: { color: theme.text, fontSize: 14, lineHeight: 20 },
  stepTxt: { color: theme.text, fontSize: 14, lineHeight: 21, marginBottom: 6 },
  limeTxt: { color: theme.accent, fontSize: 13, fontWeight: '700' },
  limeBtn: { backgroundColor: theme.accent, borderRadius: 14, paddingVertical: 13, alignItems: 'center' },
  limeBtnTxt: { color: theme.onAccent, fontSize: 15, fontWeight: '800' },
  ghostBtn: { backgroundColor: theme.surface, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  ghostBtnTxt: { color: theme.accent, fontSize: 13, fontWeight: '700' },
  outlineBtn: { borderWidth: 1, borderColor: theme.border, borderRadius: 12, paddingVertical: 11, alignItems: 'center' },
  outlineBtnTxt: { color: theme.text, fontSize: 13, fontWeight: '600' },
  endBtn: { backgroundColor: theme.dangerBg, borderWidth: 1, borderColor: theme.dangerBorder, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 9 },
  endBtnTxt: { color: theme.danger, fontSize: 13, fontWeight: '700' },
  tplRow: { gap: 10, paddingRight: 4 },
  tplCard: { width: 158, backgroundColor: theme.surfaceSubtle, borderRadius: 14, padding: 12, gap: 5, borderWidth: 1, borderColor: theme.border },
  tplTag: { color: theme.textMuted, fontSize: 10, fontWeight: '700', letterSpacing: 0.7 },
  tplTitle: { color: theme.text, fontSize: 14, fontWeight: '700' },
  miniLime: { backgroundColor: theme.accentSoft, borderWidth: 1, borderColor: theme.accentBorder, borderRadius: 10, paddingVertical: 7, alignItems: 'center', marginTop: 4 },
  miniLimeTxt: { color: theme.accent, fontSize: 12, fontWeight: '700' },
  delTxt: { color: theme.danger, fontSize: 12, fontWeight: '600' },
  chipRow: { gap: 8, alignItems: 'center' },
  chip: { backgroundColor: theme.surfaceSubtle, borderWidth: 1, borderColor: theme.border, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 6 },
  chipOn: { backgroundColor: theme.accentSoft, borderColor: theme.accent },
  chipTxt: { color: theme.textMuted, fontSize: 12, fontWeight: '600' },
  chipTxtOn: { color: theme.accent },
  exBox: { backgroundColor: theme.surfaceSubtle, borderRadius: 14, padding: 12, gap: 8, borderWidth: 1, borderColor: theme.border },
  exHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  exThumb: { width: 74, height: 90, backgroundColor: theme.card, borderRadius: 10, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  exName: { color: theme.text, fontSize: 15, fontWeight: '700' },
  prevTxt: { color: theme.textMuted, fontSize: 11, marginTop: 2 },
  setRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: theme.card, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 9 },
  setIdx: { color: theme.textMuted, fontSize: 12, fontWeight: '700', width: 20 },
  typePill: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 7, paddingVertical: 2 },
  typeTxt: { fontSize: 10, fontWeight: '700' },
  setStats: { color: theme.text, fontSize: 13, fontWeight: '600', flex: 1 },
  editHint: { color: theme.textMuted, fontSize: 11 },
  exActions: { flexDirection: 'row', gap: 8, marginTop: 2 },
  addSetBtn: { flex: 1, backgroundColor: theme.accent, borderRadius: 10, paddingVertical: 9, alignItems: 'center' },
  addSetTxt: { color: theme.onAccent, fontSize: 13, fontWeight: '800' },
  repeatBtn: { flex: 1, backgroundColor: theme.surface, borderRadius: 10, paddingVertical: 9, paddingHorizontal: 8, alignItems: 'center' },
  repeatTxt: { color: theme.text, fontSize: 12, fontWeight: '600' },
  histCard: { backgroundColor: theme.surfaceSubtle, borderRadius: 14, padding: 12, gap: 8, borderWidth: 1, borderColor: theme.border },
  histTitle: { color: theme.text, fontSize: 15, fontWeight: '700' },
  histSummary: { color: theme.accent, fontSize: 12, fontWeight: '600', marginTop: 2 },
  chevron: { color: theme.textMuted, fontSize: 12 },
  histBody: { gap: 8, paddingTop: 4 },
  histEx: { gap: 5 },
  histExName: { color: theme.text, fontSize: 13, fontWeight: '700' },
  saveTplBtn: { alignSelf: 'flex-start', backgroundColor: theme.surface, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  saveTplTxt: { color: theme.accent, fontSize: 12, fontWeight: '700' },
  emptyTxt: { color: theme.textMuted, fontSize: 13, lineHeight: 19 },
  errBox: { backgroundColor: theme.dangerBg, borderWidth: 1, borderColor: theme.dangerBorder, borderRadius: 14, padding: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  errTxt: { color: theme.danger, fontSize: 13, flex: 1 },
  errClose: { color: theme.danger, fontSize: 18, fontWeight: '700' },
  modalBg: { flex: 1, backgroundColor: theme.overlay, justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: theme.modalSurface, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 18, paddingTop: 10, gap: 11, maxHeight: '88%', borderTopWidth: 1.2, borderTopColor: theme.glassRimTop },
  sheetHandle: { width: 38, height: 4, borderRadius: 2, backgroundColor: theme.border, alignSelf: 'center', marginBottom: 4 },
  startTile: { width: '48.4%', alignItems: 'center', paddingVertical: 13, paddingHorizontal: 8, borderRadius: 14, backgroundColor: theme.modalCardBg, borderWidth: 1, borderColor: theme.borderSubtle },
  startTplRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 13, borderRadius: 14, backgroundColor: theme.modalCardBg, borderWidth: 1, borderColor: theme.borderSubtle },
  closeTxt: { color: theme.accent, fontSize: 14, fontWeight: '700' },
  input: { backgroundColor: theme.surfaceSubtle, borderWidth: 1, borderColor: theme.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, color: theme.text, fontSize: 14 },
  modalList: { maxHeight: 360 },
  customRow: { backgroundColor: theme.accentSoft, borderWidth: 1, borderColor: theme.accentBorder, borderRadius: 12, padding: 12, marginBottom: 8 },
  libRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 10, borderRadius: 12, backgroundColor: theme.surfaceSubtle, marginBottom: 6, borderWidth: 1, borderColor: theme.borderSubtle },
  libRowOn: { borderColor: theme.accent, backgroundColor: theme.accentSoft },
  libName: { color: theme.text, fontSize: 14, fontWeight: '700' },
  detailMap: { alignItems: 'center', paddingVertical: 8 },
  dim: { opacity: 0.45 },
});
