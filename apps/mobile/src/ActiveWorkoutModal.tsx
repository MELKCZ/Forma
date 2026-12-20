import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Draft, Entry, ScreenProps } from '@forma/domain';
import {
  computeLiveRoomParticipants,
  encodeLiveSessionMeta,
  mergeAutoSyncedPartnerMoves,
  type LiveParticipantView,
} from '@forma/domain/liveSession';
import { weightMultiplier } from '@forma/domain/prediction';
import { useApp } from './AppContext';
import {
  deleteCloudWorkout,
  fetchLiveRoomState,
  getProfilesByIds,
  isCloudConfigured,
  listFriendships,
  sendLiveSessionSignal,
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

type WorkoutLiveCfg = {
  liveRoomId?: string;
  liveHostWorkoutId?: string;
  liveHostId?: string;
  liveHostName?: string;
  liveRole?: 'host' | 'guest';
  liveCloudId?: string;
  liveInvitedIds?: string[];
  liveDismissedMoves?: string[];
};

const parseWorkoutSettings = (raw?: string): Record<string, unknown> => {
  if (!raw) return {};
  try {
    const p = JSON.parse(raw);
    return p && typeof p === 'object' ? (p as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

const readLiveCfg = (raw?: string): WorkoutLiveCfg => {
  const o = parseWorkoutSettings(raw);
  return {
    liveRoomId: typeof o.liveRoomId === 'string' ? o.liveRoomId : undefined,
    liveHostWorkoutId: typeof o.liveHostWorkoutId === 'string' ? o.liveHostWorkoutId : undefined,
    liveHostId: typeof o.liveHostId === 'string' ? o.liveHostId : undefined,
    liveHostName: typeof o.liveHostName === 'string' ? o.liveHostName : undefined,
    liveRole: o.liveRole === 'host' || o.liveRole === 'guest' ? o.liveRole : undefined,
    liveCloudId: typeof o.liveCloudId === 'string' ? o.liveCloudId : undefined,
    liveInvitedIds: Array.isArray(o.liveInvitedIds)
      ? o.liveInvitedIds.filter((x): x is string => typeof x === 'string')
      : [],
    liveDismissedMoves: Array.isArray(o.liveDismissedMoves)
      ? o.liveDismissedMoves.filter((x): x is string => typeof x === 'string')
      : [],
  };
};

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

const toWorkoutDraft = (
  w: Entry,
  patch: Partial<Pick<Draft, 'name' | 'moves' | 'ended' | 'settings'>>,
): Draft => {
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
  const { theme, cloudSession, profile, cloudProfileHandle } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);

  const liveCfg = useMemo(() => readLiveCfg(workout.settings), [workout.settings]);
  const [focusedMove, setFocusedMove] = useState<string | null>(initialMove ?? null);
  const [focusedDraftCount, setFocusedDraftCount] = useState(0);
  const donePulse = useRef(new Animated.Value(0)).current;
  const [libraryMode, setLibraryMode] = useState<'pick' | 'detail' | null>(null);
  const [detailTarget, setDetailTarget] = useState<string | undefined>(undefined);
  const [finishOpen, setFinishOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [cloudFriends, setCloudFriends] = useState<PublicProfile[]>([]);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [inviteBusyId, setInviteBusyId] = useState<string | null>(null);
  const [roomParticipants, setRoomParticipants] = useState<LiveParticipantView[]>([]);
  const [inviteFeedback, setInviteFeedback] = useState<string>('');
  const [syncToast, setSyncToast] = useState<string | null>(null);
  const [syncedByMap, setSyncedByMap] = useState<Record<string, string>>({});
  const liveCloudIdRef = useRef<string | null>(liveCfg.liveCloudId ?? null);
  const [busy, setBusy] = useState(false);
  const workoutRef = useRef(workout);
  const busyRef = useRef(busy);
  const autoSyncSavingRef = useRef(false);
  const dismissedRef = useRef<string[]>(liveCfg.liveDismissedMoves ?? []);
  const syncToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  workoutRef.current = workout;
  busyRef.current = busy;
  dismissedRef.current = liveCfg.liveDismissedMoves ?? [];

  useEffect(() => {
    return () => {
      if (syncToastTimerRef.current) clearTimeout(syncToastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (liveCfg.liveCloudId) liveCloudIdRef.current = liveCfg.liveCloudId;
  }, [liveCfg.liveCloudId]);

  const myDisplayName = useMemo(
    () => profile.displayName || cloudSession?.email?.split('@')[0] || 'Já',
    [profile.displayName, cloudSession?.email],
  );
  const activeInvitedIds = liveCfg.liveInvitedIds ?? [];
  const isHostSharing = liveCfg.liveRole === 'host' && activeInvitedIds.length > 0;
  const isGuestSession = liveCfg.liveRole === 'guest' && Boolean(liveCfg.liveHostWorkoutId);
  const isSharedActive = isHostSharing || isGuestSession;

  const refreshFriends = async () => {
    if (!isCloudConfigured() || !cloudSession) return;
    setFriendsLoading(true);
    try {
      const rows = await listFriendships();
      const friendIds = rows
        .filter((r) => r.status === 'accepted')
        .map((r) => (r.requester_id === cloudSession.user_id ? r.addressee_id : r.requester_id));
      const profs = friendIds.length > 0 ? await getProfilesByIds(friendIds) : [];
      setCloudFriends(profs);
    } catch {
      // offline-first safe
    } finally {
      setFriendsLoading(false);
    }
  };

  useEffect(() => {
    if (!inviteOpen) return;
    setInviteFeedback('');
    void refreshFriends();
  }, [inviteOpen, cloudSession?.user_id]);

  const persistLiveSettings = async (patch: Partial<WorkoutLiveCfg>) => {
    const prev = parseWorkoutSettings(workout.settings);
    const next = { ...prev, ...patch };
    await save(toWorkoutDraft(workout, { settings: JSON.stringify(next) }));
  };

  const addMoveFromPartner = async (name: string, ownerName: string) => {
    const clean = name.trim();
    if (!clean || clean.length > 96) {
      appAlert('Neplatný název', 'Použij název cviku do 96 znaků.');
      return;
    }
    const low = clean.toLowerCase();
    const nextMoves = uniq([...activeMoves, clean]);
    const prevSettings = parseWorkoutSettings(workout.settings);
    const nextDismissed = (liveCfg.liveDismissedMoves ?? []).filter((d) => d.toLowerCase() !== low);
    await save(
      toWorkoutDraft(workout, {
        moves: nextMoves,
        settings: JSON.stringify({ ...prevSettings, liveDismissedMoves: nextDismissed }),
      }),
    );
    setSyncedByMap((prev) => ({ ...prev, [low]: ownerName }));
    appAlert('Cvik přidán', `Přidal jsi „${clean}“ ze společného tréninku (${ownerName}).`);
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
  const activeMovesRef = useRef<string[]>(activeMoves);
  activeMovesRef.current = activeMoves;

  const buildMovesFormatted = () =>
    activeMoves.map((mv) => {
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

  const currentVolumeKg = useMemo(
    () =>
      Math.round(
        activeSets.reduce(
          (acc, st) =>
            st.setType !== 'warmup' && st.kg && st.reps
              ? acc + st.kg * weightMultiplier(st.name) * st.reps
              : acc,
          0,
        ),
      ),
    [activeSets],
  );

  const publishLiveSnapshot = async (overrideInvitedIds?: string[], overrideRole?: 'host' | 'guest') => {
    if (!isCloudConfigured() || !cloudSession) return '';
    const role = overrideRole ?? liveCfg.liveRole ?? 'host';
    const invitedIds = overrideInvitedIds ?? activeInvitedIds;
    const roomId =
      role === 'guest'
        ? (liveCfg.liveRoomId ?? liveCfg.liveHostWorkoutId ?? 'self')
        : (liveCfg.liveRoomId ?? liveCloudIdRef.current ?? 'self');

    const metaText = encodeLiveSessionMeta({
      v: 1,
      roomId,
      role,
      hostName: role === 'host' ? myDisplayName : (liveCfg.liveHostName ?? 'Hostitel'),
      invitedIds: role === 'host' ? invitedIds : [],
    });

    const id = await upsertLiveCloudWorkout(liveCloudIdRef.current, {
      title: workout.name,
      day: workout.day,
      volume_kg: currentVolumeKg,
      sets_count: activeSets.length,
      public_text: metaText,
      moves_json: buildMovesFormatted(),
      visibility: 'friends',
    });
    if (id) liveCloudIdRef.current = id;
    return id;
  };

  // Auto-sync own LIVE row whenever exercises or sets change during an active shared workout
  useEffect(() => {
    if (!isSharedActive || !isCloudConfigured() || !cloudSession) return;
    void publishLiveSnapshot().catch(() => {
      // Offline-first: never block active workout
    });
  }, [isSharedActive, activeMoves, activeSets, workout.name, workout.day, cloudSession?.user_id]);

  // Real-time 3.5s polling of participants inside THIS shared room + auto-sync new partner moves
  useEffect(() => {
    if (!isSharedActive || !isCloudConfigured() || !cloudSession) {
      setRoomParticipants([]);
      return;
    }
    const hostWorkoutId = isGuestSession
      ? (liveCfg.liveHostWorkoutId ?? '')
      : (liveCloudIdRef.current ?? liveCfg.liveCloudId ?? '');
    const roomId = isGuestSession
      ? (liveCfg.liveRoomId ?? hostWorkoutId)
      : (liveCfg.liveRoomId ?? hostWorkoutId);
    if (!hostWorkoutId) return;

    let alive = true;
    const poll = async () => {
      try {
        const res = await fetchLiveRoomState(roomId, hostWorkoutId);
        if (!alive) return;
        const computed = computeLiveRoomParticipants({
          hostWorkout: res.hostWorkout,
          roomRows: res.roomRows,
          signals: res.signals,
          profilesById: res.profilesById,
        });
        setRoomParticipants(computed);

        if (!busyRef.current && !autoSyncSavingRef.current && cloudSession?.user_id) {
          const { mergedMoves, addedMoves } = mergeAutoSyncedPartnerMoves({
            myUserId: cloudSession.user_id,
            currentMoves: activeMovesRef.current,
            participants: computed,
            dismissedMoves: dismissedRef.current,
          });
          if (addedMoves.length > 0) {
            autoSyncSavingRef.current = true;
            try {
              await save(toWorkoutDraft(workoutRef.current, { moves: mergedMoves }));
              if (!alive) return;
              setSyncedByMap((prev) => {
                const next = { ...prev };
                for (const item of addedMoves) {
                  next[item.name.toLowerCase()] = item.byName;
                }
                return next;
              });
              const preview = addedMoves.map((m) => m.name).slice(0, 2).join(', ');
              const extra = addedMoves.length > 2 ? ` +${addedMoves.length - 2}` : '';
              setSyncToast(`Automaticky přidáno (${addedMoves[0].byName}): ${preview}${extra}`);
              if (syncToastTimerRef.current) clearTimeout(syncToastTimerRef.current);
              syncToastTimerRef.current = setTimeout(() => setSyncToast(null), 4000);
            } finally {
              autoSyncSavingRef.current = false;
            }
          }
        }
      } catch {
        // Offline safe
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 3500);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [isSharedActive, isGuestSession, liveCfg.liveHostWorkoutId, liveCfg.liveRoomId, liveCfg.liveCloudId, cloudSession?.user_id, activeInvitedIds.length]);

  const handleToggleInviteFriend = async (friend: PublicProfile) => {
    if (!isCloudConfigured() || !cloudSession) {
      appAlert('Přihlášení', 'Pro pozvání přítele se přihlas v Nastavení → Účet.');
      return;
    }
    if (inviteBusyId) return;
    setInviteBusyId(friend.id);
    setInviteFeedback('');
    try {
      const alreadyInvited = activeInvitedIds.includes(friend.id);
      const nextInvited = alreadyInvited
        ? activeInvitedIds.filter((id) => id !== friend.id)
        : [...activeInvitedIds, friend.id];

      if (nextInvited.length === 0) {
        if (liveCloudIdRef.current) {
          await deleteCloudWorkout(liveCloudIdRef.current).catch(() => {});
          liveCloudIdRef.current = null;
        }
        await persistLiveSettings({
          liveRole: undefined,
          liveCloudId: undefined,
          liveRoomId: undefined,
          liveHostWorkoutId: undefined,
          liveInvitedIds: [],
        });
        setRoomParticipants([]);
        setInviteFeedback(`Pozvánka pro @${friend.handle} zrušena.`);
      } else {
        const cid = await publishLiveSnapshot(nextInvited, 'host');
        const resolvedRoom = liveCfg.liveRoomId ?? cid;
        await persistLiveSettings({
          liveRole: 'host',
          liveCloudId: cid || liveCloudIdRef.current || undefined,
          liveRoomId: resolvedRoom || undefined,
          liveHostWorkoutId: cid || liveCloudIdRef.current || undefined,
          liveHostName: myDisplayName,
          liveInvitedIds: nextInvited,
        });
        setInviteFeedback(
          alreadyInvited
            ? `Pozvánka pro @${friend.handle} zrušena.`
            : `Pozvánka odeslána uživateli @${friend.handle} — uvidí ji ve svém zvonku Oznámení.`,
        );
      }
    } catch {
      appAlert('Chyba', 'Pozvánku se nepodařilo odeslat. Zkontroluj připojení k internetu.');
    } finally {
      setInviteBusyId(null);
    }
  };

  const handleLeaveOrEndShared = async () => {
    try {
      if (isGuestSession && liveCfg.liveHostWorkoutId) {
        await sendLiveSessionSignal(liveCfg.liveHostWorkoutId, {
          t: 'leave',
          name: myDisplayName,
          handle: cloudProfileHandle || profile.handle || undefined,
        }).catch(() => {});
      }
      if (liveCloudIdRef.current) {
        await deleteCloudWorkout(liveCloudIdRef.current).catch(() => {});
        liveCloudIdRef.current = null;
      }
      await persistLiveSettings({
        liveRole: undefined,
        liveCloudId: undefined,
        liveRoomId: undefined,
        liveHostWorkoutId: undefined,
        liveHostId: undefined,
        liveHostName: undefined,
        liveInvitedIds: [],
      });
      setRoomParticipants([]);
      setInviteOpen(false);
    } catch {
      appAlert('Chyba', 'Nepodařilo se ukončit sdílení.');
    }
  };

  const joinedPartners = useMemo(
    () => roomParticipants.filter((p) => p.status === 'joined' && p.userId !== cloudSession?.user_id),
    [roomParticipants, cloudSession?.user_id],
  );
  const pendingPartners = useMemo(
    () => roomParticipants.filter((p) => p.status === 'invited'),
    [roomParticipants],
  );
  const partnerCountLabel = joinedPartners.length > 0 ? `Parťáci (${joinedPartners.length + 1})` : isSharedActive ? 'Parťáci · Čeká' : 'Parťáci';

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
      const low = clean.toLowerCase();
      const nextMoves = uniq([...activeMoves, clean]);
      const prevSettings = parseWorkoutSettings(workout.settings);
      const prevDismissed = liveCfg.liveDismissedMoves ?? [];
      const nextDismissed = prevDismissed.filter((d) => d.toLowerCase() !== low);
      await save(
        toWorkoutDraft(workout, {
          moves: nextMoves,
          ...(nextDismissed.length !== prevDismissed.length
            ? { settings: JSON.stringify({ ...prevSettings, liveDismissedMoves: nextDismissed }) }
            : {}),
        }),
      );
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
          const low = name.toLowerCase();
          const toDelete = activeSets.filter((st) => st.name.toLowerCase() === low);
          const next = activeMoves.filter((m) => m.toLowerCase() !== low);
          void (async () => {
            for (const st of toDelete) await remove(st.id);
            if (isSharedActive) {
              const prevSettings = parseWorkoutSettings(workout.settings);
              const nextDismissed = uniq([...(liveCfg.liveDismissedMoves ?? []), low]);
              await save(
                toWorkoutDraft(workout, {
                  moves: next,
                  settings: JSON.stringify({ ...prevSettings, liveDismissedMoves: nextDismissed }),
                }),
              );
            } else {
              await save(toWorkoutDraft(workout, { moves: next }));
            }
            if (focusedMove?.toLowerCase() === low) setFocusedMove(null);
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
              style={[
                s.partnersPill,
                joinedPartners.length > 0 && {
                  borderColor: theme.recoveryFresh,
                  backgroundColor: hexToRgba(theme.recoveryFresh, 0.16),
                },
                joinedPartners.length === 0 && isSharedActive && {
                  borderColor: theme.warn,
                  backgroundColor: hexToRgba(theme.warn, 0.14),
                },
              ]}
              hitSlop={6}
              accessibilityLabel="Parťáci a společný trénink"
            >
              <View
                style={[
                  s.partnerDot,
                  {
                    backgroundColor:
                      joinedPartners.length > 0
                        ? theme.recoveryFresh
                        : isSharedActive
                          ? theme.warn
                          : theme.accent,
                  },
                ]}
              />
              <Text
                style={[
                  s.partnersPillTxt,
                  joinedPartners.length > 0 && { color: theme.recoveryFresh },
                  joinedPartners.length === 0 && isSharedActive && { color: theme.warn },
                ]}
                numberOfLines={1}
              >
                {partnerCountLabel}
              </Text>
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
            {Boolean(syncToast) && (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderRadius: 12,
                  backgroundColor: hexToRgba(theme.recoveryFresh, 0.16),
                  borderWidth: 1,
                  borderColor: hexToRgba(theme.recoveryFresh, 0.55),
                }}
              >
                <AppIcon name="check" size={14} color={theme.recoveryFresh} strokeWidth={2.8} />
                <Text style={{ color: theme.recoveryFresh, fontSize: 12.5, fontWeight: '800', flex: 1 }} numberOfLines={2}>
                  {syncToast}
                </Text>
              </View>
            )}
            <LiveStats
              workout={workout}
              sets={activeSets}
              doneMoves={doneMovesCount}
              totalMoves={activeMoves.length}
            />
            {isSharedActive && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 6, alignItems: 'center' }}
              >
                <Pressable
                  onPress={() => setInviteOpen(true)}
                  style={[s.memberPill, { borderColor: theme.accentBorder, backgroundColor: theme.accentSoft }]}
                >
                  <View style={[s.memberAvatar, { backgroundColor: theme.accent }]}>
                    <Text style={[s.memberAvatarTxt, { color: theme.onAccent }]}>
                      {initialsOf(myDisplayName)}
                    </Text>
                  </View>
                  <Text style={s.memberName} numberOfLines={1}>
                    Já{isHostSharing ? ' (Hostitel)' : ''}
                  </Text>
                </Pressable>
                {roomParticipants
                  .filter((p) => p.userId !== cloudSession?.user_id && p.status !== 'declined' && p.status !== 'left')
                  .map((p) => {
                    const isLive = p.status === 'joined' || p.status === 'host';
                    const col = isLive ? theme.recoveryFresh : theme.warn;
                    return (
                      <Pressable
                        key={p.userId}
                        onPress={() => setInviteOpen(true)}
                        style={[
                          s.memberPill,
                          {
                            borderColor: hexToRgba(col, 0.6),
                            backgroundColor: hexToRgba(col, 0.12),
                          },
                        ]}
                      >
                        <View style={[s.memberAvatar, { backgroundColor: col }]}>
                          <Text style={[s.memberAvatarTxt, { color: '#07130C' }]}>
                            {initialsOf(p.displayName)}
                          </Text>
                        </View>
                        <Text style={[s.memberName, { color: col }]} numberOfLines={1}>
                          {p.displayName} · {isLive ? 'Připojen' : 'Čeká…'}
                        </Text>
                      </Pressable>
                    );
                  })}
                {isHostSharing && (
                  <Pressable onPress={() => setInviteOpen(true)} style={s.memberAddBtn}>
                    <AppIcon name="userPlus" size={13} color={theme.accent} />
                    <Text style={s.memberAddTxt}>Pozvat</Text>
                  </Pressable>
                )}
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
              <Pressable
                style={({ pressed }) => [
                  s.partyBanner,
                  joinedPartners.length > 0 && {
                    borderColor: theme.recoveryFresh,
                    backgroundColor: hexToRgba(theme.recoveryFresh, 0.14),
                  },
                  joinedPartners.length === 0 && isSharedActive && {
                    borderColor: theme.warn,
                    backgroundColor: hexToRgba(theme.warn, 0.12),
                  },
                  pressed && { opacity: 0.85 },
                ]}
                onPress={() => setInviteOpen(true)}
              >
                <AppIcon
                  name={isSharedActive ? 'users' : 'userPlus'}
                  size={17}
                  color={
                    joinedPartners.length > 0
                      ? theme.recoveryFresh
                      : isSharedActive
                        ? theme.warn
                        : theme.accent
                  }
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.partyTitle} numberOfLines={1}>
                    {joinedPartners.length > 0
                      ? `Společný trénink · ${joinedPartners.length + 1} živě`
                      : isSharedActive
                        ? isGuestSession
                          ? `Připojen u: ${liveCfg.liveHostName ?? 'Přítel'}`
                          : `Pozvánka odeslána (${pendingPartners.length || activeInvitedIds.length} čeká)`
                        : 'Pozvat parťáka do tréninku'}
                  </Text>
                  <Text style={s.partySub} numberOfLines={1}>
                    {isSharedActive
                      ? 'Zobrazit účastníky, živé série a správu'
                      : 'Přítel dostane pozvánku do svého zvonku Oznámení'}
                  </Text>
                </View>
                <AppIcon name="chevronRight" size={16} color={theme.textMuted} />
              </Pressable>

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
                            {Boolean(syncedByMap[moveName.toLowerCase()]) && (
                              <View
                                style={[
                                  s.countChip,
                                  {
                                    backgroundColor: hexToRgba(theme.recoveryFresh, 0.14),
                                    borderColor: hexToRgba(theme.recoveryFresh, 0.45),
                                  },
                                ]}
                              >
                                <Text style={[s.countTxt, { color: theme.recoveryFresh }]}>
                                  Přidal {syncedByMap[moveName.toLowerCase()]}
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
                    <Text style={s.inviteSub}>
                      {isGuestSession
                        ? `Jsi připojený u: ${liveCfg.liveHostName ?? 'Přítel'} · cviky parťáků se přidávají automaticky`
                        : isHostSharing
                          ? 'Cviky parťáků se přidávají automaticky každé 3 s'
                          : 'Pošli pozvánku příteli — přijde mu do zvonku Oznámení'}
                    </Text>
                  </View>
                  <Pressable onPress={() => setInviteOpen(false)} hitSlop={8}>
                    <AppIcon name="close" size={20} color={theme.textMuted} />
                  </Pressable>
                </View>

                <ScrollView style={{ maxHeight: 480 }} contentContainerStyle={{ gap: 12, paddingBottom: 14 }}>
                  {Boolean(inviteFeedback) && (
                    <View
                      style={{
                        backgroundColor: theme.accentSoft,
                        borderWidth: 1,
                        borderColor: theme.accentBorder,
                        borderRadius: 12,
                        padding: 10,
                      }}
                    >
                      <Text style={{ color: theme.accent, fontSize: 12.5, fontWeight: '700' }}>
                        {inviteFeedback}
                      </Text>
                    </View>
                  )}

                  {/* Section 1: Real participants and live status */}
                  {isSharedActive && (
                    <View style={s.inviteCard}>
                      <Text style={s.inviteKicker}>ÚČASTNÍCI TOHOTO TRÉNINKU</Text>
                      {roomParticipants.length === 0 ? (
                        <Text style={s.inviteSub}>Načítám aktuální stav místnosti…</Text>
                      ) : (
                        roomParticipants.map((p) => {
                          const isMe = p.userId === cloudSession?.user_id;
                          const statusMeta =
                            p.status === 'host'
                              ? { label: 'Hostitel', color: theme.accent }
                              : p.status === 'joined'
                                ? { label: 'Připojen · živě', color: theme.recoveryFresh }
                                : p.status === 'invited'
                                  ? { label: 'Čeká na přijetí', color: theme.warn }
                                  : p.status === 'declined'
                                    ? { label: 'Odmítl', color: theme.danger }
                                    : { label: 'Odpojil se', color: theme.textMuted };
                          const canShowMoves = !isMe && (p.status === 'joined' || p.status === 'host') && p.moves.length > 0;
                          return (
                            <View
                              key={p.userId}
                              style={{
                                backgroundColor: theme.surfaceSubtle,
                                borderWidth: 1,
                                borderColor: hexToRgba(statusMeta.color, 0.35),
                                borderRadius: 13,
                                padding: 10,
                                gap: 7,
                              }}
                            >
                              <View style={s.friendRow}>
                                <View
                                  style={[
                                    s.friendAvatar,
                                    { backgroundColor: hexToRgba(statusMeta.color, 0.2), borderColor: statusMeta.color, borderWidth: 1 },
                                  ]}
                                >
                                  <Text style={[s.friendAvatarTxt, { color: statusMeta.color }]}>
                                    {initialsOf(p.displayName)}
                                  </Text>
                                </View>
                                <View style={{ flex: 1, minWidth: 0 }}>
                                  <Text style={s.friendName} numberOfLines={1}>
                                    {p.displayName}{isMe ? ' (Ty)' : ''}
                                  </Text>
                                  <Text style={[s.friendHandle, { color: statusMeta.color, fontWeight: '700' }]} numberOfLines={1}>
                                    {statusMeta.label}
                                    {(p.status === 'joined' || p.status === 'host')
                                      ? ` · ${p.setsCount} sérií · ${fmtInt(p.volumeKg)} kg`
                                      : ''}
                                  </Text>
                                </View>
                              </View>

                              {canShowMoves && (
                                <View style={{ gap: 5 }}>
                                  {p.moves.map((mv, idx) => {
                                    const mvLow = mv.name.toLowerCase();
                                    const alreadyHave = activeMoves.some((m) => m.toLowerCase() === mvLow);
                                    const wasDismissed = (liveCfg.liveDismissedMoves ?? []).some((d) => d.toLowerCase() === mvLow);
                                    return (
                                      <View
                                        key={`${p.userId}-${idx}`}
                                        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
                                      >
                                        <View style={{ flex: 1, minWidth: 0 }}>
                                          <Text style={{ color: theme.text, fontSize: 12.5, fontWeight: '700' }} numberOfLines={1}>
                                            {mv.name}
                                          </Text>
                                          {Boolean(mv.summary) && (
                                            <Text style={{ color: theme.textMuted, fontSize: 11 }} numberOfLines={1}>
                                              {mv.summary}
                                            </Text>
                                          )}
                                        </View>
                                        {alreadyHave ? (
                                          <View
                                            style={{
                                              flexDirection: 'row',
                                              alignItems: 'center',
                                              gap: 4,
                                              paddingHorizontal: 8,
                                              paddingVertical: 4,
                                              borderRadius: 99,
                                              backgroundColor: hexToRgba(theme.recoveryFresh, 0.14),
                                              borderWidth: 1,
                                              borderColor: hexToRgba(theme.recoveryFresh, 0.45),
                                            }}
                                          >
                                            <AppIcon name="check" size={11} color={theme.recoveryFresh} strokeWidth={2.8} />
                                            <Text style={{ color: theme.recoveryFresh, fontSize: 10.5, fontWeight: '800' }}>
                                              V tréninku
                                            </Text>
                                          </View>
                                        ) : wasDismissed ? (
                                          <Pressable
                                            style={s.liveMoveChip}
                                            onPress={() => void addMoveFromPartner(mv.name, p.displayName)}
                                          >
                                            <Text style={s.liveMoveTxt}>+ Znovu přidat</Text>
                                          </Pressable>
                                        ) : (
                                          <Text style={{ color: theme.textMuted, fontSize: 10.5, fontWeight: '700' }}>
                                            Synchronizuji…
                                          </Text>
                                        )}
                                      </View>
                                    );
                                  })}
                                </View>
                              )}
                            </View>
                          );
                        })
                      )}
                    </View>
                  )}

                  {/* Section 2: Host invites real accepted friends */}
                  {!isGuestSession && (
                    <View style={s.inviteCard}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={s.inviteKicker}>POZVAT PŘÍTELE</Text>
                        {isCloudConfigured() && cloudSession && (
                          <Pressable onPress={() => void refreshFriends()} hitSlop={6}>
                            <AppIcon name="refresh" size={15} color={theme.accent} />
                          </Pressable>
                        )}
                      </View>
                      {!isCloudConfigured() || !cloudSession ? (
                        <Text style={s.inviteSub}>
                          Pro společný trénink s přáteli se nejprve přihlas v Nastavení → Účet.
                        </Text>
                      ) : friendsLoading ? (
                        <Text style={s.inviteSub}>Načítám přátele…</Text>
                      ) : cloudFriends.length === 0 ? (
                        <Text style={s.inviteSub}>
                          Zatím nemáš žádné přijaté přátele. Přidej si je v sekci Trénink → Přátelé.
                        </Text>
                      ) : (
                        cloudFriends.map((fr) => {
                          const pInfo = roomParticipants.find((x) => x.userId === fr.id);
                          const isJoined = pInfo?.status === 'joined';
                          const isInvited = activeInvitedIds.includes(fr.id);
                          const isRowBusy = inviteBusyId === fr.id;
                          return (
                            <View key={fr.id} style={s.friendRow}>
                              <View style={s.friendAvatar}>
                                <Text style={s.friendAvatarTxt}>{initialsOf(fr.display_name)}</Text>
                              </View>
                              <View style={{ flex: 1, minWidth: 0 }}>
                                <Text style={s.friendName} numberOfLines={1}>{fr.display_name}</Text>
                                <Text style={s.friendHandle} numberOfLines={1}>@{fr.handle}</Text>
                              </View>
                              {isJoined ? (
                                <View
                                  style={[
                                    s.inviteBtn,
                                    {
                                      backgroundColor: hexToRgba(theme.recoveryFresh, 0.16),
                                      borderColor: theme.recoveryFresh,
                                      borderWidth: 1,
                                    },
                                  ]}
                                >
                                  <Text style={[s.inviteBtnTxt, { color: theme.recoveryFresh }]}>Připojen</Text>
                                </View>
                              ) : (
                                <Pressable
                                  disabled={isRowBusy}
                                  onPress={() => void handleToggleInviteFriend(fr)}
                                  style={[
                                    s.inviteBtn,
                                    isInvited && s.inviteBtnOn,
                                    isRowBusy && { opacity: 0.5 },
                                  ]}
                                >
                                  <Text style={[s.inviteBtnTxt, isInvited && { color: theme.warn }]}>
                                    {isRowBusy ? '…' : isInvited ? 'Čeká · Zrušit' : 'Poslat pozvánku'}
                                  </Text>
                                </Pressable>
                              )}
                            </View>
                          );
                        })
                      )}
                    </View>
                  )}

                  {/* Section 3: Clear exit/stop sharing action */}
                  {isSharedActive && (
                    <Pressable
                      onPress={() => void handleLeaveOrEndShared()}
                      style={[
                        s.secondaryBtn,
                        {
                          borderColor: theme.dangerBorder,
                          backgroundColor: theme.dangerBg,
                          minHeight: 44,
                        },
                      ]}
                    >
                      <Text style={{ color: theme.danger, fontSize: 13.5, fontWeight: '800' }}>
                        {isGuestSession ? 'Opustit společný trénink' : 'Ukončit sdílení'}
                      </Text>
                    </Pressable>
                  )}
                </ScrollView>
              </Pressable>
            </Pressable>
          </Modal>
        )}

        {finishOpen && (
          <Finish
            workout={workout}
            sets={activeSets}
            all={all}
            onCancel={() => setFinishOpen(false)}
            onDiscard={async () => {
              setFinishOpen(false);
              if (isGuestSession && liveCfg.liveHostWorkoutId) {
                void sendLiveSessionSignal(liveCfg.liveHostWorkoutId, {
                  t: 'leave',
                  name: myDisplayName,
                }).catch(() => {});
              }
              if (liveCloudIdRef.current) {
                void deleteCloudWorkout(liveCloudIdRef.current).catch(() => {});
                liveCloudIdRef.current = null;
              }
              await onDiscard();
            }}
            onFinish={async (name, settings) => {
              setFinishOpen(false);
              if (isGuestSession && liveCfg.liveHostWorkoutId) {
                void sendLiveSessionSignal(liveCfg.liveHostWorkoutId, {
                  t: 'leave',
                  name: myDisplayName,
                }).catch(() => {});
              }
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
    partnersPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 10,
      height: 36,
      borderRadius: 18,
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
    },
    partnerDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
    },
    partnersPillTxt: {
      color: theme.text,
      fontSize: 12,
      fontWeight: '800',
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
