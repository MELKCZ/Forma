import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import type { Draft, Entry, ScreenProps } from '@forma/domain';
import { weightMultiplier } from '@forma/domain/prediction';
import { useApp } from './AppContext';
import {
  deleteCloudWorkout,
  fetchLiveFriendWorkouts,
  getProfilesByIds,
  isCloudConfigured,
  listFriendships,
  upsertLiveCloudWorkout,
  type CloudWorkoutRecord,
  type PublicProfile,
} from './cloud';
import { appAlert } from './DialogContext';
import { exercises, muscles } from './exercises';
import { AppIcon } from './icons';
import Library from './Library';
import LiveSets, { LiveStats } from './LiveSets';
import { hexToRgba, LiquidGlassSheen } from './Motion';
import Party from './Party';
import ExercisePreview from './ExercisePreview';
import { Finish } from './Social';
import type { AppTheme } from './theme';

type Exercise = (typeof exercises)[number];

const uniq = (list: string[]): string[] => {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    const v = raw.trim();
    const k = v.toLowerCase();
    if (v && !seen.has(k)) {
      seen.add(k);
      out.push(v);
    }
  }
  return out;
};

type SharedRoom = {
  friends: string[];
  addedMoves: { name: string; owner: string }[];
  hidden?: Record<string, string[]>;
  adopted?: Record<string, string[]>;
  friendSets?: Record<string, Record<string, unknown[]>>;
};

const ROOM_CHUNK = 1800;
const roomKeyFor = (id: string) => `forma_party_${id.replace(/[^a-zA-Z0-9._-]/g, '_')}`;

async function loadSharedRoom(workoutId: string): Promise<SharedRoom> {
  const key = roomKeyFor(workoutId);
  try {
    const metaRaw = await SecureStore.getItemAsync(`${key}.meta`);
    let raw: string | null = null;
    if (metaRaw) {
      const count = (JSON.parse(metaRaw) as { chunks?: number }).chunks ?? 0;
      const parts: string[] = [];
      for (let i = 0; i < count; i += 1) {
        const part = await SecureStore.getItemAsync(`${key}.c${i}`);
        if (part == null) return { friends: [], addedMoves: [] };
        parts.push(part);
      }
      raw = parts.join('');
    } else {
      raw = await SecureStore.getItemAsync(key);
    }
    if (!raw) return { friends: [], addedMoves: [] };
    const p = JSON.parse(raw) as Partial<SharedRoom>;
    return {
      friends: Array.isArray(p.friends) ? p.friends.filter((x): x is string => typeof x === 'string') : [],
      addedMoves: Array.isArray(p.addedMoves)
        ? p.addedMoves.filter((x): x is { name: string; owner: string } => Boolean(x && typeof x.name === 'string' && typeof x.owner === 'string'))
        : [],
      hidden: p.hidden,
      adopted: p.adopted,
      friendSets: p.friendSets,
    };
  } catch {
    return { friends: [], addedMoves: [] };
  }
}

async function saveSharedRoom(workoutId: string, data: SharedRoom): Promise<void> {
  const key = roomKeyFor(workoutId);
  try {
    const raw = JSON.stringify(data);
    let prev = 0;
    try {
      const m = await SecureStore.getItemAsync(`${key}.meta`);
      if (m) prev = (JSON.parse(m) as { chunks?: number }).chunks ?? 0;
    } catch {
      prev = 0;
    }
    const chunks = Math.max(1, Math.ceil(raw.length / ROOM_CHUNK));
    for (let i = 0; i < chunks; i += 1) {
      await SecureStore.setItemAsync(`${key}.c${i}`, raw.slice(i * ROOM_CHUNK, (i + 1) * ROOM_CHUNK));
    }
    await SecureStore.setItemAsync(`${key}.meta`, JSON.stringify({ chunks }));
    for (let i = chunks; i < prev; i += 1) await SecureStore.deleteItemAsync(`${key}.c${i}`);
  } catch {
    // non-fatal offline fallback
  }
}

const initialsOf = (name: string) => {
  const clean = name.trim();
  if (!clean) return '?';
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
};

const fmtInt = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const fmtDay = (d: string) => {
  const p = d.split('-');
  return p.length === 3 ? `${Number(p[2])}. ${Number(p[1])}.` : d;
};

const toWorkoutDraft = (w: Entry, patch: Partial<Pick<Draft, 'name' | 'moves' | 'ended'>>): Draft => {
  const { day: _d, created: _c, updated: _u, zone: _z, offset: _o, ...base } = w;
  return { ...base, ...patch, kind: 'workout', name: patch.name ?? base.name };
};

