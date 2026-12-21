import { appAlert } from './DialogContext';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  Image,
  Modal,
  PanResponder,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { BlurTargetView } from 'expo-blur';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import type { Draft, Entry } from '@forma/domain';
import { decodeCloudMoves, encodeMovesWithPhoto, extractAvatarFromRarity } from '@forma/domain/cloudMedia';
import { countWorkoutRecords } from '@forma/domain/records';
import { weightMultiplier } from '@forma/domain/prediction';
import { useApp } from './AppContext';
import {
  addCloudComment,
  deleteCloudWorkout,
  fetchCloudComments,
  fetchCloudFeed,
  fetchCloudReactions,
  flushPendingCloudDeletes,
  getProfilesByIds,
  isCloudConfigured,
  isCloudMediaUri,
  listOwnCloudWorkouts,
  pruneOwnCloudPhotos,
  publishWorkoutToCloud,
  sendFriendRequestByHandle,
  toggleCloudReaction,
  uploadPhotoToCloud,
  type CloudCommentRecord,
  type CloudWorkoutRecord,
  type PublicProfile,
} from './cloud';
import {
  compressPhotoForCloud,
  friendPhotoCacheRoot,
  materializeFriendPhoto,
  pruneFriendPhotoCache,
} from './photoCache';
import ExercisePreview from './ExercisePreview';
import { exercises, muscles, type Exercise } from './exercises';
import { AppIcon } from './icons';
import { BlurTargetProvider, hexToRgba, LiquidGlassSheen, SurfaceCard } from './Motion';
import MuscleMap from './MuscleMap';
import ThemeBackdrop from './ThemeBackdrop';
import WorkoutShareModal, { type ShareWorkoutPayload } from './WorkoutShareModal';
import type { AppTheme } from './theme';

type SetType = NonNullable<Entry['setType']>;
type CommentItem = {
  id: string;
  text: string;
  ts: number;
  authorName?: string;
  authorHandle?: string;
  liked?: boolean;
  likesCount?: number;
};
type SocialState = { liked: boolean; comments: CommentItem[] };
export type WorkoutVisibility = 'private' | 'friends' | 'public';

export type WorkoutSettings = {
  v: 1;
  text?: string;
  photo?: string;
  durationMin?: number;
  category?: string;
  difficulty?: string;
  difficultyNum?: number;
  visibility?: WorkoutVisibility;
  privateNotes?: string;
  day?: string;
  setsCount?: number;
  volumeKg?: number;
  recordsCount?: number;
  moves?: string[];
  cloudId?: string;
};

const CATEGORIES = ['Síla', 'Hypertrofie', 'Kondice', 'Kardio', 'Mobilita'] as const;
const SET_LABEL: Record<SetType, string> = {
  left: 'Levá',
  right: 'Pravá',
  negative: 'Negativní',
  normal: 'Série',
  warmup: 'Rozcvička',
  failure: 'Selhání',
  drop: 'Drop',
  cardio: 'Kardio',
  timed: 'Čas',
};
const STORE_PREFIX = 'forma_social_v1_';
const LAST_VIS_KEY = 'forma_last_workout_vis_v1';

const difficultyLabel = (n: number): string => {
  if (n <= 2) return 'Velmi lehký';
  if (n <= 4) return 'Lehký';
  if (n <= 6) return 'Střední';
  if (n <= 8) return 'Těžký';
  return 'Maximální';
};

const difficultyColor = (n: number, theme: AppTheme): string => {
  if (n <= 3) return theme.recoveryFresh;
  if (n <= 6) return theme.info;
  if (n <= 8) return theme.recoveryMid;
  return theme.recoveryHigh;
};

const fmtNum = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ','));
const fmtInt = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const fmtDay = (d: string): string => {
  const p = d.split('-');
  return p.length === 3 ? `${Number(p[2])}. ${Number(p[1])}. ${p[0]}` : d;
};
const fmtDur = (sec: number): string => {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const r = String(s % 60).padStart(2, '0');
  return `${m}:${r}`;
};
const fmtSet = (st: Entry): string => {
  const p: string[] = [];
  const mult = weightMultiplier(st.name);
  if (typeof st.kg === 'number' && typeof st.reps === 'number') {
    p.push(mult === 2 ? `${fmtNum(st.kg)} kg (×2) × ${st.reps}` : `${fmtNum(st.kg)} kg × ${st.reps}`);
  } else if (typeof st.kg === 'number') {
    p.push(mult === 2 ? `${fmtNum(st.kg)} kg (×2)` : `${fmtNum(st.kg)} kg`);
  } else if (typeof st.reps === 'number') p.push(`${st.reps} opak.`);
  if (typeof st.km === 'number') p.push(`${fmtNum(st.km)} km`);
  if (typeof st.seconds === 'number') p.push(fmtDur(st.seconds));
  if (typeof st.rpe === 'number') p.push(`RPE ${fmtNum(st.rpe)}`);
  return p.length ? p.join(' · ') : 'Zaznamenáno';
};
const calcVolume = (sets: Entry[]): number =>
  sets.reduce(
    (acc, st) =>
      st.setType !== 'warmup' && typeof st.kg === 'number' && typeof st.reps === 'number'
        ? acc + st.kg * weightMultiplier(st.name) * st.reps
        : acc,
    0,
  );
