import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import Svg, { Circle, Path } from 'react-native-svg';
import type { Entry } from '@forma/domain';
import { useApp } from './AppContext';
import {
  fetchLiveFriendWorkouts,
  getProfilesByIds,
  isCloudConfigured,
  listFriendships,
  type CloudWorkoutRecord,
  type PublicProfile,
} from './cloud';
import { AppIcon } from './icons';
import { exerciseName, exercises, muscles, type Exercise } from './exercises';
import type { AppTheme } from './theme';

type AddedMove = { name: string; owner: string };
type LocalSet = { id: string; kg?: number; reps?: number; seconds?: number; km?: number };
type RoomState = {
  friends: string[];
  addedMoves: AddedMove[];
  hidden: Record<string, string[]>;
  adopted: Record<string, string[]>;
  friendSets: Record<string, Record<string, LocalSet[]>>;
};
type SetInput = { a: string; b: string };
type Props = { workout: Entry; sets: Entry[]; onAdopt: (name: string) => Promise<void>; onClose: () => void };

const ME = 'Já';
const CHUNK = 1800;
const emptyState = (): RoomState => ({ friends: [], addedMoves: [], hidden: {}, adopted: {}, friendSets: {} });
const roomKey = (id: string): string => `forma_party_${id.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
const num = (v: string): number | undefined => {
  const n = Number(v.trim().replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : undefined;
};
const modeText = (m: Exercise['mode']): string => (m === 'cardio' ? 'Kardio' : m === 'timed' ? 'Čas' : 'Síla');
const fmtSet = (s: { kg?: number; reps?: number; seconds?: number; km?: number }, m: Exercise['mode']): string => {
  if (m === 'timed') return `${s.seconds ?? 0} s`;
  if (m === 'cardio') {
    const d = s.km != null ? `${s.km} km` : '';
    const t = s.seconds != null ? `${Math.max(1, Math.round(s.seconds / 60))} min` : '';
    return d && t ? `${d} · ${t}` : d || t || '0 km';
  }
  return `${s.kg ?? 0} kg × ${s.reps ?? 0}`;
};

async function loadRoom(key: string): Promise<RoomState> {
  try {
    const metaRaw = await SecureStore.getItemAsync(`${key}.meta`);
    let raw: string | null = null;
    if (metaRaw) {
      const count = (JSON.parse(metaRaw) as { chunks?: number }).chunks ?? 0;
      const parts: string[] = [];
      for (let i = 0; i < count; i += 1) {
        const part = await SecureStore.getItemAsync(`${key}.c${i}`);
        if (part == null) return emptyState();
        parts.push(part);
      }
      raw = parts.join('');
    } else {
      raw = await SecureStore.getItemAsync(key);
    }
    if (!raw) return emptyState();
    const p = JSON.parse(raw) as Partial<RoomState>;
    return {
      friends: Array.isArray(p.friends) ? p.friends : [],
      addedMoves: Array.isArray(p.addedMoves) ? p.addedMoves : [],
      hidden: p.hidden && typeof p.hidden === 'object' ? p.hidden : {},
      adopted: p.adopted && typeof p.adopted === 'object' ? p.adopted : {},
      friendSets: p.friendSets && typeof p.friendSets === 'object' ? p.friendSets : {},
    };
  } catch {
    return emptyState();
  }
}

async function saveRoom(key: string, data: RoomState): Promise<void> {
  try {
    const raw = JSON.stringify(data);
    let prev = 0;
    try {
      const m = await SecureStore.getItemAsync(`${key}.meta`);
      if (m) prev = (JSON.parse(m) as { chunks?: number }).chunks ?? 0;
    } catch { prev = 0; }
    const chunks = Math.max(1, Math.ceil(raw.length / CHUNK));
    for (let i = 0; i < chunks; i += 1) {
      await SecureStore.setItemAsync(`${key}.c${i}`, raw.slice(i * CHUNK, (i + 1) * CHUNK));
    }
    await SecureStore.setItemAsync(`${key}.meta`, JSON.stringify({ chunks }));
    for (let i = chunks; i < prev; i += 1) await SecureStore.deleteItemAsync(`${key}.c${i}`);
  } catch {
    // Ignore secure store errors in restricted environments
  }
}

export default function Party({ workout, sets, onAdopt, onClose }: Props) {
  const { theme, cloudSession } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const key = useMemo(() => roomKey(workout.id), [workout.id]);
  const [room, setRoom] = useState<RoomState>(emptyState);
  const [loadedKey, setLoadedKey] = useState<string>('');
  const [active, setActive] = useState<string>(ME);
  const [friendName, setFriendName] = useState<string>('');
  const [addingFriend, setAddingFriend] = useState<boolean>(false);
  const [cloudFriends, setCloudFriends] = useState<PublicProfile[]>([]);
  const [liveWorkouts, setLiveWorkouts] = useState<CloudWorkoutRecord[]>([]);
  const [liveProfiles, setLiveProfiles] = useState<Record<string, PublicProfile>>({});
  const [query, setQuery] = useState<string>('');
  const [pickerOpen, setPickerOpen] = useState<boolean>(false);
  const [adopting, setAdopting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ profile: string; move: string } | null>(null);
  const [showHidden, setShowHidden] = useState<boolean>(false);
  const [inputs, setInputs] = useState<Record<string, SetInput>>({});

  useEffect(() => {
    let cancelled = false;
    loadRoom(key).then((data) => {
      if (cancelled) return;
      setRoom(data);
      setLoadedKey(key);
      setActive((cur) => (cur === ME || data.friends.includes(cur) ? cur : ME));
    });
    return () => { cancelled = true; };
  }, [key]);

  useEffect(() => {
    if (loadedKey === key) void saveRoom(key, room);
  }, [key, loadedKey, room]);

  useEffect(() => {
    if (!isCloudConfigured() || !cloudSession) return;
    let alive = true;
    void listFriendships()
      .then(async (rows) => {
        const ids = rows
          .filter((r) => r.status === 'accepted')
          .map((r) => (r.requester_id === cloudSession.user_id ? r.addressee_id : r.requester_id));
        if (ids.length === 0) return;
        const profs = await getProfilesByIds(ids);
        if (alive) setCloudFriends(profs);
      })
      .catch(() => {
        // offline fallback keeps local party working
      });
    return () => { alive = false; };
  }, [cloudSession?.user_id]);

  // Real-time polling of friends' LIVE workouts every 5s when signed in
  useEffect(() => {
    if (!isCloudConfigured() || !cloudSession) return;
    let alive = true;
    const loadLive = async () => {
      try {
        const list = await fetchLiveFriendWorkouts();
        if (!alive) return;
        setLiveWorkouts(list);
        const ids = Array.from(new Set(list.map((w) => w.author_id)));
        if (ids.length > 0) {
          const profs = await getProfilesByIds(ids);
          const map: Record<string, PublicProfile> = {};
          for (const p of profs) map[p.id] = p;
          if (alive) setLiveProfiles(map);
        }
      } catch {
        // offline safe
      }
    };
    void loadLive();
    const id = setInterval(() => void loadLive(), 5000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [cloudSession?.user_id]);

  const exMap = useMemo(() => new Map(exercises.map((e) => [e.name, e])), []);
  const participants = useMemo(() => [ME, ...room.friends], [room.friends]);

  const workoutMoveSet = useMemo(
    () => new Set((workout.moves ?? []).map((m) => exerciseName(m))),
    [workout.moves],
  );

  const sharedMoves = useMemo(() => {
    const seen = new Set<string>();
    const list: AddedMove[] = [];
    for (const raw of workout.moves ?? []) {
      const name = exerciseName(raw);
      if (!seen.has(name)) { seen.add(name); list.push({ name, owner: room.addedMoves.find(x=>x.name===name)?.owner ?? ME }); }
    }
    for (const item of room.addedMoves) {
      const name = exerciseName(item.name);
      if (!seen.has(name)) { seen.add(name); list.push({ name, owner: item.owner }); }
    }
    return list;
  }, [workout.moves, room.addedMoves]);

  const hiddenForActive = room.hidden[active] ?? [];
  const visibleMoves = useMemo(
    () => sharedMoves.filter((m) => !hiddenForActive.includes(m.name)),
    [sharedMoves, hiddenForActive],
  );

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return exercises.slice(0, 6);
    return exercises.filter((e) =>
      e.name.toLowerCase().includes(q) ||
      e.legacy.toLowerCase().includes(q) ||
      e.equipment.toLowerCase().includes(q) ||
      e.primary.some((m) => (muscles[m] ?? '').toLowerCase().includes(q)),
    ).slice(0, 8);
  }, [query]);

  const addFriendByName = (raw: string) => {
    const name = raw.trim();
    if (!name || Object.prototype.hasOwnProperty.call(Object.prototype, name) || participants.some((p) => p.toLowerCase() === name.toLowerCase())) {
      setFriendName('');
      setAddingFriend(false);
      return;
    }
    setRoom((prev) => ({ ...prev, friends: [...prev.friends, name] }));
    setActive(name);
    setFriendName('');
    setAddingFriend(false);
  };

  const addFriend = () => addFriendByName(friendName);

  const addMove = (rawName: string) => {
    const name = exerciseName(rawName.trim());
    if (!name) return;
    if (active === ME && !workoutMoveSet.has(name)) void adoptMove(name);
    setRoom((prev) => {
      const exists = sharedMoves.some((m) => m.name === name);
      const hidden = (prev.hidden[active] ?? []).filter((h) => h !== name);
      return {
        ...prev,
        addedMoves: exists ? prev.addedMoves : [...prev.addedMoves, { name, owner: active }],
        hidden: { ...prev.hidden, [active]: hidden },
      };
    });
    setQuery('');
    setPickerOpen(false);
  };

  const hideMove = (move: string) => {
    setRoom((prev) => {
      const cur = prev.hidden[active] ?? [];
      if (cur.includes(move)) return prev;
      return { ...prev, hidden: { ...prev.hidden, [active]: [...cur, move] } };
    });
    setUndo({ profile: active, move });
  };

  const unhideMove = (profile: string, move: string) => {
    setRoom((prev) => ({
      ...prev,
      hidden: { ...prev.hidden, [profile]: (prev.hidden[profile] ?? []).filter((h) => h !== move) },
    }));
    if (undo?.profile === profile && undo.move === move) setUndo(null);
  };

  const adoptMove = async (name: string) => {
    setError(null);
    if (active === ME) {
      setAdopting(name);
      try {
        await onAdopt(name);
        setRoom((prev) => ({
          ...prev,
          adopted: { ...prev.adopted, [ME]: Array.from(new Set([...(prev.adopted[ME] ?? []), name])) },
        }));
      } catch {
        setError('Nepodařilo se přidat cvik do tréninku.');
      } finally {
        setAdopting(null);
      }
      return;
    }
    setRoom((prev) => ({
      ...prev,
      adopted: { ...prev.adopted, [active]: Array.from(new Set([...(prev.adopted[active] ?? []), name])) },
    }));
  };

  const setInput = (move: string, patch: Partial<SetInput>) =>
    setInputs((prev) => ({ ...prev, [move]: { ...(prev[move] ?? { a: '', b: '' }), ...patch } }));

  const logFriendSet = (move: string, mode: Exercise['mode']) => {
    if (active === ME) return;
    const cur = inputs[move] ?? { a: '', b: '' };
    let entry: LocalSet | null = null;
    if (mode === 'timed') {
      const seconds = num(cur.a);
      if (seconds != null) entry = { id: `${Date.now()}_${Math.random()}`, seconds };
    } else if (mode === 'cardio') {
      const km = num(cur.a);
      const mins = num(cur.b);
      if (km != null || mins != null) {
        entry = { id: `${Date.now()}_${Math.random()}`, km, seconds: mins != null ? Math.round(mins * 60) : undefined };
      }
    } else {
      const reps = num(cur.b);
      const kg = cur.a.trim() ? num(cur.a) : 0;
      if (reps != null && kg != null) entry = { id: `${Date.now()}_${Math.random()}`, kg, reps };
    }
    if (!entry) return;
    const saved = entry;
    setRoom((prev) => {
      const byProfile = prev.friendSets[active] ?? {};
      const list = byProfile[move] ?? [];
      return { ...prev, friendSets: { ...prev.friendSets, [active]: { ...byProfile, [move]: [...list, saved] } } };
    });
    setInput(move, { a: '', b: '' });
  };

  const removeFriendSet = (move: string, id: string) => {
    if (active === ME) return;
    setRoom((prev) => {
      const byProfile = prev.friendSets[active] ?? {};
      return {
        ...prev,
        friendSets: { ...prev.friendSets, [active]: { ...byProfile, [move]: (byProfile[move] ?? []).filter((s) => s.id !== id) } },
      };
    });
  };

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaView style={s.root}>
        <View style={s.header}>
          <View style={s.flex1}>
            <Text style={s.title}>Společný trénink</Text>
            <Text style={s.sub} numberOfLines={1}>{workout.name || 'Trénink'} · Lokální místnost</Text>
          </View>
          <Pressable onPress={onClose} style={s.iconBtn} accessibilityLabel="Zavřít">
            <AppIcon name="close" size={18} color={theme.text} strokeWidth={2.2} />
          </Pressable>
        </View>

        <View style={s.bar}>
          {liveWorkouts.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
              {liveWorkouts.map((lw) => {
                const pr = liveProfiles[lw.author_id];
                return (
                  <View key={lw.id} style={[s.card, { width: 220, padding: 10, gap: 4 }]}>
                    <Text style={{ color: theme.recoveryFresh, fontSize: 10.5, fontWeight: '900' }}>
                      ŽIVĚ · {pr ? pr.display_name : 'Přítel'}
                    </Text>
                    <Text style={{ color: theme.text, fontSize: 13.5, fontWeight: '800' }} numberOfLines={1}>
                      {lw.title}
                    </Text>
                    <Text style={{ color: theme.textMuted, fontSize: 11.5 }} numberOfLines={2}>
                      {Array.isArray(lw.moves_json) ? lw.moves_json.slice(0, 3).join(' · ') : `${lw.sets_count} sérií`}
                    </Text>
                  </View>
                );
              })}
            </ScrollView>
          )}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
            {participants.map((p) => {
              const on = p === active;
              return (
                <Pressable key={p} onPress={() => setActive(p)} style={[s.chip, on && s.chipOn]}>
                  <Text style={[s.chipTxt, on && s.chipTxtOn]}>{p}</Text>
                </Pressable>
              );
            })}
            <Pressable onPress={() => setAddingFriend((v) => !v)} style={s.chipAdd}>
              <Text style={s.chipAddTxt}>+ Parťák</Text>
            </Pressable>
          </ScrollView>
          {addingFriend && (
            <View style={{ gap: 8 }}>
              <View style={s.rowGap}>
                <TextInput
                  value={friendName}
                  onChangeText={setFriendName}
                  placeholder="Jméno parťáka..."
                  placeholderTextColor="#A0ABB5"
                  style={[s.input, s.flex1]}
                  onSubmitEditing={addFriend}
                />
                <Pressable onPress={addFriend} style={s.limeBtn}><Text style={s.limeBtnTxt}>Přidat</Text></Pressable>
              </View>
              {cloudFriends.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
                  {cloudFriends
                    .filter((cf) => !participants.some((p) => p.toLowerCase() === (cf.display_name || cf.handle).toLowerCase()))
                    .map((cf) => {
                      const lbl = cf.display_name || `@${cf.handle}`;
                      return (
                        <Pressable key={cf.id} style={s.chipAdd} onPress={() => addFriendByName(lbl)}>
                          <Text style={s.chipAddTxt}>+ {lbl}</Text>
                        </Pressable>
                      );
                    })}
                </ScrollView>
              )}
            </View>
          )}
          <Text style={s.hint}>
            {active === ME
              ? 'Profil Já · vlastní série zapisuješ v Posilovně, cizí cviky lze převzít'
              : `Profil ${active} · lokální zápis sérií bez míchání s ostatními`}
          </Text>
        </View>

        <View style={s.searchBox}>
          <View style={s.searchRow}>
            <Svg width={16} height={16} viewBox="0 0 24 24">
              <Circle cx={11} cy={11} r={7} stroke="#A0ABB5" strokeWidth={2} fill="none" />
              <Path d="M20 20l-3.5-3.5" stroke="#A0ABB5" strokeWidth={2} strokeLinecap="round" />
            </Svg>
            <TextInput
              value={query}
              onChangeText={(t) => { setQuery(t); setPickerOpen(true); }}
              onFocus={() => setPickerOpen(true)}
              placeholder="Přidat cvik do společného seznamu..."
              placeholderTextColor="#A0ABB5"
              style={s.searchInput}
            />
            {pickerOpen && (
              <Pressable onPress={() => { setPickerOpen(false); setQuery(''); }}>
                <Text style={s.mutedLink}>Zavřít</Text>
              </Pressable>
            )}
          </View>
          {pickerOpen && (
            <View style={s.picker}>
              {searchResults.map((ex) => (
                <Pressable key={ex.name} onPress={() => addMove(ex.name)} style={s.pickRow}>
                  <View style={s.flex1}>
                    <Text style={s.pickName}>{ex.name}</Text>
                    <Text style={s.pickMeta}>{ex.equipment} · {modeText(ex.mode)}</Text>
                  </View>
                  <Text style={s.limeLink}>+ Přidat</Text>
                </Pressable>
              ))}
              {query.trim().length > 1 && !searchResults.some((e) => e.name.toLowerCase() === query.trim().toLowerCase()) && (
                <Pressable onPress={() => addMove(query)} style={s.pickRow}>
                  <Text style={s.pickName}>Přidat vlastní „{query.trim()}“</Text>
                  <Text style={s.limeLink}>+ Vlastní</Text>
                </Pressable>
              )}
            </View>
          )}
        </View>

        {error && <Text style={s.errTxt}>{error}</Text>}
        {undo && undo.profile === active && (
          <View style={s.undoBar}>
            <Text style={s.undoTxt}>Skryto pro {active}: {undo.move}</Text>
            <Pressable onPress={() => unhideMove(undo.profile, undo.move)} style={s.undoBtn}>
              <Text style={s.undoBtnTxt}>Vrátit</Text>
            </Pressable>
          </View>
        )}

        <ScrollView contentContainerStyle={s.list} keyboardShouldPersistTaps="handled">
          {visibleMoves.length === 0 && (
            <View style={s.card}>
              <Text style={s.muted}>Žádné viditelné cviky. Přidej cvik vyhledáním nebo obnov skryté.</Text>
            </View>
          )}
          {visibleMoves.map((move) => {
            const meta = exMap.get(move.name);
            const mode: Exercise['mode'] = meta?.mode ?? 'strength';
            const isOwner = move.owner === active;
            const isAdopted = active === ME
              ? workoutMoveSet.has(move.name) || (room.adopted[ME] ?? []).includes(move.name)
              : (room.adopted[active] ?? []).includes(move.name);
            const mySets = sets.filter((item) => item.kind === 'set' && exerciseName(item.name) === move.name && (!item.session || item.session === workout.id));
            const friendList = room.friendSets[active]?.[move.name] ?? [];
            const cur = inputs[move.name] ?? { a: '', b: '' };
            return (
              <View key={move.name} style={s.card}>
                <View style={s.cardTop}>
                  <View style={s.flex1}>
                    <Text style={s.moveName}>{move.name}</Text>
                    <Text style={s.moveMeta}>{meta ? `${meta.equipment} · ${modeText(mode)}` : modeText(mode)}</Text>
                  </View>
                  <View style={s.ownerPill}><Text style={s.ownerTxt}>Autor: {move.owner}</Text></View>
                </View>

                <View style={s.actions}>
                  {!isOwner && (
                    isAdopted ? (
                      <View style={s.donePill}><Text style={s.doneTxt}>{active === ME ? 'V tréninku' : 'Převzato'}</Text></View>
                    ) : (
                      <Pressable onPress={() => void adoptMove(move.name)} disabled={adopting === move.name} style={s.adoptBtn}>
                        {adopting === move.name ? <ActivityIndicator size="small" color="#B6F361" /> : <Text style={s.adoptTxt}>Převzít cvik</Text>}
                      </Pressable>
                    )
                  )}
                  <Pressable onPress={() => hideMove(move.name)} style={s.hideBtn}>
                    <Text style={s.hideTxt}>Skrýt</Text>
                  </Pressable>
                </View>

                {active === ME ? (
                  <View style={s.setsBox}>
                    {mySets.length === 0 ? (
                      <Text style={s.muted}>Zatím žádné série v Posilovně</Text>
                    ) : (
                      <View style={s.setChips}>
                        {mySets.map((item, idx) => (
                          <View key={item.id} style={s.setChip}>
                            <Text style={s.setChipTxt}>{idx + 1}. {fmtSet(item, mode)}</Text>
                          </View>
                        ))}
                      </View>
                    )}
                  </View>
                ) : (
                  <View style={s.setsBox}>
                    {mySets.length > 0 && (
                      <Text style={s.muted} numberOfLines={2}>
                        Já: {mySets.map((item, idx) => `${idx + 1}. ${fmtSet(item, mode)}`).join(' · ')}
                      </Text>
                    )}
                    {friendList.length > 0 && (
                      <View style={s.setChips}>
                        {friendList.map((item, idx) => (
                          <Pressable key={item.id} onPress={() => removeFriendSet(move.name, item.id)} style={s.setChip}>
                            <Text style={s.setChipTxt}>{idx + 1}. {fmtSet(item, mode)}  ×</Text>
                          </Pressable>
                        ))}
                      </View>
                    )}
                    <View style={s.rowGap}>
                      <TextInput
                        value={cur.a}
                        onChangeText={(t) => setInput(move.name, { a: t })}
                        placeholder={mode === 'timed' ? 'Čas (s)' : mode === 'cardio' ? 'km' : 'kg'}
                        placeholderTextColor="#A0ABB5"
                        keyboardType="decimal-pad"
                        style={[s.input, s.flex1]}
                      />
                      {mode !== 'timed' && (
                        <TextInput
                          value={cur.b}
                          onChangeText={(t) => setInput(move.name, { b: t })}
                          placeholder={mode === 'cardio' ? 'Čas (min)' : 'Opak.'}
                          placeholderTextColor="#A0ABB5"
                          keyboardType="decimal-pad"
                          style={[s.input, s.flex1]}
                        />
                      )}
                      <Pressable onPress={() => logFriendSet(move.name, mode)} style={s.plusBtn}>
                        <Svg width={16} height={16} viewBox="0 0 24 24">
                          <Path d="M12 5v14M5 12h14" stroke="#080A0C" strokeWidth={2.5} strokeLinecap="round" />
                        </Svg>
                      </Pressable>
                    </View>
                  </View>
                )}
              </View>
            );
          })}

          {hiddenForActive.length > 0 && (
            <View style={s.hiddenWrap}>
              <Pressable onPress={() => setShowHidden((v) => !v)} style={s.hiddenToggle}>
                <Text style={s.muted}>Skryté pro {active} ({hiddenForActive.length}) · {showHidden ? 'Skrýt seznam' : 'Zobrazit'}</Text>
              </Pressable>
              {showHidden && hiddenForActive.map((m) => (
                <View key={m} style={s.hiddenRow}>
                  <Text style={s.pickName}>{m}</Text>
                  <Pressable onPress={() => unhideMove(active, m)}><Text style={s.limeLink}>Vrátit</Text></Pressable>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const makeStyles = (theme: AppTheme) => StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.bg },
  flex1: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 10, paddingBottom: 8, gap: 12 },
  title: { color: theme.text, fontSize: 22, fontWeight: '700' },
  sub: { color: theme.textMuted, fontSize: 13, marginTop: 2 },
  iconBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border, alignItems: 'center', justifyContent: 'center' },
  bar: { paddingHorizontal: 18, gap: 8, paddingBottom: 8 },
  chips: { gap: 8, paddingVertical: 2 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border },
  chipOn: { backgroundColor: theme.accent, borderColor: theme.accent },
  chipTxt: { color: theme.text, fontSize: 13, fontWeight: '600' },
  chipTxtOn: { color: theme.onAccent },
  chipAdd: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18, borderWidth: 1, borderColor: theme.accent, borderStyle: 'dashed' },
  chipAddTxt: { color: theme.accent, fontSize: 13, fontWeight: '600' },
  hint: { color: theme.textMuted, fontSize: 12 },
  searchBox: { marginHorizontal: 18, marginBottom: 8, backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchInput: { flex: 1, color: theme.text, fontSize: 14, paddingVertical: 2 },
  picker: { marginTop: 8, borderTopWidth: 1, borderTopColor: theme.borderSubtle, paddingTop: 6, gap: 4 },
  pickRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 7, gap: 8 },
  pickName: { color: theme.text, fontSize: 14, fontWeight: '600' },
  pickMeta: { color: theme.textMuted, fontSize: 12 },
  limeLink: { color: theme.accent, fontSize: 13, fontWeight: '700' },
  mutedLink: { color: theme.textMuted, fontSize: 12, fontWeight: '600' },
  errTxt: { color: theme.danger, fontSize: 12, marginHorizontal: 18, marginBottom: 6 },
  undoBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: 18, marginBottom: 8, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: theme.card, borderRadius: 18, borderWidth: 1, borderColor: theme.accent },
  undoTxt: { color: theme.text, fontSize: 13, flex: 1, marginRight: 8 },
  undoBtn: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 12, backgroundColor: theme.accent },
  undoBtnTxt: { color: theme.onAccent, fontSize: 12, fontWeight: '700' },
  list: { paddingHorizontal: 18, paddingBottom: 28, gap: 12 },
  card: { backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border, borderRadius: 18, padding: 14, gap: 10 },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  moveName: { color: theme.text, fontSize: 16, fontWeight: '700' },
  moveMeta: { color: theme.textMuted, fontSize: 12, marginTop: 2 },
  ownerPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: theme.surfaceSubtle },
  ownerTxt: { color: theme.textMuted, fontSize: 11, fontWeight: '600' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  adoptBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: theme.accent },
  adoptTxt: { color: theme.accent, fontSize: 12, fontWeight: '700' },
  donePill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14, backgroundColor: theme.accentSoft },
  doneTxt: { color: theme.accent, fontSize: 12, fontWeight: '600' },
  hideBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: theme.surfaceSubtle },
  hideTxt: { color: theme.textMuted, fontSize: 12, fontWeight: '600' },
  setsBox: { borderTopWidth: 1, borderTopColor: theme.borderSubtle, paddingTop: 10, gap: 8 },
  setChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  setChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, backgroundColor: theme.surfaceSubtle },
  setChipTxt: { color: theme.text, fontSize: 12, fontWeight: '600' },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { backgroundColor: theme.surfaceSubtle, color: theme.text, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, fontSize: 13 },
  limeBtn: { backgroundColor: theme.accent, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 9 },
  limeBtnTxt: { color: theme.onAccent, fontSize: 13, fontWeight: '700' },
  plusBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: theme.accent, alignItems: 'center', justifyContent: 'center' },
  muted: { color: theme.textMuted, fontSize: 12 },
  hiddenWrap: { backgroundColor: theme.card, borderRadius: 18, padding: 12, gap: 8 },
  hiddenToggle: { paddingVertical: 2 },
  hiddenRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4 },
});