export default function ActiveWorkoutModal({
  visible,
  workout,
  all,
  day,
  initialMove,
  autoFinish = false,
  save,
  edit,
  remove,
  onMinimize,
  onDiscard,
  onFinish,
}: {
  visible: boolean;
  workout: Entry;
  all: Entry[];
  day: string;
  initialMove?: string | null;
  autoFinish?: boolean;
  save: ScreenProps['save'];
  edit: ScreenProps['edit'];
  remove: ScreenProps['remove'];
  onMinimize: () => void;
  onDiscard: () => Promise<void>;
  onFinish: (name: string, settings: string) => Promise<void>;
}): React.ReactElement {
  const { theme, cloudSession } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);

  const [focusedMove, setFocusedMove] = useState<string | null>(initialMove ?? null);
  const [focusedDraftCount, setFocusedDraftCount] = useState(0);
  const donePulse = useRef(new Animated.Value(0)).current;
  const [libraryMode, setLibraryMode] = useState<'pick' | 'detail' | null>(null);
  const [detailTarget, setDetailTarget] = useState<string | undefined>(undefined);
  const [finishOpen, setFinishOpen] = useState(false);
  const [partyOpen, setPartyOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [sharedRoom, setSharedRoom] = useState<SharedRoom>({ friends: [], addedMoves: [] });
  const [roomLoaded, setRoomLoaded] = useState(false);
  const [cloudFriends, setCloudFriends] = useState<PublicProfile[]>([]);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [partnerDraft, setPartnerDraft] = useState('');
  const [liveFriendWorkouts, setLiveFriendWorkouts] = useState<CloudWorkoutRecord[]>([]);
  const [liveFriendProfiles, setLiveFriendProfiles] = useState<Record<string, PublicProfile>>({});
  const [liveSharing, setLiveSharing] = useState(false);
  const liveCloudIdRef = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setRoomLoaded(false);
    void loadSharedRoom(workout.id).then((data) => {
      if (!alive) return;
      setSharedRoom(data);
      setRoomLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [workout.id, partyOpen]);

  useEffect(() => {
    if (!roomLoaded) return;
    void saveSharedRoom(workout.id, sharedRoom);
  }, [workout.id, roomLoaded, sharedRoom]);

  const refreshFriendsAndLive = async () => {
    if (!isCloudConfigured() || !cloudSession) return;
    setFriendsLoading(true);
    try {
      const [rows, live] = await Promise.all([
        listFriendships(),
        fetchLiveFriendWorkouts().catch(() => [] as CloudWorkoutRecord[]),
      ]);
      const friendIds = rows
        .filter((r) => r.status === 'accepted')
        .map((r) => (r.requester_id === cloudSession.user_id ? r.addressee_id : r.requester_id));
      const allIds = Array.from(new Set([...friendIds, ...live.map((w) => w.author_id)]));
      const profs = allIds.length > 0 ? await getProfilesByIds(allIds) : [];
      const pMap: Record<string, PublicProfile> = {};
      for (const p of profs) pMap[p.id] = p;
      setCloudFriends(friendIds.map((id) => pMap[id]).filter((p): p is PublicProfile => Boolean(p)));
      setLiveFriendProfiles(pMap);
      setLiveFriendWorkouts(live.filter((w) => w.author_id !== cloudSession.user_id));
    } catch {
      // offline-first safe
    } finally {
      setFriendsLoading(false);
    }
  };

  useEffect(() => {
    if (!inviteOpen) return;
    void refreshFriendsAndLive();
  }, [inviteOpen, cloudSession?.user_id]);

  const moveOwnerMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const item of sharedRoom.addedMoves) {
      m.set(item.name.toLowerCase(), item.owner);
    }
    return m;
  }, [sharedRoom.addedMoves]);

  const inviteMember = (rawName: string) => {
    const clean = rawName.trim();
    if (!clean) return;
    setSharedRoom((prev) => {
      if (prev.friends.some((f) => f.toLowerCase() === clean.toLowerCase())) return prev;
      return { ...prev, friends: [...prev.friends, clean] };
    });
  };

  const removeMember = (name: string) => {
    setSharedRoom((prev) => ({
      ...prev,
      friends: prev.friends.filter((f) => f !== name),
    }));
  };

  const addMoveWithOwner = async (name: string, owner = 'Já') => {
    const clean = name.trim();
    if (!clean || clean.length > 96) {
      appAlert('Neplatný název', 'Použij název cviku do 96 znaků.');
      return;
    }
    const nextMoves = uniq([...activeMoves, clean]);
    await save(toWorkoutDraft(workout, { moves: nextMoves }));
    setSharedRoom((prev) => {
      if (prev.addedMoves.some((x) => x.name.toLowerCase() === clean.toLowerCase())) return prev;
      return { ...prev, addedMoves: [...prev.addedMoves, { name: clean, owner }] };
    });
  };

  useEffect(() => {
    if (visible && initialMove !== undefined) {
      setFocusedMove(initialMove ?? null);
    }
  }, [visible, initialMove]);

  useEffect(() => {
    if (visible && autoFinish) {
      setFinishOpen(true);
    }
  }, [visible, autoFinish]);

  const exByName = useMemo(
    () => new Map(exercises.map((e) => [e.name.toLowerCase(), e])),
    [],
  );

  const activeSets = useMemo(
    () =>
      all
        .filter((e) => e.kind === 'set' && e.session === workout.id)
        .sort((a, b) => a.created - b.created),
    [all, workout.id],
  );

  const activeMoves = useMemo(
    () => uniq([...(workout.moves ?? []), ...activeSets.map((st) => st.name)]),
    [workout.moves, activeSets],
  );

  useEffect(() => {
    if (!liveSharing || !isCloudConfigured() || !cloudSession) return;
    const movesFormatted = activeMoves.map((mv) => {
      const mSets = activeSets.filter((x) => x.name.toLowerCase() === mv.toLowerCase());
      const mult = weightMultiplier(mv);
      const desc = mSets
        .map((st) =>
          typeof st.kg === 'number' && typeof st.reps === 'number'
            ? mult === 2
              ? `${st.kg}×2 ×${st.reps}`
              : `${st.kg}×${st.reps}`
            : st.seconds
              ? `${st.seconds}s`
              : 'OK',
        )
        .join(', ');
      return desc ? `${mv} · ${desc}` : mv;
    });
    const volumeKg = Math.round(
      activeSets.reduce(
        (acc, st) =>
          st.setType !== 'warmup' && st.kg && st.reps
            ? acc + st.kg * weightMultiplier(st.name) * st.reps
            : acc,
        0,
      ),
    );
    void upsertLiveCloudWorkout(liveCloudIdRef.current, {
      title: workout.name,
      day: workout.day,
      volume_kg: volumeKg,
      sets_count: activeSets.length,
      moves_json: movesFormatted,
      visibility: 'friends',
    })
      .then((id) => {
        if (id) liveCloudIdRef.current = id;
      })
      .catch(() => {
        // Offline-first: never block active workout
      });
  }, [liveSharing, activeMoves, activeSets, workout.name, workout.day, cloudSession?.user_id]);

  const prevByName = useMemo(() => {
    const groups = new Map<string, Map<string, Entry[]>>();
    for (const e of all) {
      if (e.kind !== 'set' || e.day > day || e.session === workout.id) continue;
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
        if (ts > bestTs) {
          bestTs = ts;
          best = list;
        }
      });
      if (best && (best as Entry[]).length) {
        const arr = best as Entry[];
        latest.set(k, { day: arr[0].day, sets: arr });
      }
    });
    return latest;
  }, [all, day, workout.id]);

  const handleAddMove = async (name: string) => {
    const clean = name.trim();
    if (!clean || clean.length > 96) {
      appAlert('Neplatný název', 'Použij název cviku do 96 znaků.');
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const nextMoves = uniq([...activeMoves, clean]);
      await save(toWorkoutDraft(workout, { moves: nextMoves }));
      setLibraryMode(null);
      // Lyfta flow: immediately open the newly added exercise full-screen!
      setFocusedMove(clean);
    } catch {
      appAlert('Chyba', 'Cvik se nepodařilo přidat do tréninku.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveMove = (name: string, setCount: number) => {
    if (busy) return;
    const msg =
      setCount > 0
        ? `Odebrat „${name}“ včetně ${setCount} zapsaných sérií z tohoto tréninku?`
        : `Odebrat „${name}“ z tohoto tréninku?`;
    appAlert('Odebrat cvik?', msg, [
      { text: 'Ponechat', style: 'cancel' },
      {
        text: 'Odebrat',
        style: 'destructive',
        onPress: () => {
          setBusy(true);
          const toDelete = activeSets.filter((st) => st.name.toLowerCase() === name.toLowerCase());
          const next = activeMoves.filter((m) => m.toLowerCase() !== name.toLowerCase());
          void (async () => {
            for (const st of toDelete) await remove(st.id);
            await save(toWorkoutDraft(workout, { moves: next }));
            setSharedRoom((prev) => ({
              ...prev,
              addedMoves: prev.addedMoves.filter((x) => x.name.toLowerCase() !== name.toLowerCase()),
            }));
            if (focusedMove?.toLowerCase() === name.toLowerCase()) setFocusedMove(null);
          })()
            .catch(() => appAlert('Chyba', 'Cvik nelze odebrat.'))
            .finally(() => setBusy(false));
        },
      },
    ]);
  };

  const handleConfirmDiscard = () => {
    appAlert(
      'Zrušit trénink?',
      'Aktivní trénink i všechny zapsané série budou trvale smazány.',
      [
        { text: 'Pokračovat', style: 'cancel' },
        {
          text: 'Zahodit trénink',
          style: 'destructive',
          onPress: () => {
            setBusy(true);
            void onDiscard()
              .catch(() => appAlert('Chyba', 'Trénink se nepodařilo smazat.'))
              .finally(() => setBusy(false));
          },
        },
      ],
    );
  };

  const focusedEx: Exercise | undefined = focusedMove
    ? exByName.get(focusedMove.toLowerCase())
    : undefined;
  const focusedSets = focusedMove
    ? activeSets.filter((x) => x.name.toLowerCase() === focusedMove.toLowerCase())
    : [];
  const focusedPrev = focusedMove ? prevByName.get(focusedMove.toLowerCase()) : undefined;
  const focusedAllDone = Boolean(focusedMove && focusedSets.length > 0 && focusedDraftCount === 0);

  const doneMovesCount = useMemo(
    () =>
      activeMoves.filter((m) =>
        activeSets.some((st) => st.name.toLowerCase() === m.toLowerCase()),
      ).length,
    [activeMoves, activeSets],
  );

  const nextUnfinishedMove = useMemo(() => {
    if (!focusedMove) return null;
    const curLow = focusedMove.toLowerCase();
    for (const m of activeMoves) {
      if (m.toLowerCase() === curLow) continue;
      if (!activeSets.some((st) => st.name.toLowerCase() === m.toLowerCase())) {
        return m;
      }
    }
    return null;
  }, [activeMoves, activeSets, focusedMove]);

  useEffect(() => {
    if (focusedAllDone) {
      donePulse.setValue(0);
      Animated.spring(donePulse, {
        toValue: 1,
        damping: 12,
        stiffness: 200,
        useNativeDriver: true,
      }).start();
    } else {
      donePulse.setValue(0);
    }
  }, [focusedAllDone, focusedMove, donePulse]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={focusedMove ? () => setFocusedMove(null) : onMinimize}>
      <SafeAreaView style={s.root} edges={['top', 'bottom']}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {/* Top Bar */}
          <View style={s.topBar}>
            {focusedMove ? (
              <Pressable onPress={() => setFocusedMove(null)} style={s.backBtn} hitSlop={8}>
                <AppIcon name="chevronLeft" size={20} color={theme.text} strokeWidth={2.3} />
                <Text style={s.backTxt}>Přehled</Text>
              </Pressable>
            ) : (
              <Pressable onPress={onMinimize} style={s.iconBtn} hitSlop={8} accessibilityLabel="Minimalizovat trénink">
                <AppIcon name="chevronDown" size={22} color={theme.text} strokeWidth={2.3} />
              </Pressable>
            )}

            <View style={{ flex: 1, alignItems: 'center', paddingHorizontal: 6 }}>
              <Text style={s.topTitle} numberOfLines={1}>
                {focusedMove ? focusedMove : workout.name}
              </Text>
              <Text style={s.topSub} numberOfLines={1}>
                {focusedMove ? workout.name : `${activeMoves.length} cviků`}
              </Text>
            </View>

            <Pressable
              onPress={() => setInviteOpen(true)}
              style={[s.iconBtn, sharedRoom.friends.length > 0 && { borderColor: theme.accentBorder, backgroundColor: theme.accentSoft }]}
              hitSlop={6}
              accessibilityLabel="Pozvat přátele do tréninku"
            >
              <AppIcon name="users" size={18} color={theme.accent} />
            </Pressable>

            <Pressable
              disabled={busy}
              onPress={() => setFinishOpen(true)}
              style={[s.finishPill, busy && { opacity: 0.5 }]}
            >
              <Text style={s.finishTxt}>Dokončit</Text>
            </Pressable>
          </View>

          <View style={{ paddingHorizontal: 14, paddingTop: 10, gap: 8 }}>
            <LiveStats
              workout={workout}
              sets={activeSets}
              doneMoves={doneMovesCount}
              totalMoves={activeMoves.length}
            />
            {sharedRoom.friends.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 6, alignItems: 'center' }}
              >
                {['Já', ...sharedRoom.friends].map((member, idx) => (
                  <View
                    key={`${member}-${idx}`}
                    style={[
                      s.memberPill,
                      idx === 0 && { borderColor: theme.accentBorder, backgroundColor: theme.accentSoft },
                    ]}
                  >
                    <View style={[s.memberAvatar, idx === 0 && { backgroundColor: theme.accent }]}>
                      <Text style={[s.memberAvatarTxt, idx === 0 && { color: theme.onAccent }]}>
                        {initialsOf(member)}
                      </Text>
                    </View>
                    <Text style={s.memberName} numberOfLines={1}>{member}</Text>
                  </View>
                ))}
                <Pressable onPress={() => setInviteOpen(true)} style={s.memberAddBtn}>
                  <AppIcon name="userPlus" size={13} color={theme.accent} />
                  <Text style={s.memberAddTxt}>Pozvat</Text>
                </Pressable>
              </ScrollView>
            )}
          </View>

          {focusedMove ? (
            /* MODE B: Full-screen Focused Exercise Logging (Lyfta style) */
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={s.detailContent}
              keyboardShouldPersistTaps="handled"
            >
              <Animated.View
                style={[
                  s.exHero,
                  focusedAllDone && {
                    borderColor: theme.recoveryFresh,
                    backgroundColor: hexToRgba(theme.recoveryFresh, 0.14),
                    transform: [
                      {
                        scale: donePulse.interpolate({
                          inputRange: [0, 0.5, 1],
                          outputRange: [1, 1.02, 1],
                        }),
                      },
                    ],
                  },
                ]}
              >
                <Pressable
                  style={s.exHeroThumb}
                  onPress={() => {
                    setDetailTarget(focusedMove);
                    setLibraryMode('detail');
                  }}
                >
                  {focusedEx ? (
                    <ExercisePreview exercise={focusedEx} height={74} radius={12} />
                  ) : (
                    <AppIcon name="dumbbell" size={28} color={theme.accent} />
                  )}
                </Pressable>
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  {focusedAllDone && (
                    <View style={s.doneHeroBadge}>
                      <AppIcon name="check" size={11} color="#07130C" strokeWidth={3} />
                      <Text style={s.doneHeroBadgeTxt}>Cvik splněn</Text>
                    </View>
                  )}
                  <Text style={s.exHeroTitle} numberOfLines={2}>
                    {focusedMove}
                  </Text>
                  <Text style={s.exHeroMeta} numberOfLines={1}>
                    {focusedEx
                      ? `${focusedEx.equipment} · ${focusedEx.primary.map((m) => muscles[m] ?? m).join(', ')}`
                      : 'Vlastní cvik'}
                    {sharedRoom.friends.length > 0
                      ? ` · Přidal: ${moveOwnerMap.get(focusedMove.toLowerCase()) ?? 'Já'}`
                      : ''}
                  </Text>
                  {focusedPrev && (
                    <Text style={s.prevMeta}>
                      Minule: {fmtDay(focusedPrev.day)} ({focusedPrev.sets.length} sérií)
                    </Text>
                  )}
                </View>
                <Pressable
                  style={s.infoCircle}
                  onPress={() => {
                    setDetailTarget(focusedMove);
                    setLibraryMode('detail');
                  }}
                  accessibilityLabel="Detail cviku"
                >
                  <AppIcon name="book" size={16} color={theme.accent} />
                </Pressable>
              </Animated.View>

              <LiveSets
                key={focusedMove}
                name={focusedMove}
                session={workout.id}
                sets={focusedSets}
                previous={focusedPrev?.sets ?? []}
                save={save}
                edit={edit}
                remove={remove}
                mode={focusedEx?.mode ?? 'strength'}
                onDraftCountChange={setFocusedDraftCount}
              />

              {focusedAllDone && nextUnfinishedMove && (
                <Pressable
                  style={s.nextMoveBtn}
                  onPress={() => setFocusedMove(nextUnfinishedMove)}
                >
                  <AppIcon name="check" size={16} color="#07130C" strokeWidth={2.8} />
                  <Text style={s.nextMoveTxt} numberOfLines={1}>
                    Další cvik: {nextUnfinishedMove}
                  </Text>
                  <AppIcon name="chevronRight" size={17} color="#07130C" strokeWidth={2.6} />
                </Pressable>
              )}

              <View style={s.detailActions}>
                <Pressable
                  style={[s.primaryBtn, { flex: 1 }]}
                  onPress={() => setLibraryMode('pick')}
                >
                  <AppIcon name="plus" size={17} color={theme.onAccent} strokeWidth={2.5} />
                  <Text style={s.primaryBtnTxt}>Přidat cvik</Text>
                </Pressable>
                <Pressable
                  style={[s.secondaryBtn, { flex: 1 }]}
                  onPress={() => setFocusedMove(null)}
                >
                  <Text style={s.secondaryBtnTxt}>Přehled cviků</Text>
                </Pressable>
              </View>

              <Pressable
                style={s.removeMoveBtn}
                onPress={() => handleRemoveMove(focusedMove, focusedSets.length)}
              >
                <AppIcon name="trash" size={14} color={theme.danger} />
                <Text style={s.removeMoveTxt}>Odebrat tento cvik z tréninku</Text>
              </Pressable>
            </ScrollView>
          ) : (
            /* MODE A: Full-screen Workout Overview */
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={s.overviewContent}
              keyboardShouldPersistTaps="handled"
            >
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable
                  style={({ pressed }) => [s.partyBanner, { flex: 1 }, pressed && { opacity: 0.85 }]}
                  onPress={() => setInviteOpen(true)}
                >
                  <AppIcon name="userPlus" size={17} color={theme.accent} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.partyTitle} numberOfLines={1}>
                      {sharedRoom.friends.length > 0
                        ? `Společný (${sharedRoom.friends.length + 1})`
                        : 'Pozvat přátele'}
                    </Text>
                    <Text style={s.partySub} numberOfLines={1}>
                      {sharedRoom.friends.length > 0 ? 'Spravovat členy & sdílení' : 'Sdílet & převzít cviky'}
                    </Text>
                  </View>
                </Pressable>
                {isCloudConfigured() && cloudSession && (
                  <Pressable
                    onPress={() => {
                      const next = !liveSharing;
                      setLiveSharing(next);
                      if (!next && liveCloudIdRef.current) {
                        const cid = liveCloudIdRef.current;
                        liveCloudIdRef.current = null;
                        void deleteCloudWorkout(cid).catch(() => {});
                      }
                    }}
                    style={[
                      s.partyBanner,
                      liveSharing
                        ? { borderColor: theme.recoveryFresh, backgroundColor: theme.recoveryFresh + '22' }
                        : { borderColor: theme.border, backgroundColor: theme.card },
                    ]}
                  >
                    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: liveSharing ? theme.recoveryFresh : theme.textDim }} />
                    <Text style={{ color: theme.text, fontSize: 12.5, fontWeight: '800' }}>
                      {liveSharing ? 'Živě ZAP' : 'Sdílet živě'}
                    </Text>
                  </Pressable>
                )}
              </View>

              {activeMoves.length === 0 ? (
                <View style={s.emptyCard}>
                  <AppIcon name="dumbbell" size={32} color={theme.accent} />
                  <Text style={s.emptyTitle}>Začni přidáním prvního cviku</Text>
                  <Text style={s.emptySub}>
                    Po vybrání se cvik otevře na celou obrazovku pro rychlé zapisování sérií.
                  </Text>
                  <Pressable style={s.primaryBtn} onPress={() => setLibraryMode('pick')}>
                    <AppIcon name="plus" size={18} color={theme.onAccent} strokeWidth={2.5} />
                    <Text style={s.primaryBtnTxt}>Přidat cvik</Text>
                  </Pressable>
                </View>
              ) : (
                <>
                  {activeMoves.map((moveName, idx) => {
                    const ex = exByName.get(moveName.toLowerCase());
                    const exSets = activeSets.filter(
                      (x) => x.name.toLowerCase() === moveName.toLowerCase(),
                    );
                    const vol = exSets.reduce(
                      (acc, st) =>
                        st.setType !== 'warmup' &&
                        typeof st.kg === 'number' &&
                        typeof st.reps === 'number'
                          ? acc + st.kg * st.reps
                          : acc,
                      0,
                    );
                    const isMoveDone = exSets.length > 0;
                    return (
                      <Pressable
                        key={moveName}
                        style={({ pressed }) => [
                          s.moveCard,
                          isMoveDone && {
                            borderColor: theme.recoveryFresh,
                            backgroundColor: hexToRgba(theme.recoveryFresh, 0.13),
                          },
                          pressed && { opacity: 0.85 },
                        ]}
                        onPress={() => setFocusedMove(moveName)}
                      >
                        <View style={s.moveThumb}>
                          {ex ? (
                            <ExercisePreview exercise={ex} height={60} radius={12} />
                          ) : (
                            <AppIcon name="dumbbell" size={22} color={theme.accent} />
                          )}
                          {isMoveDone && (
                            <View style={s.moveDoneDot}>
                              <AppIcon name="check" size={11} color="#07130C" strokeWidth={3} />
                            </View>
                          )}
                        </View>
                        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                          <Text style={s.moveTitle} numberOfLines={1}>
                            {idx + 1}. {moveName}
                          </Text>
                          <Text style={s.moveSub} numberOfLines={1}>
                            {ex
                              ? ex.primary.map((m) => muscles[m] ?? m).join(', ')
                              : 'Vlastní cvik'}
                          </Text>
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                            <View
                              style={[
                                s.countChip,
                                exSets.length > 0 && {
                                  backgroundColor: theme.accentSoft,
                                  borderColor: theme.accentBorder,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  s.countTxt,
                                  exSets.length > 0 && { color: theme.accent },
                                ]}
                              >
                                {exSets.length} sérií
                              </Text>
                            </View>
                            {vol > 0 && (
                              <View style={s.countChip}>
                                <Text style={s.countTxt}>{fmtInt(vol)} kg</Text>
                              </View>
                            )}
                            {sharedRoom.friends.length > 0 && (
                              <View style={[s.countChip, { borderColor: theme.accentBorder }]}>
                                <Text style={[s.countTxt, { color: theme.accent }]}>
                                  Přidal: {moveOwnerMap.get(moveName.toLowerCase()) ?? 'Já'}
                                </Text>
                              </View>
                            )}
                          </View>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Pressable
                            hitSlop={8}
                            onPress={(ev) => {
                              ev.stopPropagation();
                              setFocusedMove(moveName);
                            }}
                            style={s.editCircle}
                            accessibilityLabel="Upravit cvik a série"
                          >
                            <AppIcon name="edit" size={14} color={theme.textMuted} />
                          </Pressable>
                          <Pressable
                            hitSlop={8}
                            onPress={(ev) => {
                              ev.stopPropagation();
                              handleRemoveMove(moveName, exSets.length);
                            }}
                            style={s.trashCircle}
                            accessibilityLabel="Odebrat cvik"
                          >
                            <AppIcon name="trash" size={14} color={theme.danger} />
                          </Pressable>
                        </View>
                      </Pressable>
                    );
                  })}

                  <Pressable
                    style={s.primaryBtn}
                    onPress={() => setLibraryMode('pick')}
                  >
                    <AppIcon name="plus" size={18} color={theme.onAccent} strokeWidth={2.5} />
                    <Text style={s.primaryBtnTxt}>Přidat cvik</Text>
                  </Pressable>
                </>
              )}

              <Pressable style={s.discardBtn} onPress={handleConfirmDiscard}>
                <AppIcon name="trash" size={15} color={theme.danger} />
                <Text style={s.discardTxt}>Zrušit trénink</Text>
              </Pressable>
            </ScrollView>
          )}
        </KeyboardAvoidingView>

        {libraryMode && (
          <Library
            all={all}
            initial={libraryMode === 'detail' ? detailTarget : undefined}
            onClose={() => {
              setLibraryMode(null);
              setDetailTarget(undefined);
            }}
            onPick={
              libraryMode === 'pick'
                ? (name) => {
                    void handleAddMove(name);
                  }
                : undefined
            }
          />
        )}

        {inviteOpen && (
          <Modal visible transparent animationType="slide" onRequestClose={() => setInviteOpen(false)}>
            <Pressable style={s.inviteBackdrop} onPress={() => setInviteOpen(false)}>
              <Pressable style={s.inviteSheet} onPress={() => {}}>
                <LiquidGlassSheen radius={28} tint={theme.accent} strength={0.6} />
                <View style={s.sheetHandle} />
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.inviteTitle}>Společný trénink</Text>
                    <Text style={s.inviteSub}>Pozvi přátele · stejné přehledné UI</Text>
                  </View>
                  <Pressable onPress={() => setInviteOpen(false)} hitSlop={8}>
                    <AppIcon name="close" size={20} color={theme.textMuted} />
                  </Pressable>
                </View>

                <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ gap: 12, paddingBottom: 12 }}>
                  {sharedRoom.friends.length > 0 && (
                    <View style={s.inviteCard}>
                      <Text style={s.inviteKicker}>V TOMTO TRÉNINKU ({sharedRoom.friends.length + 1})</Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        <View style={[s.memberPill, { borderColor: theme.accentBorder, backgroundColor: theme.accentSoft }]}>
                          <Text style={s.memberName}>Já</Text>
                        </View>
                        {sharedRoom.friends.map((f) => (
                          <Pressable key={f} style={s.memberPill} onPress={() => removeMember(f)}>
                            <Text style={s.memberName}>{f}</Text>
                            <AppIcon name="close" size={12} color={theme.textMuted} />
                          </Pressable>
                        ))}
                      </View>
                    </View>
                  )}

                  <View style={s.inviteCard}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={s.inviteKicker}>MOJI PŘÁTELÉ</Text>
                      {isCloudConfigured() && cloudSession && (
                        <Pressable onPress={() => void refreshFriendsAndLive()} hitSlop={6}>
                          <AppIcon name="refresh" size={15} color={theme.accent} />
                        </Pressable>
                      )}
                    </View>
                    {!isCloudConfigured() || !cloudSession ? (
                      <Text style={s.inviteSub}>
                        Pro seznam online přátel se přihlas v Nastavení → Účet. Lokálního parťáka můžeš přidat níže.
                      </Text>
                    ) : friendsLoading ? (
                      <Text style={s.inviteSub}>Načítám přátele…</Text>
                    ) : cloudFriends.length === 0 ? (
                      <Text style={s.inviteSub}>Zatím žádní přijatí přátelé. Přidej je v sekci Trénink → Přátelé.</Text>
                    ) : (
                      cloudFriends.map((fr) => {
                        const lbl = fr.display_name || `@${fr.handle}`;
                        const invited = sharedRoom.friends.some((x) => x.toLowerCase() === lbl.toLowerCase());
                        return (
                          <View key={fr.id} style={s.friendRow}>
                            <View style={s.friendAvatar}>
                              <Text style={s.friendAvatarTxt}>{initialsOf(lbl)}</Text>
                            </View>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={s.friendName} numberOfLines={1}>{fr.display_name}</Text>
                              <Text style={s.friendHandle} numberOfLines={1}>@{fr.handle}</Text>
                            </View>
                            <Pressable
                              onPress={() => (invited ? removeMember(lbl) : inviteMember(lbl))}
                              style={[s.inviteBtn, invited && s.inviteBtnOn]}
                            >
                              <Text style={[s.inviteBtnTxt, invited && { color: theme.accent }]}>
                                {invited ? 'Pozváno' : 'Pozvat'}
                              </Text>
                            </Pressable>
                          </View>
                        );
                      })
                    )}
                  </View>

                  <View style={s.inviteCard}>
                    <Text style={s.inviteKicker}>PŘIDAT PARŤÁKA RUČNĚ</Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <TextInput
                        value={partnerDraft}
                        onChangeText={setPartnerDraft}
                        placeholder="Jméno parťáka…"
                        placeholderTextColor={theme.textDim}
                        style={s.partnerInput}
                        onSubmitEditing={() => {
                          inviteMember(partnerDraft);
                          setPartnerDraft('');
                        }}
                      />
                      <Pressable
                        style={s.inviteBtn}
                        onPress={() => {
                          inviteMember(partnerDraft);
                          setPartnerDraft('');
                        }}
                      >
                        <Text style={s.inviteBtnTxt}>Přidat</Text>
                      </Pressable>
                    </View>
                  </View>

                  {liveFriendWorkouts.length > 0 && (
                    <View style={s.inviteCard}>
                      <Text style={s.inviteKicker}>PRÁVĚ CVIČÍ ({liveFriendWorkouts.length})</Text>
                      {liveFriendWorkouts.map((lw) => {
                        const pr = liveFriendProfiles[lw.author_id];
                        const owner = pr?.display_name ?? 'Přítel';
                        const movesArr = Array.isArray(lw.moves_json) ? lw.moves_json : [];
                        return (
                          <View key={lw.id} style={{ gap: 5, paddingTop: 4 }}>
                            <Text style={s.friendName} numberOfLines={1}>
                              {owner} · {lw.title}
                            </Text>
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                              {movesArr.slice(0, 6).map((rawMove, idx) => {
                                const moveName = String(rawMove).split(' · ')[0].trim();
                                if (!moveName) return null;
                                return (
                                  <Pressable
                                    key={`${lw.id}-${idx}`}
                                    style={s.liveMoveChip}
                                    onPress={() => {
                                      void addMoveWithOwner(moveName, owner).then(() => {
                                        appAlert('Cvik přidán', `Přidal jsi „${moveName}“ (od ${owner}).`);
                                      });
                                    }}
                                  >
                                    <Text style={s.liveMoveTxt} numberOfLines={1}>+ {moveName}</Text>
                                  </Pressable>
                                );
                              })}
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  )}

                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Pressable
                      style={[s.secondaryBtn, { flex: 1, flexDirection: 'row', gap: 6, minHeight: 44 }]}
                      onPress={() => {
                        void Share.share({
                          title: workout.name,
                          message: `Přidej se ke mně ve Formě na trénink: ${workout.name}`,
                        }).catch(() => {});
                      }}
                    >
                      <AppIcon name="share" size={15} color={theme.accent} />
                      <Text style={[s.secondaryBtnTxt, { fontSize: 13 }]}>Sdílet pozvánku</Text>
                    </Pressable>
                    <Pressable
                      style={[s.secondaryBtn, { flex: 1, flexDirection: 'row', gap: 6, minHeight: 44 }]}
                      onPress={() => {
                        setInviteOpen(false);
                        setPartyOpen(true);
                      }}
                    >
                      <AppIcon name="users" size={15} color={theme.text} />
                      <Text style={[s.secondaryBtnTxt, { fontSize: 13 }]}>Série parťáka</Text>
                    </Pressable>
                  </View>
                </ScrollView>
              </Pressable>
            </Pressable>
          </Modal>
        )}

        {partyOpen && (
          <Party
            workout={workout}
            sets={activeSets}
            onClose={() => setPartyOpen(false)}
            onAdopt={async (name) => {
              await save(toWorkoutDraft(workout, { moves: uniq([...activeMoves, name]) }));
            }}
          />
        )}

        {finishOpen && (
          <Finish
            workout={workout}
            sets={activeSets}
            all={all}
            onCancel={() => setFinishOpen(false)}
            onDiscard={async () => {
              setFinishOpen(false);
              if (liveCloudIdRef.current) {
                void deleteCloudWorkout(liveCloudIdRef.current).catch(() => {});
                liveCloudIdRef.current = null;
              }
              await onDiscard();
            }}
            onFinish={async (name, settings) => {
              setFinishOpen(false);
              if (liveCloudIdRef.current) {
                void deleteCloudWorkout(liveCloudIdRef.current).catch(() => {});
                liveCloudIdRef.current = null;
              }
              await onFinish(name, settings);
            }}
          />
        )}
      </SafeAreaView>
    </Modal>
  );
}

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.bg },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      backgroundColor: theme.navBg,
      gap: 8,
    },
    iconBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    backBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      paddingRight: 10,
      paddingLeft: 4,
      height: 38,
      borderRadius: 19,
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
    },
    backTxt: { color: theme.text, fontSize: 13, fontWeight: '700' },
    topTitle: { color: theme.text, fontSize: 16, fontWeight: '800' },
    topSub: { color: theme.textMuted, fontSize: 11, fontWeight: '600' },
    finishPill: {
      backgroundColor: theme.accent,
      paddingHorizontal: 14,
      height: 38,
      borderRadius: 19,
      alignItems: 'center',
      justifyContent: 'center',
    },
    finishTxt: { color: theme.onAccent, fontSize: 13.5, fontWeight: '800' },
    overviewContent: { padding: 14, gap: 10, paddingBottom: 34 },
    partyBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: theme.accentSoft,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: theme.accentBorder,
      paddingHorizontal: 13,
      paddingVertical: 10,
    },
    partyTitle: { color: theme.text, fontSize: 13.5, fontWeight: '800' },
    partySub: { color: theme.textMuted, fontSize: 11.5 },
    detailContent: { padding: 14, gap: 14, paddingBottom: 38 },
    emptyCard: {
      backgroundColor: theme.card,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 28,
      alignItems: 'center',
      gap: 10,
      marginTop: 20,
    },
    emptyTitle: { color: theme.text, fontSize: 17, fontWeight: '800', textAlign: 'center' },
    emptySub: { color: theme.textMuted, fontSize: 13, lineHeight: 19, textAlign: 'center', marginBottom: 6 },
    moveCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: theme.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 12,
    },
    moveThumb: {
      width: 62,
      height: 62,
      borderRadius: 14,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
    moveTitle: { color: theme.text, fontSize: 15, fontWeight: '800' },
    moveSub: { color: theme.textMuted, fontSize: 12 },
    countChip: {
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    countTxt: { color: theme.textMuted, fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
    trashCircle: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: theme.dangerBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    editCircle: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    memberPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 9,
      paddingVertical: 5,
      borderRadius: 99,
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
    },
    memberAvatar: {
      width: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: theme.surfaceSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    memberAvatarTxt: { color: theme.text, fontSize: 9.5, fontWeight: '900' },
    memberName: { color: theme.text, fontSize: 12, fontWeight: '700', maxWidth: 100 },
    memberAddBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 99,
      borderWidth: 1,
      borderColor: theme.accentBorder,
      backgroundColor: theme.accentSoft,
    },
    memberAddTxt: { color: theme.accent, fontSize: 11.5, fontWeight: '800' },
    inviteBackdrop: { flex: 1, backgroundColor: 'rgba(2, 6, 12, 0.78)', justifyContent: 'flex-end' },
    inviteSheet: {
      backgroundColor: hexToRgba(theme.modalSurface, 0.94),
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      padding: 18,
      gap: 12,
      maxHeight: '86%',
      borderTopWidth: 1.2,
      borderTopColor: theme.glassRimTop,
      overflow: 'hidden',
    },
    sheetHandle: {
      width: 38,
      height: 4,
      borderRadius: 2,
      backgroundColor: 'rgba(255,255,255,0.28)',
      alignSelf: 'center',
    },
    inviteTitle: { color: theme.text, fontSize: 18, fontWeight: '900' },
    inviteSub: { color: theme.textMuted, fontSize: 12, lineHeight: 17 },
    inviteCard: {
      backgroundColor: theme.modalCardBg,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 12,
      gap: 9,
    },
    inviteKicker: { color: theme.textMuted, fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8 },
    friendRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    friendAvatar: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: theme.accentSoft,
      borderWidth: 1,
      borderColor: theme.accentBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    friendAvatarTxt: { color: theme.accent, fontSize: 12.5, fontWeight: '900' },
    friendName: { color: theme.text, fontSize: 14, fontWeight: '800' },
    friendHandle: { color: theme.textMuted, fontSize: 11.5 },
    inviteBtn: {
      backgroundColor: theme.accent,
      paddingHorizontal: 14,
      minHeight: 36,
      borderRadius: 99,
      alignItems: 'center',
      justifyContent: 'center',
    },
    inviteBtnOn: { backgroundColor: theme.accentSoft, borderWidth: 1, borderColor: theme.accentBorder },
    inviteBtnTxt: { color: theme.onAccent, fontSize: 12.5, fontWeight: '800' },
    partnerInput: {
      flex: 1,
      minHeight: 40,
      borderRadius: 12,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 12,
      color: theme.text,
      fontSize: 13.5,
    },
    liveMoveChip: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 99,
      backgroundColor: theme.accentSoft,
      borderWidth: 1,
      borderColor: theme.accentBorder,
    },
    liveMoveTxt: { color: theme.accent, fontSize: 12, fontWeight: '700', maxWidth: 160 },
    exHero: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: theme.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 12,
    },
    exHeroThumb: {
      width: 72,
      height: 76,
      borderRadius: 14,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
    exHeroTitle: { color: theme.text, fontSize: 18, fontWeight: '900', letterSpacing: -0.3 },
    exHeroMeta: { color: theme.textMuted, fontSize: 12.5 },
    prevMeta: { color: theme.accent, fontSize: 11.5, fontWeight: '700' },
    infoCircle: {
      width: 38,
      height: 38,
      borderRadius: 19,
      backgroundColor: theme.accentSoft,
      borderWidth: 1,
      borderColor: theme.accentBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    detailActions: { flexDirection: 'row', gap: 10 },
    primaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      minHeight: 50,
      paddingHorizontal: 20,
      borderRadius: 16,
      backgroundColor: theme.accent,
    },
    primaryBtnTxt: { color: theme.onAccent, fontSize: 15, fontWeight: '800' },
    secondaryBtn: {
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 50,
      paddingHorizontal: 16,
      borderRadius: 16,
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
    },
    secondaryBtnTxt: { color: theme.text, fontSize: 14.5, fontWeight: '700' },
    removeMoveBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 10,
    },
    removeMoveTxt: { color: theme.danger, fontSize: 13, fontWeight: '700' },
    discardBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      marginTop: 8,
      paddingVertical: 12,
      borderRadius: 14,
      backgroundColor: theme.dangerBg,
      borderWidth: 1,
      borderColor: theme.dangerBorder,
    },
    discardTxt: { color: theme.danger, fontSize: 13.5, fontWeight: '800' },
    doneHeroBadge: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: 99,
      backgroundColor: theme.recoveryFresh,
    },
    doneHeroBadgeTxt: { color: '#07130C', fontSize: 10, fontWeight: '900' },
    nextMoveBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      minHeight: 48,
      paddingHorizontal: 16,
      borderRadius: 15,
      backgroundColor: theme.recoveryFresh,
    },
    nextMoveTxt: { flex: 1, textAlign: 'center', color: '#07130C', fontSize: 14, fontWeight: '900' },
    moveDoneDot: {
      position: 'absolute',
      top: 4,
      right: 4,
      width: 18,
      height: 18,
      borderRadius: 9,
      backgroundColor: theme.recoveryFresh,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