const uniqMoves = (moves: string[]): string[] => {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of moves) {
    const v = m.trim();
    const k = v.toLowerCase();
    if (v && !seen.has(k)) {
      seen.add(k);
      out.push(v);
    }
  }
  return out;
};
const docRoot = (): string => {
  const u = Paths.document.uri;
  return u.endsWith('/') ? u : `${u}/`;
};
const isOwnPhoto = (uri: unknown): uri is string => {
  if (typeof uri !== 'string' || !uri.startsWith('file://')) return false;
  if (uri.includes('..') || uri.includes('?') || uri.includes('#')) return false;
  return uri.startsWith(docRoot());
};
const isRenderablePhoto = (uri: unknown): uri is string => {
  if (typeof uri !== 'string') return false;
  if (isCloudMediaUri(uri)) return true;
  if (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(uri)) return true;
  if (!uri.startsWith('file://')) return false;
  if (uri.includes('..') || uri.includes('?') || uri.includes('#')) return false;
  const cacheRoot = friendPhotoCacheRoot();
  return uri.startsWith(docRoot()) || (Boolean(cacheRoot) && uri.startsWith(cacheRoot));
};
const isAllowedWorkoutPhoto = (uri: unknown): uri is string => isCloudMediaUri(uri) || isOwnPhoto(uri);
const parseSettings = (raw?: string): WorkoutSettings | null => {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Record<string, unknown>;
    if (!d || typeof d !== 'object') return null;
    const vis = d.visibility;
    return {
      v: 1,
      text: typeof d.text === 'string' ? d.text : undefined,
      photo: isAllowedWorkoutPhoto(d.photo) ? d.photo : undefined,
      durationMin:
        typeof d.durationMin === 'number' && Number.isFinite(d.durationMin)
          ? Math.max(1, Math.round(d.durationMin))
          : undefined,
      category: typeof d.category === 'string' ? d.category : undefined,
      difficulty: typeof d.difficulty === 'string' ? d.difficulty : undefined,
      difficultyNum:
        typeof d.difficultyNum === 'number' && Number.isFinite(d.difficultyNum)
          ? Math.max(1, Math.min(10, Math.round(d.difficultyNum)))
          : undefined,
      visibility: vis === 'public' || vis === 'friends' || vis === 'private' ? vis : undefined,
      privateNotes: typeof d.privateNotes === 'string' ? d.privateNotes : undefined,
      day: typeof d.day === 'string' ? d.day : undefined,
      setsCount: typeof d.setsCount === 'number' ? d.setsCount : undefined,
      volumeKg: typeof d.volumeKg === 'number' ? d.volumeKg : undefined,
      recordsCount: typeof d.recordsCount === 'number' ? d.recordsCount : undefined,
      moves: Array.isArray(d.moves) ? d.moves.filter((x): x is string => typeof x === 'string') : undefined,
      cloudId: typeof d.cloudId === 'string' && d.cloudId.trim() ? d.cloudId.trim() : undefined,
    };
  } catch {
    return null;
  }
};
const storeKey = (id: string): string => `${STORE_PREFIX}${id.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
const CLOUD_COMMENT_LIKES_KEY = 'forma_cloud_c_likes_v1';

const fmtRelativeTs = (ts: number | string): string => {
  const ms = typeof ts === 'string' ? Date.parse(ts) : ts;
  if (!Number.isFinite(ms)) return '';
  const diffSec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'právě teď';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min} min`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs} h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days} d`;
  const d = new Date(ms);
  return `${d.getDate()}. ${d.getMonth() + 1}.`;
};

const avatarAccentForStyle = (style: string | undefined, theme: AppTheme): string => {
  if (style === 'ice') return '#4F8CFF';
  if (style === 'ember') return '#F97316';
  if (style === 'emerald') return '#10B981';
  if (style === 'violet') return '#A855F7';
  return theme.accent;
};

const initialsOf = (name?: string): string => {
  const clean = (name ?? '').trim();
  if (!clean) return 'AT';
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
};

const readSocial = async (id: string): Promise<SocialState> => {
  try {
    const raw = await SecureStore.getItemAsync(storeKey(id));
    if (!raw) return { liked: false, comments: [] };
    const p = JSON.parse(raw) as Partial<SocialState>;
    const comments = Array.isArray(p.comments)
      ? p.comments.filter((c): c is CommentItem =>
          Boolean(c && typeof c.id === 'string' && typeof c.text === 'string' && typeof c.ts === 'number'),
        )
      : [];
    return { liked: Boolean(p.liked), comments };
  } catch {
    return { liked: false, comments: [] };
  }
};
const writeSocial = async (id: string, data: SocialState): Promise<void> => {
  try {
    await SecureStore.setItemAsync(
      storeKey(id),
      JSON.stringify({ liked: data.liked, comments: data.comments.slice(-20) }),
    );
  } catch {
    appAlert('Uložení se nezdařilo', 'Místní reakce nešlo uložit do zabezpečeného úložiště.');
  }
};

const AvatarBadge = ({
  theme,
  size = 38,
  uri,
  name,
  styleKey,
}: {
  theme: AppTheme;
  size?: number;
  uri?: string;
  name?: string;
  styleKey?: string;
}) => {
  const color = avatarAccentForStyle(styleKey, theme);
  if (uri && isRenderablePhoto(uri)) {
    return (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          overflow: 'hidden',
          borderWidth: 1.4,
          borderColor: color,
        }}
      >
        <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
      </View>
    );
  }
  if (name) {
    return (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: hexToRgba(color, 0.2),
          borderWidth: 1.3,
          borderColor: hexToRgba(color, 0.7),
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ color, fontSize: Math.round(size * 0.34), fontWeight: '900' }}>
          {initialsOf(name)}
        </Text>
      </View>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 38 38">
      <Circle cx={19} cy={19} r={19} fill={theme.accentSoft} />
      <Circle cx={19} cy={19} r={18.2} stroke={theme.accent} strokeWidth={1.2} fill="none" />
      <Circle cx={19} cy={14.5} r={5.2} fill={theme.accent} />
      <Path d="M9.5 31c1.8-5.3 5.5-7.8 9.5-7.8s7.7 2.5 9.5 7.8" fill={theme.accent} />
    </Svg>
  );
};

function DifficultySlider({
  value,
  onChange,
  theme,
}: {
  value: number;
  onChange: (n: number) => void;
  theme: AppTheme;
}) {
  const [trackW, setTrackW] = useState(260);
  const trackWRef = useRef(trackW);
  trackWRef.current = trackW;
  const col = difficultyColor(value, theme);

  const pickAt = (x: number) => {
    const w = Math.max(1, trackWRef.current);
    const ratio = Math.max(0, Math.min(1, x / w));
    const next = Math.max(1, Math.min(10, Math.round(ratio * 9) + 1));
    onChange(next);
  };

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => pickAt(e.nativeEvent.locationX),
        onPanResponderMove: (e) => pickAt(e.nativeEvent.locationX),
      }),
    [],
  );

  const pct = ((value - 1) / 9) * 100;

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ color: theme.textMuted, fontSize: 12, fontWeight: '700' }}>Náročnost (1–10)</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: col + '22', borderWidth: 1, borderColor: col + '66', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99 }}>
          <Text style={{ color: col, fontSize: 14, fontWeight: '900', fontVariant: ['tabular-nums'] }}>
            {value} / 10
          </Text>
          <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>
            {difficultyLabel(value)}
          </Text>
        </View>
      </View>

      <View
        onLayout={(e) => setTrackW(e.nativeEvent.layout.width)}
        {...pan.panHandlers}
        style={{ height: 34, justifyContent: 'center' }}
      >
        <View style={{ height: 10, borderRadius: 6, backgroundColor: theme.surfaceSubtle, borderWidth: 1, borderColor: theme.border, overflow: 'hidden' }}>
          <View style={{ width: `${pct}%`, height: '100%', backgroundColor: col }} />
        </View>
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: `${pct}%`,
            marginLeft: -13,
            width: 26,
            height: 26,
            borderRadius: 13,
            backgroundColor: col,
            borderWidth: 3,
            borderColor: theme.card,
          }}
        />
      </View>

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 3 }}>
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => {
          const on = n === value;
          return (
            <Pressable
              key={n}
              onPress={() => onChange(n)}
              style={{
                flex: 1,
                height: 30,
                borderRadius: 8,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: on ? difficultyColor(n, theme) : theme.surfaceSubtle,
                borderWidth: 1,
                borderColor: on ? difficultyColor(n, theme) : theme.borderSubtle,
              }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: '800', color: on ? '#080A0C' : theme.textMuted }}>
                {n}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Finish({
  workout,
  sets,
  all,
  onCancel,
  onFinish,
  onDiscard,
}: {
  workout: Entry;
  sets: Entry[];
  all?: Entry[];
  onCancel: () => void;
  onFinish: (name: string, settings: string) => Promise<void>;
  onDiscard?: () => Promise<void>;
}) {
  const { theme, cloudSession } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const init = useMemo(() => parseSettings(workout.settings), [workout.settings]);
  const wasLiveShared = useMemo(() => {
    if (!workout.settings) return false;
    try {
      const raw = JSON.parse(workout.settings) as { liveRole?: unknown };
      return raw?.liveRole === 'host' || raw?.liveRole === 'guest';
    } catch {
      return false;
    }
  }, [workout.settings]);
  const defaultMin =
    init?.durationMin ?? Math.max(1, Math.round(((workout.ended ?? Date.now()) - workout.created) / 60000));
  const [name, setName] = useState(workout.name);
  const [publicText, setPublicText] = useState(init?.text ?? '');
  const [photo, setPhoto] = useState<string | undefined>(init?.photo);
  const [durationText, setDurationText] = useState(String(defaultMin));
  const [category, setCategory] = useState<string>(init?.category ?? CATEGORIES[0]);
  const [difficultyNum, setDifficultyNum] = useState<number>(init?.difficultyNum ?? 6);
  const [visibility, setVisibility] = useState<WorkoutVisibility>(
    init?.visibility ?? (wasLiveShared ? 'friends' : 'private'),
  );
  const visTouchedRef = useRef(false);
  const [privateNotes, setPrivateNotes] = useState(init?.privateNotes ?? '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (init?.visibility || wasLiveShared || !cloudSession) return;
    let alive = true;
    void SecureStore.getItemAsync(LAST_VIS_KEY)
      .then((saved) => {
        if (!alive || visTouchedRef.current) return;
        if (saved === 'private' || saved === 'friends' || saved === 'public') {
          setVisibility(saved);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [init?.visibility, wasLiveShared, cloudSession?.user_id]);

  const chooseVisibility = (next: WorkoutVisibility) => {
    visTouchedRef.current = true;
    setVisibility(next);
    void SecureStore.setItemAsync(LAST_VIS_KEY, next).catch(() => {});
  };

  const [camOpen, setCamOpen] = useState(false);
  const [camFacing, setCamFacing] = useState<'back' | 'front'>('back');
  const [camReady, setCamReady] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const camRef = useRef<CameraView | null>(null);
  const blurRef = useRef<View | null>(null);

  const moves = useMemo(
    () => uniqMoves([...(workout.moves ?? []), ...sets.map((st) => st.name)]),
    [workout.moves, sets],
  );
  const volumeKg = useMemo(() => calcVolume(sets), [sets]);
  const parsedDuration = Math.max(1, parseInt(durationText.replace(/[^0-9]/g, ''), 10) || defaultMin);

  const savePickedUri = (srcUri: string, rawName = 'photo.jpg') => {
    if (isCloudConfigured() && cloudSession) {
      setBusy(true);
      void uploadPhotoToCloud(srcUri, 'workout', visibility)
        .then((r2Url) => setPhoto(r2Url))
        .catch(() => {
          const rawExt = (rawName.split('.').pop() ?? 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
          const ext = ['jpg', 'jpeg', 'png', 'webp', 'heic'].includes(rawExt) ? rawExt : 'jpg';
          const fileName = `forma_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
          const dst = new File(Paths.document, fileName);
          new File(srcUri).copy(dst);
          if (isOwnPhoto(dst.uri)) setPhoto(dst.uri);
        })
        .finally(() => setBusy(false));
      return;
    }
    const rawExt = (rawName.split('.').pop() ?? 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
    const ext = ['jpg', 'jpeg', 'png', 'webp', 'heic'].includes(rawExt) ? rawExt : 'jpg';
    const fileName = `forma_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const dst = new File(Paths.document, fileName);
    new File(srcUri).copy(dst);
    if (isOwnPhoto(dst.uri)) setPhoto(dst.uri);
  };

  const pickPhoto = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.8,
      });
      if (res.canceled || !res.assets?.[0]) return;
      savePickedUri(res.assets[0].uri, res.assets[0].fileName ?? 'workout.jpg');
    } catch {
      appAlert('Fotku nešlo uložit', 'Zkus obrázek vybrat znovu z galerie.');
    }
  };

  const openCamera = async () => {
    if (!permission?.granted) {
      const next = await requestPermission();
      if (!next.granted) {
        appAlert('Kamera není povolená', 'Povol přístup ke kameře v nastavení zařízení.');
        return;
      }
    }
    setCamReady(false);
    setCamOpen(true);
  };

  const capturePhoto = async () => {
    if (!camRef.current || !camReady) return;
    try {
      const snap = await camRef.current.takePictureAsync({ quality: 0.78 });
      if (snap?.uri) {
        savePickedUri(snap.uri, 'workout.jpg');
        setCamOpen(false);
      }
    } catch {
      appAlert('Fotku nešlo pořídit', 'Zkus to prosím znovu.');
    }
  };

  const handleSave = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const cleanName = name.trim() || workout.name || 'Trénink';
      const recordsCount = all ? countWorkoutRecords(workout.id, all).totalRecords : undefined;
      const payload: WorkoutSettings = {
        v: 1,
        text: publicText.trim() || undefined,
        photo: isAllowedWorkoutPhoto(photo) ? photo : undefined,
        durationMin: parsedDuration,
        category,
        difficulty: difficultyLabel(difficultyNum),
        difficultyNum,
        visibility,
        privateNotes: privateNotes.trim() || undefined,
        day: workout.day,
        setsCount: sets.length,
        volumeKg: Math.round(volumeKg),
        recordsCount,
        moves,
      };
      await onFinish(cleanName, JSON.stringify(payload));
    } catch (e) {
      appAlert('Chyba uložení', e instanceof Error ? e.message : 'Trénink se nepodařilo uložit.');
    } finally {
      setBusy(false);
    }
  };

  const confirmDiscard = () => {
    if (!onDiscard || busy) return;
    appAlert(
      'Zrušit a zahodit trénink?',
      'Aktivní trénink i všechny jeho série budou trvale smazány.',
      [
        { text: 'Ponechat', style: 'cancel' },
        {
          text: 'Zahodit trénink',
          style: 'destructive',
          onPress: () => {
            setBusy(true);
            void onDiscard()
              .catch(() => appAlert('Nepodařilo se smazat trénink.'))
              .finally(() => setBusy(false));
          },
        },
      ],
    );
  };

  return (
    <Modal visible animationType="slide" onRequestClose={() => !busy && onCancel()}>
      <BlurTargetProvider value={blurRef}>
        <SafeAreaView style={s.modalScreen} edges={['top', 'bottom']}>
          <BlurTargetView ref={blurRef} style={StyleSheet.absoluteFill} pointerEvents="none">
            <ThemeBackdrop />
          </BlurTargetView>
          <View style={s.glassTopBar}>
            <Pressable disabled={busy} onPress={onCancel} style={s.glassBackBtn} hitSlop={8}>
              <AppIcon name="chevronLeft" size={19} color={theme.text} strokeWidth={2.2} />
              <Text style={s.mutedBtn}>Zpět</Text>
            </Pressable>
            <Text style={s.modalTitle}>Dokončit trénink</Text>
            <Pressable disabled={busy} onPress={() => void handleSave()} style={[s.glassSavePill, busy && s.dim]} hitSlop={8}>
              <Text style={s.glassSavePillTxt}>{busy ? '…' : 'Uložit'}</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <SurfaceCard inModal style={s.glassCard}>
              <Text style={s.kicker}>SOUHRN · {fmtDay(workout.day).toUpperCase()}</Text>
              <View style={s.statsRow}>
                <View style={s.glassStatBox}><Text style={[s.statVal, { color: theme.accent }]}>{fmtInt(volumeKg)} kg</Text><Text style={s.statLbl}>Objem</Text></View>
                <View style={s.glassStatBox}><Text style={s.statVal}>{parsedDuration} min</Text><Text style={s.statLbl}>Délka</Text></View>
                <View style={s.glassStatBox}><Text style={s.statVal}>{sets.length}</Text><Text style={s.statLbl}>Série</Text></View>
                <View style={s.glassStatBox}><Text style={s.statVal}>{moves.length}</Text><Text style={s.statLbl}>Cviky</Text></View>
              </View>
            </SurfaceCard>

            <SurfaceCard inModal style={s.glassCard}>
              <Text style={s.label}>Kdo uvidí tento trénink?</Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {([
                  ['private', 'Jen v telefonu', 'lock'],
                  ['friends', 'Přátelé', 'users'],
                  ['public', 'Veřejné', 'globe'],
                ] as const).map(([key, label, icon]) => {
                  const on = visibility === key;
                  return (
                    <Pressable key={key} onPress={() => chooseVisibility(key)} style={[s.visBtn, on && s.chipOn]}>
                      <AppIcon name={icon} size={13} color={on ? theme.accent : theme.textMuted} />
                      <Text style={[s.chipTxt, on && s.chipTxtOn]} numberOfLines={1}>{label}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text style={s.mutedSm}>
                {visibility === 'private'
                  ? 'Zůstane jen v tomto mobilu a nezobrazí se přátelům.'
                  : visibility === 'friends'
                    ? 'Zobrazí se ve feedu tvým přijatým přátelům (bez soukromých poznámek).'
                    : 'Zobrazí se ve feedu všem uživatelům (bez soukromých poznámek).'}
              </Text>
            </SurfaceCard>

            <SurfaceCard inModal style={s.glassCard}>
              <View style={s.rowBetween}>
                <Text style={s.label}>Fotka tréninku</Text>
                {photo ? (
                  <Pressable onPress={() => setPhoto(undefined)}>
                    <Text style={s.delTxt}>Odebrat</Text>
                  </Pressable>
                ) : null}
              </View>
              {isAllowedWorkoutPhoto(photo) ? (
                <Image source={{ uri: photo }} style={s.photoPreview} resizeMode="cover" />
              ) : null}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable style={[s.camActionBtn, { flex: 1 }]} onPress={() => void openCamera()}>
                  <AppIcon name="camera" size={16} color={theme.onAccent} />
                  <Text style={s.camActionTxt}>Vyfotit</Text>
                </Pressable>
                <Pressable style={[s.ghostBtn, { flex: 1, flexDirection: 'row', justifyContent: 'center', gap: 6, borderWidth: 1, borderColor: theme.border }]} onPress={() => void pickPhoto()}>
                  <AppIcon name="image" size={15} color={theme.accent} />
                  <Text style={s.ghostBtnTxt}>Z galerie</Text>
                </Pressable>
              </View>
            </SurfaceCard>

            <SurfaceCard inModal style={s.glassCard}>
              <DifficultySlider value={difficultyNum} onChange={setDifficultyNum} theme={theme} />
              <Text style={[s.label, { marginTop: 4 }]}>Kategorie</Text>
              <View style={s.chips}>
                {CATEGORIES.map((c) => (
                  <Pressable key={c} style={[s.chip, category === c && s.chipOn]} onPress={() => setCategory(c)}>
                    <Text style={[s.chipTxt, category === c && s.chipTxtOn]}>{c}</Text>
                  </Pressable>
                ))}
              </View>
            </SurfaceCard>

            <SurfaceCard inModal style={s.glassCard}>
              <Text style={s.label}>Název tréninku</Text>
              <TextInput value={name} onChangeText={setName} placeholder="Např. Horní tělo A" placeholderTextColor={theme.textDim} style={s.glassInput} />
              <Text style={s.label}>Popis příspěvku</Text>
              <TextInput value={publicText} onChangeText={setPublicText} multiline placeholder="Jak trénink probíhal, pocity, PR…" placeholderTextColor={theme.textDim} style={[s.glassInput, s.multiInput]} />
              <View style={s.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={s.label}>Datum</Text>
                  <View style={s.readonlyBox}><Text style={s.readonlyTxt}>{fmtDay(workout.day)}</Text></View>
                </View>
                <View style={{ width: 128 }}>
                  <Text style={s.label}>Délka (min)</Text>
                  <TextInput value={durationText} onChangeText={setDurationText} keyboardType="number-pad" maxLength={4} style={s.glassInput} />
                </View>
              </View>
            </SurfaceCard>

            <SurfaceCard inModal style={s.glassCard}>
              <Text style={s.label}>Soukromé poznámky (nikdy se nesdílí)</Text>
              <TextInput value={privateNotes} onChangeText={setPrivateNotes} multiline placeholder="Technika, únava, bolest, poznámky jen pro tebe…" placeholderTextColor={theme.textDim} style={[s.glassInput, s.multiInput]} />
            </SurfaceCard>

            {onDiscard && (
              <Pressable style={[s.discardBtn, busy && s.dim]} disabled={busy} onPress={confirmDiscard}>
                <AppIcon name="trash" size={16} color={theme.danger} />
                <Text style={s.discardTxt}>Zrušit a zahodit trénink</Text>
              </Pressable>
            )}
          </ScrollView>

          <View style={s.glassStickyFooter}>
            <Pressable style={[s.limeBtn, busy && s.dim]} disabled={busy} onPress={() => void handleSave()}>
              <Text style={s.limeBtnTxt}>
                {busy
                  ? 'Ukládám trénink…'
                  : visibility === 'friends'
                    ? 'Uložit a sdílet přátelům'
                    : visibility === 'public'
                      ? 'Uložit a zveřejnit'
                      : 'Uložit jen do telefonu'}
              </Text>
            </Pressable>
          </View>

          <Modal visible={camOpen} animationType="fade" onRequestClose={() => setCamOpen(false)}>
            <SafeAreaView style={{ flex: 1, backgroundColor: '#000000' }} edges={['top', 'bottom']}>
              <CameraView
                ref={camRef}
                facing={camFacing}
                style={{ flex: 1 }}
                onCameraReady={() => setCamReady(true)}
              />
              <View style={s.camBar}>
                <Pressable onPress={() => setCamOpen(false)} style={s.camSideBtn}>
                  <AppIcon name="close" size={22} color="#FFFFFF" />
                </Pressable>
                <Pressable onPress={() => void capturePhoto()} style={s.shutterOuter}>
                  <View style={s.shutterInner} />
                </Pressable>
                <Pressable onPress={() => setCamFacing((f) => (f === 'back' ? 'front' : 'back'))} style={s.camSideBtn}>
                  <AppIcon name="refresh" size={22} color="#FFFFFF" />
                </Pressable>
              </View>
            </SafeAreaView>
          </Modal>
        </SafeAreaView>
      </BlurTargetProvider>
    </Modal>
  );
}

function FeedInner({
  all,
  embedded = false,
  isActive = true,
  save,
  onDeleteWorkout,
}: {
  all: Entry[];
  embedded?: boolean;
  isActive?: boolean;
  save?: (draft: Draft) => Promise<Entry>;
  onDeleteWorkout?: (workoutId: string) => Promise<void>;
}) {
  const { theme, cloudSession } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const [social, setSocial] = useState<Record<string, SocialState>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [openComments, setOpenComments] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [cloudPosts, setCloudPosts] = useState<CloudWorkoutRecord[]>([]);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const lastReloadAtRef = useRef(0);
  const allRef = useRef(all);
  allRef.current = all;
  const [cloudLikes, setCloudLikes] = useState<Record<string, { count: number; mine: boolean }>>({});
  const [cloudComments, setCloudComments] = useState<Record<string, CloudCommentRecord[]>>({});
  const [cloudProfiles, setCloudProfiles] = useState<Record<string, PublicProfile>>({});
  const [openCloudComments, setOpenCloudComments] = useState<Record<string, boolean>>({});
  const [expandedCloudMoves, setExpandedCloudMoves] = useState<Record<string, boolean>>({});
  const [cloudDrafts, setCloudDrafts] = useState<Record<string, string>>({});
  const [cloudCommentLikes, setCloudCommentLikes] = useState<Record<string, boolean>>({});
  const [cachedFeedPhotos, setCachedFeedPhotos] = useState<Record<string, string>>({});
  const [cachedAvatars, setCachedAvatars] = useState<Record<string, string>>({});
  const [detailEx, setDetailEx] = useState<Exercise | null>(null);
  const [detailProfile, setDetailProfile] = useState<PublicProfile | null>(null);
  const [addingFriend, setAddingFriend] = useState(false);
  const [sharePayload, setSharePayload] = useState<ShareWorkoutPayload | null>(null);

  const localProf = useMemo(() => {
    const entry = all.find((e) => e.kind === 'planner' && e.name === 'Profil v1');
    if (!entry?.settings) return { handle: 'atlet_cz', displayName: 'Můj profil', bio: '', avatarStyle: 'lime', avatarUri: undefined as string | undefined };
    try {
      const o = JSON.parse(entry.settings) as Record<string, unknown>;
      return {
        handle: typeof o.handle === 'string' && o.handle.trim() ? o.handle : 'atlet_cz',
        displayName: typeof o.displayName === 'string' && o.displayName.trim() ? o.displayName : 'Můj profil',
        bio: typeof o.bio === 'string' ? o.bio : '',
        avatarStyle: typeof o.avatarStyle === 'string' ? o.avatarStyle : 'lime',
        avatarUri: isAllowedWorkoutPhoto(o.avatarUri) ? o.avatarUri : undefined,
      };
    } catch {
      return { handle: 'atlet_cz', displayName: 'Můj profil', bio: '', avatarStyle: 'lime', avatarUri: undefined as string | undefined };
    }
  }, [all]);

  useEffect(() => {
    void SecureStore.getItemAsync(CLOUD_COMMENT_LIKES_KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw) as Record<string, boolean>;
        if (parsed && typeof parsed === 'object') setCloudCommentLikes(parsed);
      })
      .catch(() => {});
  }, []);

  const toggleCloudCommentLike = (commentId: string) => {
    setCloudCommentLikes((prev) => {
      const next = { ...prev, [commentId]: !prev[commentId] };
      void SecureStore.setItemAsync(CLOUD_COMMENT_LIKES_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  };

  const openExerciseByName = (name: string) => {
    const low = name.trim().toLowerCase();
    const found = exercises.find((e) => e.name.toLowerCase() === low);
    if (found) {
      setDetailEx(found);
      return;
    }
    const partial = exercises.find((e) => e.name.toLowerCase().includes(low) || low.includes(e.name.toLowerCase()));
    if (partial) {
      setDetailEx(partial);
    } else {
      appAlert(name, 'Vlastní cvik mimo katalog 40 cviků.');
    }
  };

  const bestPrForExercise = useMemo(() => {
    if (!detailEx) return null;
    const low = detailEx.name.toLowerCase();
    let bestKg = 0;
    let bestReps = 0;
    for (const e of all) {
      if (e.kind === 'set' && e.setType !== 'warmup' && e.name.toLowerCase() === low) {
        const kg = typeof e.kg === 'number' ? e.kg : 0;
        const reps = typeof e.reps === 'number' ? e.reps : 0;
        if (kg > bestKg || (kg === bestKg && reps > bestReps)) {
          bestKg = kg;
          bestReps = reps;
        }
      }
    }
    return bestKg > 0 || bestReps > 0 ? { kg: bestKg, reps: bestReps } : null;
  }, [all, detailEx]);

  const handleAddFriendFromModal = async (target: PublicProfile) => {
    if (addingFriend) return;
    setAddingFriend(true);
    try {
      await sendFriendRequestByHandle(target.handle);
      appAlert('Žádost odeslána', `Uživatel @${target.handle} dostal tvoji žádost o přátelství.`);
    } catch (e) {
      appAlert('Nelze přidat', e instanceof Error ? e.message : 'Zkuste to znovu.');
    } finally {
      setAddingFriend(false);
    }
  };

  const openOwnProfileModal = () => {
    setDetailProfile({
      id: cloudSession?.user_id ?? 'local',
      handle: localProf.handle,
      display_name: localProf.displayName,
      bio: localProf.bio,
      avatar_style: localProf.avatarStyle,
      level: 1,
    });
  };

  const cloudActive = isCloudConfigured();

  const hydrateProfileAvatars = async (profs: PublicProfile[]): Promise<string[]> => {
    const next: Record<string, string> = {};
    const keys: string[] = [];
    for (const pr of profs) {
      const b64 = extractAvatarFromRarity(pr.rarity_summary);
      if (!b64) continue;
      const cacheKey = `avatar_${pr.id}_${b64.slice(0, 10)}`;
      const uri = await materializeFriendPhoto(cacheKey, b64);
      if (uri) {
        next[pr.id] = uri;
        keys.push(cacheKey);
      }
    }
    if (Object.keys(next).length > 0) {
      setCachedAvatars((prev) => ({ ...prev, ...next }));
    }
    return keys;
  };

  const reloadCloud = async (force = false) => {
    if (!cloudActive) return;
    const now = Date.now();
    if (!force && now - lastReloadAtRef.current < 2500) return;
    lastReloadAtRef.current = now;
    setCloudBusy(true);
    setCloudError(null);
    try {
      await flushPendingCloudDeletes().catch(() => 0);

      const snapshotAll = allRef.current;
      const hasLocalProfile = snapshotAll.some((e) => e.kind === 'planner' && e.name === 'Profil v1');
      let ownCloudRows: CloudWorkoutRecord[] = [];

      if (cloudSession && hasLocalProfile) {
        ownCloudRows = await listOwnCloudWorkouts(50).catch(() => [] as CloudWorkoutRecord[]);
        const localFinished = snapshotAll.filter((e) => e.kind === 'workout' && Boolean(e.ended));

        // 1. Auto-sync any local workout marked friends/public that wasn't uploaded yet
        if (save) {
          for (const w of localFinished) {
            const cfg = parseSettings(w.settings);
            if (!cfg || (cfg.visibility !== 'friends' && cfg.visibility !== 'public') || cfg.cloudId) continue;
            const existing = ownCloudRows.find((r) => r.day === w.day && r.title === w.name);
            const { day: _d, created: _c, updated: _u, zone: _z, offset: _o, ...base } = w;
            if (existing) {
              await save({
                ...base,
                kind: 'workout',
                settings: JSON.stringify({ ...cfg, cloudId: existing.id }),
              }).catch(() => {});
              continue;
            }
            try {
              const sets = snapshotAll.filter((st) => st.kind === 'set' && st.session === w.id);
              const moves = uniqMoves([...(cfg.moves ?? w.moves ?? []), ...sets.map((st) => st.name)]);
              let photoUrl: string | undefined;
              if (cfg.photo) {
                if (isCloudMediaUri(cfg.photo)) photoUrl = cfg.photo;
                else if (cfg.photo.startsWith('file://')) {
                  photoUrl = await uploadPhotoToCloud(cfg.photo, 'workout', cfg.visibility).catch(() => undefined);
                }
              }
              const cloudMoves = photoUrl
                ? moves
                : encodeMovesWithPhoto(
                    moves,
                    cfg.photo ? await compressPhotoForCloud(cfg.photo, 640, 68) : undefined,
                    72,
                  );
              const newId = await publishWorkoutToCloud({
                title: w.name,
                day: w.day,
                duration_min: cfg.durationMin,
                volume_kg: cfg.volumeKg ?? Math.round(calcVolume(sets)),
                sets_count: cfg.setsCount ?? sets.length,
                category: cfg.category,
                difficulty: cfg.difficulty,
                difficulty_num: cfg.difficultyNum,
                public_text: cfg.text,
                moves_json: cloudMoves,
                photo_url: photoUrl ?? null,
                visibility: cfg.visibility,
              });
              if (newId) {
                await save({
                  ...base,
                  kind: 'workout',
                  settings: JSON.stringify({ ...cfg, ...(photoUrl ? { photo: photoUrl } : {}), cloudId: newId }),
                }).catch(() => {});
                ownCloudRows.push({
                  id: newId,
                  author_id: cloudSession.user_id,
                  title: w.name,
                  day: w.day,
                  duration_min: cfg.durationMin,
                  volume_kg: cfg.volumeKg ?? Math.round(calcVolume(sets)),
                  sets_count: cfg.setsCount ?? sets.length,
                  category: cfg.category,
                  difficulty: cfg.difficulty,
                  difficulty_num: cfg.difficultyNum,
                  public_text: cfg.text,
                  moves_json: cloudMoves,
                  visibility: cfg.visibility,
                  created_at: new Date().toISOString(),
                });
              }
            } catch {
              // Retry on next refresh
            }
          }
        }
      }

      let feed = (await fetchCloudFeed(50)).filter((cp) => cp.category !== 'LIVE');

      // 2. Auto-clean orphaned own cloud workouts deleted locally (with 2-minute grace period)
      if (cloudSession && hasLocalProfile && ownCloudRows.length > 0) {
        const localFinished = snapshotAll.filter((e) => e.kind === 'workout' && Boolean(e.ended));
        const localCloudIds = new Set<string>();
        const localDayTitle = new Set<string>();
        for (const w of localFinished) {
          const cfg = parseSettings(w.settings);
          if (cfg?.cloudId) localCloudIds.add(cfg.cloudId);
          localDayTitle.add(`${w.day}|${w.name}`);
        }
        const orphanIds: string[] = [];
        for (const row of ownCloudRows) {
          const createdMs = Date.parse(row.created_at);
          if (Number.isFinite(createdMs) && Date.now() - createdMs < 120_000) continue;
          const matched = localCloudIds.has(row.id) || localDayTitle.has(`${row.day}|${row.title}`);
          if (!matched) orphanIds.push(row.id);
        }
        if (orphanIds.length > 0) {
          const deletedSet = new Set<string>();
          for (const oid of orphanIds) {
            try {
              await deleteCloudWorkout(oid);
              deletedSet.add(oid);
            } catch {
              // ignore individual failure; retry on next refresh
            }
          }
          if (deletedSet.size > 0) {
            feed = feed.filter((cp) => !deletedSet.has(cp.id));
          }
        }
        void pruneOwnCloudPhotos(72, 5).catch(() => 0);
      }

      setCloudPosts(feed);

      const keepCacheKeys: string[] = [];
      const nextPhotos: Record<string, string> = {};
      for (const cp of feed) {
        if (cloudSession && cp.author_id === cloudSession.user_id) continue;
        const decoded = decodeCloudMoves(cp.moves_json);
        if (decoded.photoBase64 && !decoded.photoExpired) {
          const key = `post_${cp.id}`;
          const uri = await materializeFriendPhoto(key, decoded.photoBase64);
          if (uri) {
            nextPhotos[cp.id] = uri;
            keepCacheKeys.push(key);
          }
        }
      }
      setCachedFeedPhotos(nextPhotos);

      const authorIds = Array.from(new Set(feed.map((f) => f.author_id)));
      if (authorIds.length > 0) {
        const profs = await getProfilesByIds(authorIds);
        const pMap: Record<string, PublicProfile> = {};
        for (const p of profs) pMap[p.id] = p;
        setCloudProfiles((prev) => ({ ...prev, ...pMap }));
        const avatarKeys = await hydrateProfileAvatars(profs);
        keepCacheKeys.push(...avatarKeys);
      }

      // Immediately free phone storage for photos/avatars no longer in the active loaded feed
      await pruneFriendPhotoCache(keepCacheKeys, 72, 24);

      if (feed.length > 0) {
        const reactions = await fetchCloudReactions(feed.map((f) => f.id));
        const rMap: Record<string, { count: number; mine: boolean }> = {};
        for (const r of reactions) {
          const cur = rMap[r.workout_id] ?? { count: 0, mine: false };
          cur.count += 1;
          if (cloudSession && r.user_id === cloudSession.user_id) cur.mine = true;
          rMap[r.workout_id] = cur;
        }
        setCloudLikes(rMap);
      }
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Nepodařilo se načíst tréninky přátel.');
    } finally {
      setCloudBusy(false);
    }
  };

  const toggleCloudLike = async (workoutId: string) => {
    if (!cloudSession) {
      appAlert('Přihlášení', 'Pro cloudové lajky se přihlas v Nastavení → Účet.');
      return;
    }
    const cur = cloudLikes[workoutId] ?? { count: 0, mine: false };
    setCloudLikes((prev) => ({
      ...prev,
      [workoutId]: { count: Math.max(0, cur.count + (cur.mine ? -1 : 1)), mine: !cur.mine },
    }));
    try {
      await toggleCloudReaction(workoutId, cur.mine);
    } catch {
      setCloudLikes((prev) => ({ ...prev, [workoutId]: cur }));
    }
  };

  const toggleCloudCommentBox = async (workoutId: string) => {
    const next = !openCloudComments[workoutId];
    setOpenCloudComments((p) => ({ ...p, [workoutId]: next }));
    if (next) {
      try {
        const list = await fetchCloudComments(workoutId);
        setCloudComments((p) => ({ ...p, [workoutId]: list }));
        const ids = Array.from(new Set(list.map((c) => c.author_id)));
        if (ids.length > 0) {
          const profs = await getProfilesByIds(ids);
          const pMap: Record<string, PublicProfile> = {};
          for (const pr of profs) pMap[pr.id] = pr;
          setCloudProfiles((prev) => ({ ...prev, ...pMap }));
          void hydrateProfileAvatars(profs);
        }
      } catch {
        // ignore offline
      }
    }
  };

  const submitCloudComment = async (workoutId: string) => {
    if (!cloudSession) {
      appAlert('Přihlášení', 'Pro cloudové komentáře se přihlas v Nastavení → Účet.');
      return;
    }
    const txt = (cloudDrafts[workoutId] ?? '').trim();
    if (!txt) return;
    setCloudDrafts((p) => ({ ...p, [workoutId]: '' }));
    try {
      await addCloudComment(workoutId, txt);
      const list = await fetchCloudComments(workoutId);
      setCloudComments((p) => ({ ...p, [workoutId]: list }));
    } catch {
      appAlert('Chyba', 'Komentář se nepodařilo odeslat.');
    }
  };

  const hasLoadedEntries = all.length > 0;
  const finishedCount = useMemo(
    () => all.filter((e) => e.kind === 'workout' && Boolean(e.ended)).length,
    [all],
  );
  useEffect(() => {
    if (!isActive) return;
    void reloadCloud(false);
  }, [cloudActive, cloudSession?.user_id, hasLoadedEntries, isActive, finishedCount]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && isActive) {
        void reloadCloud(false);
      }
    });
    return () => sub.remove();
  }, [isActive, cloudActive, cloudSession?.user_id]);

  const handlePublishExistingToFriends = async (p: (typeof posts)[number]) => {
    if (!cloudSession || !save) {
      appAlert('Přihlášení', 'Pro sdílení přátelům se přihlas v Nastavení → Účet.');
      return;
    }
    if (sharingId) return;
    setSharingId(p.workout.id);
    try {
      const cfg: WorkoutSettings = p.cfg ?? { v: 1 };
      let photoUrl: string | undefined;
      if (cfg.photo) {
        if (isCloudMediaUri(cfg.photo)) photoUrl = cfg.photo;
        else if (cfg.photo.startsWith('file://')) {
          photoUrl = await uploadPhotoToCloud(cfg.photo, 'workout', 'friends').catch(() => undefined);
        }
      }
      const cloudMoves = photoUrl
        ? p.moves
        : encodeMovesWithPhoto(
            p.moves,
            cfg.photo ? await compressPhotoForCloud(cfg.photo, 640, 68) : undefined,
            72,
          );
      const cloudId = await publishWorkoutToCloud({
        title: p.workout.name,
        day: p.workout.day,
        duration_min: p.durationMin,
        volume_kg: Math.round(p.volumeKg),
        sets_count: p.setsCount,
        category: cfg.category,
        difficulty: cfg.difficulty,
        difficulty_num: cfg.difficultyNum,
        public_text: cfg.text,
        moves_json: cloudMoves,
        photo_url: photoUrl ?? null,
        visibility: 'friends',
      });
      const { day: _d, created: _c, updated: _u, zone: _z, offset: _o, ...base } = p.workout;
      await save({
        ...base,
        kind: 'workout',
        settings: JSON.stringify({
          ...cfg,
          ...(photoUrl ? { photo: photoUrl } : {}),
          visibility: 'friends',
          ...(cloudId ? { cloudId } : {}),
        }),
      });
      appAlert('Nasdíleno přátelům', `Trénink „${p.workout.name}“ teď uvidí tvoji přátelé ve feedu.`);
      void reloadCloud(true);
    } catch (err) {
      appAlert('Sdílení selhalo', err instanceof Error ? err.message : 'Zkontroluj připojení k internetu.');
    } finally {
      setSharingId(null);
    }
  };

  const posts = useMemo(() => {
    const workouts = all.filter((e) => e.kind === 'workout' && Boolean(e.ended));
    workouts.sort((a, b) => (b.ended ?? b.created) - (a.ended ?? a.created));
    const setsBySession = new Map<string, Entry[]>();
    for (const e of all) {
      if (e.kind === 'set' && e.session) {
        const arr = setsBySession.get(e.session) ?? [];
        arr.push(e);
        setsBySession.set(e.session, arr);
      }
    }
    setsBySession.forEach((arr) => arr.sort((a, b) => a.created - b.created));
    return workouts.map((w) => {
      const cfg = parseSettings(w.settings);
      const sets = setsBySession.get(w.id) ?? [];
      const moves = uniqMoves([...(cfg?.moves ?? w.moves ?? []), ...sets.map((st) => st.name)]);
      const durationMin =
        cfg?.durationMin ?? Math.max(1, Math.round(((w.ended ?? w.created) - w.created) / 60000));
      const volumeKg = cfg?.volumeKg ?? Math.round(calcVolume(sets));
      const setsCount = sets.length || cfg?.setsCount || 0;
      const recordsCount = cfg?.recordsCount ?? countWorkoutRecords(w.id, all).totalRecords;
      return { workout: w, cfg, sets, moves, durationMin, volumeKg, setsCount, recordsCount };
    });
  }, [all]);

  useEffect(() => {
    let alive = true;
    void Promise.all(posts.map(async (p) => [p.workout.id, await readSocial(p.workout.id)] as const)).then(
      (rows) => {
        if (!alive) return;
        const next: Record<string, SocialState> = {};
        for (const [id, st] of rows) next[id] = st;
        setSocial(next);
      },
    );
    return () => {
      alive = false;
    };
  }, [posts]);

  const toggleLike = (id: string) => {
    const cur = social[id] ?? { liked: false, comments: [] };
    const next: SocialState = { ...cur, liked: !cur.liked };
    setSocial((prev) => ({ ...prev, [id]: next }));
    void writeSocial(id, next);
  };

  const submitComment = (id: string) => {
    const txt = (drafts[id] ?? '').trim();
    if (!txt) return;
    const cur = social[id] ?? { liked: false, comments: [] };
    const item: CommentItem = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text: txt,
      ts: Date.now(),
      authorName: localProf.displayName,
      authorHandle: localProf.handle,
      liked: false,
      likesCount: 0,
    };
    const next: SocialState = { ...cur, comments: [...cur.comments, item] };
    setSocial((prev) => ({ ...prev, [id]: next }));
    setDrafts((prev) => ({ ...prev, [id]: '' }));
    void writeSocial(id, next);
  };

  const toggleLocalCommentLike = (postId: string, commentId: string) => {
    const cur = social[postId] ?? { liked: false, comments: [] };
    const nextComments = cur.comments.map((c) => {
      if (c.id !== commentId) return c;
      const nextLiked = !c.liked;
      const nextCount = Math.max(0, (c.likesCount ?? 0) + (nextLiked ? 1 : -1));
      return { ...c, liked: nextLiked, likesCount: nextCount };
    });
    const next: SocialState = { ...cur, comments: nextComments };
    setSocial((prev) => ({ ...prev, [postId]: next }));
    void writeSocial(postId, next);
  };

  const confirmDelete = (id: string, title: string) => {
    if (!onDeleteWorkout) return;
    appAlert('Smazat trénink?', `Trénink „${title}“ i jeho série budou trvale smazány.`, [
      { text: 'Zrušit', style: 'cancel' },
      {
        text: 'Smazat',
        style: 'destructive',
        onPress: () => void onDeleteWorkout(id).catch(() => appAlert('Trénink nelze smazat.')),
      },
    ]);
  };

  const sharePost = (p: (typeof posts)[number]) => {
    const meta = [fmtDay(p.workout.day), p.cfg?.category, p.cfg?.difficultyNum ? `${p.cfg.difficultyNum}/10` : p.cfg?.difficulty]
      .filter(Boolean)
      .join(' · ');
    const lines = [
      `Forma • ${p.workout.name}`,
      meta,
      `Objem: ${fmtInt(p.volumeKg)} kg · Délka: ${p.durationMin} min · Série: ${p.setsCount}`,
    ];
    if (p.cfg?.text) lines.push('', p.cfg.text.replace(/[\r\n]+/g, ' '));
    for (const m of p.moves) {
      const mSets = p.sets.filter((st) => st.name.toLowerCase() === m.toLowerCase());
      lines.push('◆ ' + m, ...mSets.map((st) => '   · ' + fmtSet(st)));
    }
    setSharePayload({
      title: p.workout.name,
      day: p.workout.day,
      durationMin: p.durationMin,
      volumeKg: p.volumeKg,
      setsCount: p.setsCount,
      recordsCount: p.recordsCount,
      category: p.cfg?.category,
      difficultyNum: p.cfg?.difficultyNum,
      moves: p.moves,
      initialPhotoUri: isOwnPhoto(p.cfg?.photo) ? p.cfg?.photo : undefined,
      fallbackText: lines.join('\n'),
    });
  };

  const friendCloudPosts = useMemo(
    () => cloudPosts.filter((cp) => !cloudSession || cp.author_id !== cloudSession.user_id),
    [cloudPosts, cloudSession?.user_id],
  );

  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={[s.content, embedded && { paddingBottom: 108 }]}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        cloudActive ? (
          <RefreshControl
            refreshing={cloudBusy}
            onRefresh={() => void reloadCloud(true)}
            tintColor={theme.accent}
            colors={[theme.accent]}
          />
        ) : undefined
      }
    >
      {cloudActive && cloudError && (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            backgroundColor: theme.dangerBg,
            borderWidth: 1,
            borderColor: theme.dangerBorder,
            borderRadius: 12,
            paddingHorizontal: 12,
            paddingVertical: 9,
          }}
        >
          <Text style={{ flex: 1, color: theme.danger, fontSize: 12, fontWeight: '700' }} numberOfLines={2}>
            {cloudError}
          </Text>
          <Pressable
            onPress={() => void reloadCloud(true)}
            style={{
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: 8,
              backgroundColor: theme.card,
              borderWidth: 1,
              borderColor: theme.border,
            }}
          >
            <Text style={{ color: theme.text, fontSize: 11.5, fontWeight: '800' }}>Zkusit</Text>
          </Pressable>
        </View>
      )}
      {friendCloudPosts.map((cp) => {
          const like = cloudLikes[cp.id] ?? { count: 0, mine: false };
          const cOpen = Boolean(openCloudComments[cp.id]);
          const cList = cloudComments[cp.id] ?? [];
          const author = cloudProfiles[cp.author_id];
          const decodedMoves = decodeCloudMoves(cp.moves_json);
          const friendPhotoUri =
            (typeof cp.photo_url === 'string' && isCloudMediaUri(cp.photo_url) ? cp.photo_url : undefined) ||
            cachedFeedPhotos[cp.id] ||
            (decodedMoves.photoBase64 && !decodedMoves.photoExpired
              ? `data:image/jpeg;base64,${decodedMoves.photoBase64}`
              : undefined);
          const authorAvatarB64 = extractAvatarFromRarity(author?.rarity_summary);
          const authorAvatarUri =
            (typeof author?.avatar_url === 'string' && isCloudMediaUri(author.avatar_url) ? author.avatar_url : undefined) ||
            cachedAvatars[cp.author_id] ||
            (authorAvatarB64 ? `data:image/jpeg;base64,${authorAvatarB64}` : undefined);
          return (
            <View key={`cloud-${cp.id}`} style={s.card}>
              <Pressable
                style={s.authorRow}
                onPress={() => author && setDetailProfile(author)}
                disabled={!author}
              >
                <AvatarBadge
                  theme={theme}
                  size={40}
                  uri={authorAvatarUri}
                  name={author?.display_name ?? 'Komunita'}
                  styleKey={author?.avatar_style}
                />
                <View style={{ flex: 1 }}>
                  <Text style={s.h1} numberOfLines={1}>{cp.title}</Text>
                  <Text style={s.mutedSm} numberOfLines={1}>
                    {author ? `${author.display_name} (@${author.handle})` : 'Komunita'} · {fmtDay(cp.day)}
                    {cp.category ? ` · ${cp.category}` : ''}
                    {cp.difficulty_num ? ` · ${cp.difficulty_num}/10` : ''}
                  </Text>
                </View>
              </Pressable>
              {cp.public_text ? <Text style={s.bodyTxt}>{cp.public_text}</Text> : null}
              {friendPhotoUri ? (
                <Image source={{ uri: friendPhotoUri }} style={s.feedPhoto} resizeMode="cover" />
              ) : null}
              <View style={s.statsRow}>
                <View style={s.statBox}><Text style={s.statVal}>{cp.duration_min ?? '—'} min</Text><Text style={s.statLbl}>Délka</Text></View>
                <View style={s.statBox}><Text style={s.statVal}>{fmtInt(cp.volume_kg)} kg</Text><Text style={s.statLbl}>Objem</Text></View>
                <View style={s.statBox}><Text style={s.statVal}>{cp.sets_count}</Text><Text style={s.statLbl}>Série</Text></View>
              </View>
              {decodedMoves.moves.length > 0 && (
                <>
                  <Pressable
                    style={s.expandBtn}
                    onPress={() =>
                      setExpandedCloudMoves((prev) => ({ ...prev, [cp.id]: !prev[cp.id] }))
                    }
                  >
                    <Text style={s.expandTxt}>
                      {expandedCloudMoves[cp.id]
                        ? 'Skrýt cviky'
                        : `Zobrazit cviky (${decodedMoves.moves.length})`}
                    </Text>
                  </Pressable>
                  {expandedCloudMoves[cp.id] && (
                    <View style={s.exList}>
                      {decodedMoves.moves.map((mv, idx) => (
                        <Pressable
                          key={`${cp.id}-mv-${idx}`}
                          style={[s.exCard, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}
                          onPress={() => openExerciseByName(mv)}
                        >
                          <Text style={[s.exTitle, { flex: 1 }]} numberOfLines={1}>{mv}</Text>
                          <AppIcon name="chevronRight" size={16} color={theme.accent} />
                        </Pressable>
                      ))}
                    </View>
                  )}
                </>
              )}
              <View style={s.actionsRow}>
                <Pressable style={s.reactBtn} onPress={() => void toggleCloudLike(cp.id)}>
                  <AppIcon name="heart" size={18} color={like.mine ? theme.accent : theme.textMuted} filled={like.mine} />
                  <Text style={[s.reactTxt, like.mine && s.limeText]}>
                    {like.count > 0 ? `Líbí se (${like.count})` : 'To se mi líbí'}
                  </Text>
                </Pressable>
                <Pressable style={s.reactBtn} onPress={() => void toggleCloudCommentBox(cp.id)}>
                  <AppIcon name="comment" size={18} color={theme.textMuted} />
                  <Text style={s.reactTxt}>Komentáře ({cList.length})</Text>
                </Pressable>
              </View>
              {cOpen && (
                <View style={s.commentBox}>
                  {cList.map((c) => {
                    const cAuthor = cloudProfiles[c.author_id];
                    const cName = cAuthor?.display_name ?? 'Atlet';
                    const cHandle = cAuthor?.handle ?? 'atlet';
                    const cLiked = Boolean(cloudCommentLikes[c.id]);
                    return (
                      <View key={c.id} style={s.commentItem}>
                        <View style={s.commentHead}>
                          <Pressable
                            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}
                            onPress={() => cAuthor && setDetailProfile(cAuthor)}
                            disabled={!cAuthor}
                          >
                            <AvatarBadge
                              theme={theme}
                              size={30}
                              uri={
                                (typeof cAuthor?.avatar_url === 'string' && isCloudMediaUri(cAuthor.avatar_url) ? cAuthor.avatar_url : undefined) ||
                                cachedAvatars[c.author_id] ||
                                (() => {
                                  const cb64 = extractAvatarFromRarity(cAuthor?.rarity_summary);
                                  return cb64 ? `data:image/jpeg;base64,${cb64}` : undefined;
                                })()
                              }
                              name={cName}
                              styleKey={cAuthor?.avatar_style}
                            />
                            <View style={{ flex: 1 }}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <Text style={s.commentAuthor}>{cName}</Text>
                                <Text style={s.commentMeta}>@{cHandle} · {fmtRelativeTs(c.created_at)}</Text>
                              </View>
                            </View>
                          </Pressable>
                          <Pressable
                            onPress={() => toggleCloudCommentLike(c.id)}
                            style={{ padding: 4, flexDirection: 'row', alignItems: 'center', gap: 3 }}
                            hitSlop={6}
                          >
                            <AppIcon
                              name="heart"
                              size={14}
                              color={cLiked ? theme.danger : theme.textMuted}
                              filled={cLiked}
                            />
                            {cLiked && <Text style={{ color: theme.danger, fontSize: 11, fontWeight: '800' }}>1</Text>}
                          </Pressable>
                        </View>
                        <Text style={[s.bodyTxt, { paddingLeft: 38 }]}>{c.body}</Text>
                        <View style={{ flexDirection: 'row', gap: 14, paddingLeft: 38, marginTop: 2 }}>
                          <Pressable
                            hitSlop={6}
                            onPress={() =>
                              setCloudDrafts((prev) => ({
                                ...prev,
                                [cp.id]: `@${cHandle} `,
                              }))
                            }
                          >
                            <Text style={s.commentActionTxt}>Odpovědět</Text>
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}
                  <View style={s.commentForm}>
                    <TextInput
                      value={cloudDrafts[cp.id] ?? ''}
                      onChangeText={(v) => setCloudDrafts((prev) => ({ ...prev, [cp.id]: v }))}
                      placeholder="Napiš komentář…"
                      placeholderTextColor={theme.textDim}
                      style={[s.input, { flex: 1 }]}
                    />
                    <Pressable style={s.sendBtn} onPress={() => void submitCloudComment(cp.id)}>
                      <Text style={s.sendTxt}>Odeslat</Text>
                    </Pressable>
                  </View>
                </View>
              )}
            </View>
          );
        })}
      {posts.length === 0 && friendCloudPosts.length === 0 ? (
        <View style={s.card}>
          <Text style={s.h1}>Zatím prázdný feed</Text>
          <Text style={s.mutedSm}>
            Dokonči svůj první trénink tlačítkem Nový trénink vpravo dole a zvol Přátelé nebo Veřejné.
          </Text>
        </View>
      ) : (
        posts.map((p) => {
          const id = p.workout.id;
          const st = social[id] ?? { liked: false, comments: [] };
          const isExp = Boolean(expanded[id]);
          const isCom = Boolean(openComments[id]);
          return (
            <View key={id} style={s.card}>
              <View style={s.rowBetween}>
                <Pressable style={s.authorRow} onPress={openOwnProfileModal}>
                  <AvatarBadge
                    theme={theme}
                    size={40}
                    uri={localProf.avatarUri}
                    name={localProf.displayName}
                    styleKey={localProf.avatarStyle}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={s.h1} numberOfLines={1}>{p.workout.name}</Text>
                    <Text style={s.mutedSm} numberOfLines={1}>
                      {localProf.displayName} · {fmtDay(p.workout.day)}
                      {p.cfg?.category ? ` · ${p.cfg.category}` : ''}
                      {p.cfg?.difficultyNum ? ` · ${p.cfg.difficultyNum}/10` : p.cfg?.difficulty ? ` · ${p.cfg.difficulty}` : ''}
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 4,
                          paddingHorizontal: 7,
                          paddingVertical: 2,
                          borderRadius: 99,
                          borderWidth: 1,
                          borderColor:
                            p.cfg?.visibility === 'friends' || p.cfg?.visibility === 'public'
                              ? theme.accentBorder
                              : theme.border,
                          backgroundColor:
                            p.cfg?.visibility === 'friends' || p.cfg?.visibility === 'public'
                              ? theme.accentSoft
                              : theme.surfaceSubtle,
                        }}
                      >
                        <AppIcon
                          name={p.cfg?.visibility === 'public' ? 'globe' : p.cfg?.visibility === 'friends' ? 'users' : 'lock'}
                          size={10}
                          color={
                            p.cfg?.visibility === 'friends' || p.cfg?.visibility === 'public'
                              ? theme.accent
                              : theme.textMuted
                          }
                        />
                        <Text
                          style={{
                            fontSize: 10,
                            fontWeight: '800',
                            color:
                              p.cfg?.visibility === 'friends' || p.cfg?.visibility === 'public'
                                ? theme.accent
                                : theme.textMuted,
                          }}
                        >
                          {p.cfg?.visibility === 'public'
                            ? 'Veřejné'
                            : p.cfg?.visibility === 'friends'
                              ? p.cfg?.cloudId
                                ? 'Sdíleno přátelům'
                                : 'Čeká na nahrání'
                              : 'Jen v telefonu'}
                        </Text>
                      </View>
                      {cloudActive &&
                        cloudSession &&
                        save &&
                        (!p.cfg?.cloudId || p.cfg?.visibility === 'private' || !p.cfg?.visibility) && (
                          <Pressable
                            disabled={sharingId === id}
                            onPress={() => void handlePublishExistingToFriends(p)}
                            style={{
                              paddingHorizontal: 8,
                              paddingVertical: 2,
                              borderRadius: 99,
                              backgroundColor: theme.accent,
                            }}
                          >
                            <Text style={{ fontSize: 10, fontWeight: '900', color: theme.onAccent }}>
                              {sharingId === id
                                ? 'Nahrávám…'
                                : p.cfg?.visibility === 'friends' || p.cfg?.visibility === 'public'
                                  ? 'Nahrát do feedu'
                                  : 'Sdílet přátelům'}
                            </Text>
                          </Pressable>
                        )}
                    </View>
                  </View>
                </Pressable>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Pressable style={s.shareBtn} onPress={() => sharePost(p)} hitSlop={8}>
                    <AppIcon name="share" size={16} color={theme.accent} />
                  </Pressable>
                  {onDeleteWorkout && (
                    <Pressable style={s.delIconBtn} onPress={() => confirmDelete(id, p.workout.name)} hitSlop={8}>
                      <AppIcon name="trash" size={16} color={theme.danger} />
                    </Pressable>
                  )}
                </View>
              </View>
              {p.cfg?.text ? <Text style={s.bodyTxt}>{p.cfg.text}</Text> : null}
              {isAllowedWorkoutPhoto(p.cfg?.photo) ? <Image source={{ uri: p.cfg.photo }} style={s.feedPhoto} resizeMode="cover" /> : null}
              <View style={s.statsRow}>
                <View style={s.statBox}><Text style={s.statVal}>{p.durationMin} min</Text><Text style={s.statLbl}>Délka</Text></View>
                <View style={s.statBox}><Text style={s.statVal}>{fmtInt(p.volumeKg)} kg</Text><Text style={s.statLbl}>Objem</Text></View>
                <View style={[s.statBox, p.recordsCount > 0 && { borderColor: theme.rarity.legendary + '66', backgroundColor: theme.rarity.legendary + '14' }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <AppIcon name="trophy" size={14} color={p.recordsCount > 0 ? theme.rarity.legendary : theme.textMuted} />
                    <Text style={[s.statVal, p.recordsCount > 0 && { color: theme.rarity.legendary }]}>{p.recordsCount}</Text>
                  </View>
                  <Text style={s.statLbl}>Rekordy</Text>
                </View>
              </View>
              {p.moves.length > 0 ? (
                <Pressable style={s.expandBtn} onPress={() => setExpanded((prev) => ({ ...prev, [id]: !prev[id] }))}>
                  <Text style={s.expandTxt}>{isExp ? 'Skrýt cviky a série' : `Zobrazit cviky (${p.moves.length}) a série`}</Text>
                </Pressable>
              ) : null}
              {isExp ? (
                <View style={s.exList}>
                  {p.moves.map((m) => {
                    const mSets = p.sets.filter((x) => x.name.toLowerCase() === m.toLowerCase());
                    return (
                      <Pressable key={m} style={s.exCard} onPress={() => openExerciseByName(m)}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                          <Text style={[s.exTitle, { flex: 1 }]} numberOfLines={1}>{m}</Text>
                          <AppIcon name="chevronRight" size={16} color={theme.accent} />
                        </View>
                        {mSets.map((item, idx) => (
                          <Text key={item.id} style={s.setLine}>
                            {idx + 1}. {SET_LABEL[item.setType ?? 'normal']} · {fmtSet(item)}
                          </Text>
                        ))}
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
              <View style={s.actionsRow}>
                <Pressable style={s.reactBtn} onPress={() => toggleLike(id)}>
                  <AppIcon name="heart" size={18} color={st.liked ? theme.accent : theme.textMuted} filled={st.liked} />
                  <Text style={[s.reactTxt, st.liked && s.limeText]}>{st.liked ? 'Líbí se (1)' : 'To se mi líbí'}</Text>
                </Pressable>
                <Pressable style={s.reactBtn} onPress={() => setOpenComments((prev) => ({ ...prev, [id]: !prev[id] }))}>
                  <AppIcon name="comment" size={18} color={theme.textMuted} />
                  <Text style={s.reactTxt}>Komentáře ({st.comments.length})</Text>
                </Pressable>
              </View>
              {isCom ? (
                <View style={s.commentBox}>
                  {st.comments.map((c) => {
                    const cName = c.authorName ?? localProf.displayName;
                    const cHandle = c.authorHandle ?? localProf.handle;
                    const cLikes = c.likesCount ?? (c.liked ? 1 : 0);
                    return (
                      <View key={c.id} style={s.commentItem}>
                        <View style={s.commentHead}>
                          <Pressable
                            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}
                            onPress={openOwnProfileModal}
                          >
                            <AvatarBadge
                              theme={theme}
                              size={30}
                              uri={localProf.avatarUri}
                              name={cName}
                              styleKey={localProf.avatarStyle}
                            />
                            <View style={{ flex: 1 }}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <Text style={s.commentAuthor}>{cName}</Text>
                                <Text style={s.commentMeta}>@{cHandle} · {fmtRelativeTs(c.ts)}</Text>
                              </View>
                            </View>
                          </Pressable>
                          <Pressable
                            onPress={() => toggleLocalCommentLike(id, c.id)}
                            style={{ padding: 4, flexDirection: 'row', alignItems: 'center', gap: 3 }}
                            hitSlop={6}
                          >
                            <AppIcon
                              name="heart"
                              size={14}
                              color={c.liked ? theme.danger : theme.textMuted}
                              filled={Boolean(c.liked)}
                            />
                            {cLikes > 0 && (
                              <Text style={{ color: c.liked ? theme.danger : theme.textMuted, fontSize: 11, fontWeight: '800' }}>
                                {cLikes}
                              </Text>
                            )}
                          </Pressable>
                        </View>
                        <Text style={[s.bodyTxt, { paddingLeft: 38 }]}>{c.text}</Text>
                        <View style={{ flexDirection: 'row', gap: 14, paddingLeft: 38, marginTop: 2 }}>
                          <Pressable
                            hitSlop={6}
                            onPress={() =>
                              setDrafts((prev) => ({ ...prev, [id]: `@${cHandle} ` }))
                            }
                          >
                            <Text style={s.commentActionTxt}>Odpovědět</Text>
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}
                  <View style={s.commentForm}>
                    <TextInput
                      value={drafts[id] ?? ''}
                      onChangeText={(v) => setDrafts((prev) => ({ ...prev, [id]: v }))}
                      placeholder="Napiš komentář…"
                      placeholderTextColor={theme.textDim}
                      style={[s.input, { flex: 1 }]}
                    />
                    <Pressable style={s.sendBtn} onPress={() => submitComment(id)}>
                      <Text style={s.sendTxt}>Přidat</Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}
            </View>
          );
        })
      )}

      {/* Exercise Detail Modal (clickable from Feed) */}
      <Modal
        visible={Boolean(detailEx)}
        transparent
        animationType="slide"
        onRequestClose={() => setDetailEx(null)}
      >
        <Pressable style={s.glassBackdrop} onPress={() => setDetailEx(null)}>
          <Pressable style={s.glassSheet} onPress={() => {}}>
            <LiquidGlassSheen radius={28} tint={theme.accent} strength={0.75} />
            <View style={s.sheetHandle} />
            {detailEx && (
              <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 12 }} showsVerticalScrollIndicator={false}>
                <View style={s.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.kicker}>{detailEx.equipment.toUpperCase()}</Text>
                    <Text style={[s.h1, { fontSize: 19 }]}>{detailEx.name}</Text>
                  </View>
                  <Pressable onPress={() => setDetailEx(null)} hitSlop={8}>
                    <Text style={s.limeAction}>Zavřít</Text>
                  </Pressable>
                </View>
                <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                  <View style={{ flex: 1, overflow: 'hidden', borderRadius: 14 }}>
                    <ExercisePreview exercise={detailEx} height={150} radius={14} />
                  </View>
                  <View style={{ width: 108, alignItems: 'center' }}>
                    <MuscleMap primary={detailEx.primary} secondary={detailEx.secondary} height={134} />
                  </View>
                </View>
                {bestPrForExercise && (
                  <View style={[s.statBox, { flexDirection: 'row', justifyContent: 'center', gap: 7, borderColor: theme.rarity.legendary + '66' }]}>
                    <AppIcon name="trophy" size={16} color={theme.rarity.legendary} />
                    <Text style={[s.statVal, { color: theme.rarity.legendary }]}>
                      Osobní rekord: {bestPrForExercise.kg > 0 ? `${fmtNum(bestPrForExercise.kg)} kg × ` : ''}
                      {bestPrForExercise.reps} op.
                    </Text>
                  </View>
                )}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {detailEx.primary.map((m) => (
                    <View key={`p-${m}`} style={[s.chip, s.chipOn]}>
                      <Text style={s.chipTxtOn}>{muscles[m] ?? m}</Text>
                    </View>
                  ))}
                  {detailEx.secondary.map((m) => (
                    <View key={`s-${m}`} style={s.chip}>
                      <Text style={s.chipTxt}>{muscles[m] ?? m}</Text>
                    </View>
                  ))}
                </View>
                <View style={{ gap: 6 }}>
                  <Text style={s.kicker}>POSTUP TECHNIKY</Text>
                  {detailEx.steps.map((step, i) => (
                    <Text key={i} style={s.bodyTxt}>
                      {i + 1}. {step}
                    </Text>
                  ))}
                </View>
              </ScrollView>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Public Profile Modal (clickable from Feed/Comments) */}
      <Modal
        visible={Boolean(detailProfile)}
        transparent
        animationType="fade"
        onRequestClose={() => setDetailProfile(null)}
      >
        <Pressable style={[s.glassBackdrop, { justifyContent: 'center', padding: 20 }]} onPress={() => setDetailProfile(null)}>
          <Pressable style={[s.glassSheet, { borderRadius: 26, maxHeight: '80%' }]} onPress={() => {}}>
            <LiquidGlassSheen radius={26} tint={theme.accent} strength={0.8} />
            {detailProfile && (
              <View style={{ alignItems: 'center', gap: 10 }}>
                <AvatarBadge
                  theme={theme}
                  size={74}
                  uri={
                    detailProfile.handle === localProf.handle
                      ? localProf.avatarUri
                      : (typeof detailProfile.avatar_url === 'string' && isCloudMediaUri(detailProfile.avatar_url) ? detailProfile.avatar_url : undefined) ||
                        cachedAvatars[detailProfile.id] ||
                        (() => {
                          const db64 = extractAvatarFromRarity(detailProfile.rarity_summary);
                          return db64 ? `data:image/jpeg;base64,${db64}` : undefined;
                        })()
                  }
                  name={detailProfile.display_name}
                  styleKey={detailProfile.avatar_style}
                />
                <View style={{ alignItems: 'center', gap: 2 }}>
                  <Text style={[s.h1, { fontSize: 19 }]}>{detailProfile.display_name}</Text>
                  <Text style={[s.limeText, { fontWeight: '800', fontSize: 13 }]}>
                    @{detailProfile.handle} · Lv. {detailProfile.level}
                  </Text>
                </View>
                {Boolean(detailProfile.bio) && (
                  <Text style={[s.bodyTxt, { textAlign: 'center', color: theme.textMuted }]}>
                    {detailProfile.bio}
                  </Text>
                )}
                <View style={{ flexDirection: 'row', gap: 8, width: '100%', marginTop: 4 }}>
                  <Pressable
                    style={[s.reactBtn, { minHeight: 44, borderWidth: 1, borderColor: theme.border }]}
                    onPress={() => setDetailProfile(null)}
                  >
                    <Text style={s.reactTxt}>Zavřít</Text>
                  </Pressable>
                  {detailProfile.handle !== localProf.handle && cloudActive && (
                    <Pressable
                      disabled={addingFriend}
                      style={[s.limeBtn, { flex: 1.4, minHeight: 44, justifyContent: 'center', paddingVertical: 10 }]}
                      onPress={() => void handleAddFriendFromModal(detailProfile)}
                    >
                      <Text style={[s.limeBtnTxt, { fontSize: 14 }]}>
                        {addingFriend ? 'Posílám…' : 'Přidat přítele'}
                      </Text>
                    </Pressable>
                  )}
                </View>
              </View>
            )}
          </Pressable>
        </Pressable>
      </Modal>
      <WorkoutShareModal payload={sharePayload} onClose={() => setSharePayload(null)} />
    </ScrollView>
  );
}

export const Feed = React.memo(FeedInner);

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: 'transparent' },
    modalScreen: { flex: 1, backgroundColor: theme.bg },
    glassTopBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: theme.borderSubtle,
      backgroundColor: hexToRgba(theme.navBg, 0.72),
    },
    glassBackBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      minHeight: 36,
      paddingRight: 10,
      paddingLeft: 4,
      borderRadius: 18,
      backgroundColor: hexToRgba(theme.card, 0.55),
      borderWidth: 1,
      borderColor: theme.borderSubtle,
    },
    glassSavePill: {
      backgroundColor: theme.accent,
      paddingHorizontal: 14,
      minHeight: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
    },
    glassSavePillTxt: { color: theme.onAccent, fontSize: 13.5, fontWeight: '900' },
    glassCard: { padding: 15, gap: 11 },
    glassStatBox: {
      flex: 1,
      backgroundColor: hexToRgba(theme.surfaceSubtle, 0.65),
      borderRadius: 13,
      paddingVertical: 10,
      paddingHorizontal: 6,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.borderSubtle,
    },
    glassInput: {
      backgroundColor: hexToRgba(theme.surfaceSubtle, 0.65),
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 13,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: theme.text,
      fontSize: 14,
    },
    glassStickyFooter: {
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderTopWidth: 1,
      borderTopColor: theme.borderSubtle,
      backgroundColor: hexToRgba(theme.navBg, 0.78),
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderColor: theme.border,
    },
    modalTitle: { color: theme.text, fontSize: 17, fontWeight: '800' },
    mutedBtn: { color: theme.textMuted, fontSize: 14, fontWeight: '600' },
    limeAction: { color: theme.accent, fontSize: 15, fontWeight: '800' },
    content: { padding: 16, gap: 14, paddingBottom: 34 },
    demoBanner: {
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 14,
      padding: 12,
      gap: 4,
      borderWidth: 1,
      borderColor: theme.border,
    },
    card: {
      backgroundColor: theme.card,
      borderRadius: 18,
      padding: 16,
      gap: 12,
      borderWidth: 1,
      borderColor: theme.border,
    },
    kicker: { color: theme.accent, fontSize: 11, fontWeight: '700', letterSpacing: 0.9 },
    h1: { color: theme.text, fontSize: 17, fontWeight: '700' },
    label: { color: theme.textMuted, fontSize: 12, fontWeight: '700' },
    mutedSm: { color: theme.textMuted, fontSize: 12, lineHeight: 17 },
    bodyTxt: { color: theme.text, fontSize: 14, lineHeight: 20 },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    authorRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
    statsRow: { flexDirection: 'row', gap: 8 },
    statBox: {
      flex: 1,
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 12,
      paddingVertical: 10,
      paddingHorizontal: 8,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.border,
    },
    statVal: { color: theme.text, fontSize: 15, fontWeight: '800' },
    statLbl: { color: theme.textMuted, fontSize: 11, marginTop: 2 },
    input: {
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: theme.text,
      fontSize: 14,
    },
    multiInput: { minHeight: 74, textAlignVertical: 'top' },
    readonlyBox: {
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 11,
      borderWidth: 1,
      borderColor: theme.border,
    },
    readonlyTxt: { color: theme.text, fontSize: 14, fontWeight: '600' },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: {
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 99,
      paddingHorizontal: 12,
      paddingVertical: 7,
    },
    visBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      paddingVertical: 10,
      paddingHorizontal: 6,
    },
    chipOn: { backgroundColor: theme.accentSoft, borderColor: theme.accent },
    chipTxt: { color: theme.textMuted, fontSize: 12, fontWeight: '600' },
    chipTxtOn: { color: theme.accent, fontWeight: '700' },
    photoPreview: { width: '100%', height: 210, borderRadius: 14, backgroundColor: theme.surfaceSubtle },
    feedPhoto: { width: '100%', height: 220, borderRadius: 14, backgroundColor: theme.surfaceSubtle },
    camActionBtn: {
      backgroundColor: theme.accent,
      borderRadius: 12,
      paddingVertical: 12,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
    },
    camActionTxt: { color: theme.onAccent, fontSize: 13.5, fontWeight: '800' },
    ghostBtn: { backgroundColor: theme.surface, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
    ghostBtnTxt: { color: theme.accent, fontSize: 13.5, fontWeight: '700' },
    delTxt: { color: theme.danger, fontSize: 12, fontWeight: '700' },
    limeBtn: { backgroundColor: theme.accent, borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
    limeBtnTxt: { color: theme.onAccent, fontSize: 15, fontWeight: '800' },
    discardBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      borderWidth: 1,
      borderColor: theme.dangerBorder,
      backgroundColor: theme.dangerBg,
      borderRadius: 14,
      paddingVertical: 13,
    },
    discardTxt: { color: theme.danger, fontSize: 14, fontWeight: '700' },
    shareBtn: { backgroundColor: theme.surface, borderRadius: 12, padding: 9 },
    delIconBtn: { backgroundColor: theme.dangerBg, borderRadius: 12, padding: 9, borderWidth: 1, borderColor: theme.dangerBorder },
    expandBtn: {
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 12,
      paddingVertical: 9,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.border,
    },
    expandTxt: { color: theme.accent, fontSize: 12, fontWeight: '700' },
    exList: { gap: 8 },
    exCard: {
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 12,
      padding: 10,
      gap: 4,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
    },
    exTitle: { color: theme.text, fontSize: 13, fontWeight: '700' },
    setLine: { color: theme.textMuted, fontSize: 12 },
    actionsRow: { flexDirection: 'row', gap: 10, paddingTop: 4, borderTopWidth: 1, borderColor: theme.border },
    reactBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 8,
      borderRadius: 10,
      backgroundColor: theme.surfaceSubtle,
    },
    reactTxt: { color: theme.textMuted, fontSize: 12, fontWeight: '700' },
    limeText: { color: theme.accent },
    commentBox: { gap: 8, paddingTop: 4 },
    commentItem: {
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 12,
      padding: 10,
      gap: 4,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
    },
    commentHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 6,
    },
    commentAuthor: { color: theme.text, fontSize: 12.5, fontWeight: '900' },
    commentMeta: { color: theme.textMuted, fontSize: 11, fontWeight: '600' },
    commentActionTxt: { color: theme.accent, fontSize: 11.5, fontWeight: '800' },
    glassBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(2, 6, 12, 0.80)',
      justifyContent: 'flex-end',
    },
    glassSheet: {
      backgroundColor: hexToRgba(theme.modalSurface, 0.94),
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      padding: 18,
      gap: 12,
      maxHeight: '88%',
      overflow: 'hidden',
      borderTopWidth: 1.2,
      borderTopColor: 'rgba(255,255,255,0.42)',
    },
    sheetHandle: {
      width: 38,
      height: 4,
      borderRadius: 2,
      backgroundColor: 'rgba(255,255,255,0.28)',
      alignSelf: 'center',
      marginBottom: 2,
    },
    commentForm: { flexDirection: 'row', gap: 8, alignItems: 'center' },
    sendBtn: { backgroundColor: theme.accent, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11 },
    sendTxt: { color: theme.onAccent, fontSize: 13, fontWeight: '800' },
    camBar: {
      position: 'absolute',
      bottom: 24,
      left: 0,
      right: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-around',
    },
    camSideBtn: {
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: 'rgba(0,0,0,0.55)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    shutterOuter: {
      width: 74,
      height: 74,
      borderRadius: 37,
      borderWidth: 4,
      borderColor: '#FFFFFF',
      alignItems: 'center',
      justifyContent: 'center',
    },
    shutterInner: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#FFFFFF' },
    dim: { opacity: 0.45 },
  });
