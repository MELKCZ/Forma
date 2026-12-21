import { appAlert } from './DialogContext';
import React, { useMemo, useRef, useState } from 'react';
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { BlurTargetView } from 'expo-blur';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { File, Paths } from 'expo-file-system';
import type { Draft, Entry } from '@forma/domain';
import { attachAvatarToRarity, isValidCloudHandle } from '@forma/domain/cloudMedia';
import { computeGamification, levelRankTitle } from '@forma/domain/gamification';
import { useApp } from './AppContext';
import {
  buildFriendInviteUrl,
  deletePhotoFromCloud,
  isCloudConfigured,
  isCloudMediaUri,
  uploadPhotoToCloud,
  upsertOwnProfile,
} from './cloud';
import { AppIcon } from './icons';
import { BlurTargetProvider, hexToRgba, LiquidSegmentControl, SpringPressable, SurfaceCard } from './Motion';
import { compressAvatarForCloud } from './photoCache';
import ThemeBackdrop from './ThemeBackdrop';
import type { AppTheme } from './theme';

const PROFILE_NAME = 'Profil v1';
const AVATAR_STYLES = ['ice', 'ember', 'emerald', 'violet', 'lime'] as const;

type ProgressPhoto = { id: string; uri: string; day: string };
type LocalProfile = {
  handle: string;
  displayName: string;
  bio: string;
  avatarStyle: (typeof AVATAR_STYLES)[number];
  avatarUri?: string;
  photos: ProgressPhoto[];
};

const docRoot = (): string => (Paths.document.uri.endsWith('/') ? Paths.document.uri : `${Paths.document.uri}/`);
const isOwnPhoto = (uri: unknown): uri is string =>
  typeof uri === 'string' && (isCloudMediaUri(uri) || (uri.startsWith(docRoot()) && !uri.includes('..')));

function parseProfile(raw?: string): LocalProfile {
  if (!raw) return { handle: 'atlet_cz', displayName: 'Můj profil', bio: '', avatarStyle: 'ice', photos: [] };
  try {
    const o = JSON.parse(raw) as Partial<LocalProfile>;
    const photos = Array.isArray(o.photos)
      ? o.photos.filter(
          (p): p is ProgressPhoto =>
            Boolean(p && typeof p.id === 'string' && isOwnPhoto(p.uri) && typeof p.day === 'string'),
        )
      : [];
    return {
      handle: typeof o.handle === 'string' && o.handle.trim() ? o.handle : 'atlet_cz',
      displayName: typeof o.displayName === 'string' && o.displayName.trim() ? o.displayName : 'Můj profil',
      bio: typeof o.bio === 'string' ? o.bio : '',
      avatarStyle: AVATAR_STYLES.includes(o.avatarStyle as (typeof AVATAR_STYLES)[number])
        ? (o.avatarStyle as (typeof AVATAR_STYLES)[number])
        : 'ice',
      avatarUri: isOwnPhoto(o.avatarUri) ? o.avatarUri : undefined,
      photos,
    };
  } catch {
    return { handle: 'atlet_cz', displayName: 'Můj profil', bio: '', avatarStyle: 'ice', photos: [] };
  }
}

export default function Profile({
  all,
  today,
  save,
  onClose,
}: {
  all: readonly Entry[];
  today: string;
  save: (draft: Draft) => Promise<Entry>;
  onClose: () => void;
}) {
  const { theme, cloudSession, cloudProfileHandle, syncOwnProfileNow } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const blurRef = useRef<View | null>(null);
  const stored = useMemo(() => all.find((e) => e.kind === 'planner' && e.name === PROFILE_NAME), [all]);
  const init = useMemo(() => parseProfile(stored?.settings), [stored?.settings]);

  const [handle, setHandle] = useState(init.handle);
  const [displayName, setDisplayName] = useState(init.displayName);
  const [bio, setBio] = useState(init.bio);
  const [avatarStyle, setAvatarStyle] = useState(init.avatarStyle);
  const [avatarUri, setAvatarUri] = useState<string | undefined>(init.avatarUri);
  const [photos, setPhotos] = useState<ProgressPhoto[]>(init.photos);
  const [photoTarget, setPhotoTarget] = useState<'progress' | 'avatar'>('progress');
  const [profileTab, setProfileTab] = useState<'gallery' | 'workouts'>('gallery');
  const [editOpen, setEditOpen] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState<ProgressPhoto | null>(null);
  const [busy, setBusy] = useState(false);

  const [camOpen, setCamOpen] = useState(false);
  const [camReady, setCamReady] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const camRef = useRef<CameraView | null>(null);

  const gami = useMemo(() => computeGamification(all, today), [all, today]);
  const doneWorkouts = useMemo(
    () =>
      all
        .filter((e) => e.kind === 'workout' && Boolean(e.ended))
        .sort((a, b) => (b.ended ?? b.created) - (a.ended ?? a.created)),
    [all],
  );
  const totalSets = useMemo(
    () => all.filter((e) => e.kind === 'set').length,
    [all],
  );

  const xpPct = Math.min(100, Math.round((gami.xpInLevel / Math.max(1, gami.xpForNextLevel)) * 100));

  const avatarColor =
    avatarStyle === 'ice'
      ? '#4F8CFF'
      : avatarStyle === 'ember'
        ? '#F97316'
        : avatarStyle === 'emerald'
          ? '#10B981'
          : avatarStyle === 'violet'
            ? '#A855F7'
            : theme.accent;

  const persistProfile = async (
    nextPhotos: ProgressPhoto[],
    showAlert = true,
    nextAvatarUri: string | undefined = avatarUri,
  ) => {
    const cleanHandle = handle.trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_]/g, '').slice(0, 24);
    if (!isValidCloudHandle(cleanHandle)) {
      appAlert('Neplatný @handle', 'Přezdívka musí mít 3–24 znaků (malá písmena a-z, čísla 0-9 nebo podtržítko _).');
      return;
    }
    const cleanName = displayName.trim().slice(0, 48) || 'Můj profil';
    setHandle(cleanHandle);
    const validAvatar = isOwnPhoto(nextAvatarUri) ? nextAvatarUri : undefined;
    const payload: LocalProfile = {
      handle: cleanHandle,
      displayName: cleanName,
      bio: bio.trim().slice(0, 280),
      avatarStyle,
      avatarUri: validAvatar,
      photos: nextPhotos,
    };
    setBusy(true);
    try {
      await save({ id: stored?.id, kind: 'planner', name: PROFILE_NAME, settings: JSON.stringify(payload) });
      let cloudError: string | null = null;
      if (isCloudConfigured() && cloudSession) {
        try {
          const avatarUrl = typeof validAvatar === 'string' && isCloudMediaUri(validAvatar) ? validAvatar : undefined;
          const avatarB64 = !avatarUrl && validAvatar ? await compressAvatarForCloud(validAvatar) : undefined;
          await upsertOwnProfile({
            handle: cleanHandle,
            display_name: cleanName,
            bio: payload.bio,
            avatar_style: avatarStyle,
            avatar_url: avatarUrl ?? null,
            level: gami.level,
            rarity_summary: attachAvatarToRarity(gami.rarityCounts, avatarB64),
          });
        } catch (err) {
          cloudError = err instanceof Error ? err.message : 'Cloud synchronizace selhala.';
        }
      }
      if (cloudError) {
        if (showAlert) appAlert('Uloženo jen lokálně', cloudError);
        return;
      }
      if (isCloudConfigured() && cloudSession) {
        void syncOwnProfileNow().catch(() => {});
      }
      setEditOpen(false);
      if (showAlert) {
        appAlert(
          'Uloženo',
          isCloudConfigured() && cloudSession
            ? `Profil @${cleanHandle} je uložený i v cloudu — přátelé tě teď najdou.`
            : 'Profil uložen lokálně. Pro hledání přáteli se přihlas v Nastavení → Účet.',
        );
      }
    } catch {
      appAlert('Profil se nepodařilo uložit.');
    } finally {
      setBusy(false);
    }
  };

  const addPhotoFromUri = (srcUri: string, rawName = 'progress.jpg', target: 'progress' | 'avatar' = photoTarget) => {
    if (isCloudConfigured() && cloudSession) {
      setBusy(true);
      const kind = target === 'avatar' ? 'avatar' : 'progress';
      const vis = target === 'avatar' ? 'public' : 'private';
      void uploadPhotoToCloud(srcUri, kind, vis)
        .then((r2Url) => {
          if (target === 'avatar') {
            setAvatarUri(r2Url);
            void persistProfile(photos, false, r2Url);
          } else {
            const next = [{ id: `r2_${Date.now()}`, uri: r2Url, day: today }, ...photos].slice(0, 100);
            setPhotos(next);
            void persistProfile(next, false, avatarUri);
          }
        })
        .catch(() => appAlert('Nahrání selhalo', 'Fotku se nepodařilo uložit na Cloudflare R2. Zkontroluj internet.'))
        .finally(() => setBusy(false));
      return;
    }
    const rawExt = (rawName.split('.').pop() ?? 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
    const ext = ['jpg', 'jpeg', 'png', 'webp', 'heic'].includes(rawExt) ? rawExt : 'jpg';
    const prefix = target === 'avatar' ? 'forma_avatar' : 'forma_prog';
    const fileName = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`;
    const dst = new File(Paths.document, fileName);
    new File(srcUri).copy(dst);
    if (isOwnPhoto(dst.uri)) {
      if (target === 'avatar') {
        setAvatarUri(dst.uri);
        void persistProfile(photos, false, dst.uri);
      } else {
        const next = [{ id: fileName, uri: dst.uri, day: today }, ...photos].slice(0, 36);
        setPhotos(next);
        void persistProfile(next, false, avatarUri);
      }
    }
  };

  const pickGalleryPhoto = async (target: 'progress' | 'avatar' = 'progress') => {
    setPhotoTarget(target);
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: target === 'avatar',
        aspect: target === 'avatar' ? [1, 1] : undefined,
        quality: 0.82,
      });
      if (res.canceled || !res.assets?.[0]) return;
      addPhotoFromUri(res.assets[0].uri, res.assets[0].fileName ?? (target === 'avatar' ? 'avatar.jpg' : 'progress.jpg'), target);
    } catch {
      appAlert('Fotku nešlo načíst.');
    }
  };

  const openCamera = async (target: 'progress' | 'avatar' = 'progress') => {
    setPhotoTarget(target);
    if (!permission?.granted) {
      const next = await requestPermission();
      if (!next.granted) {
        appAlert('Kamera není povolená');
        return;
      }
    }
    setCamReady(false);
    setCamOpen(true);
  };

  const snapPhoto = async () => {
    if (!camRef.current || !camReady) return;
    try {
      const snap = await camRef.current.takePictureAsync({ quality: 0.8 });
      if (snap?.uri) {
        addPhotoFromUri(snap.uri, photoTarget === 'avatar' ? 'avatar.jpg' : 'progress.jpg', photoTarget);
        setCamOpen(false);
      }
    } catch {
      appAlert('Fotku nešlo pořídit.');
    }
  };

  const promptAddPhoto = () => {
    appAlert(
      'Přidat fotku pokroku',
      isCloudConfigured() && cloudSession
        ? 'Fotka se nahraje přímo na server Cloudflare R2 (10 GB) a nebude zabírat místo v telefonu.'
        : 'Přihlas se v Nastavení → Účet pro ukládání fotek na Cloudflare R2.',
      [
        { text: 'Zrušit', style: 'cancel' },
        { text: 'Vyfotit', onPress: () => void openCamera('progress') },
        { text: 'Z galerie', onPress: () => void pickGalleryPhoto('progress') },
      ],
    );
  };

  const promptChangeAvatar = () => {
    const btns: { text: string; style?: 'cancel' | 'destructive'; onPress?: () => void }[] = [
      { text: 'Zrušit', style: 'cancel' },
      { text: 'Vyfotit', onPress: () => void openCamera('avatar') },
      { text: 'Z galerie', onPress: () => void pickGalleryPhoto('avatar') },
    ];
    if (avatarUri) {
      btns.push({
        text: 'Odebrat',
        style: 'destructive',
        onPress: () => {
          const old = avatarUri;
          setAvatarUri(undefined);
          if (isCloudMediaUri(old)) void deletePhotoFromCloud(old).catch(() => {});
          void persistProfile(photos, false, undefined);
        },
      });
    }
    appAlert(
      'Profilová fotka',
      isCloudConfigured() && cloudSession
        ? 'Profilovka se uloží na server Cloudflare R2.'
        : 'Profilovka se ukládá lokálně.',
      btns,
    );
  };

  const deletePhoto = (item: ProgressPhoto) => {
    const next = photos.filter((p) => p.id !== item.id);
    setPhotos(next);
    setPreviewPhoto(null);
    if (isCloudMediaUri(item.uri)) void deletePhotoFromCloud(item.uri).catch(() => {});
    void persistProfile(next, false);
  };

  const shareProfile = () => {
    const link = buildFriendInviteUrl(handle);
    const msg = `Forma · ${displayName} (@${handle})\nLevel ${gami.level} · Série ${gami.currentStreak} dní · ${doneWorkouts.length} tréninků\nPřidej si mě: ${link}`;
    void Share.share({ title: `@${handle}`, message: msg }).catch(() => {});
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <BlurTargetProvider value={blurRef}>
        <SafeAreaView style={s.root} edges={['top', 'bottom']}>
          <BlurTargetView ref={blurRef} style={StyleSheet.absoluteFill} pointerEvents="none">
            <ThemeBackdrop />
          </BlurTargetView>

          <View style={s.header}>
            <Pressable onPress={onClose} style={s.iconBtn} accessibilityLabel="Zpět">
              <AppIcon name="chevronLeft" size={22} color={theme.text} />
            </Pressable>
            <Text style={s.handleTitle}>@{handle}</Text>
            <Pressable onPress={shareProfile} style={s.iconBtn} accessibilityLabel="Sdílet profil">
              <AppIcon name="share" size={19} color={theme.text} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={s.body} showsVerticalScrollIndicator={false}>
            <SurfaceCard style={s.heroCard}>
              <Pressable
                onPress={promptChangeAvatar}
                accessibilityLabel="Změnit profilovou fotku"
                style={[s.avatarRing, { borderColor: avatarColor, shadowColor: avatarColor }]}
              >
                <View style={[s.avatar, { backgroundColor: hexToRgba(avatarColor, 0.22), overflow: 'hidden' }]}>
                  {avatarUri && isOwnPhoto(avatarUri) ? (
                    <Image source={{ uri: avatarUri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                  ) : (
                    <AppIcon name="user" size={38} color={avatarColor} />
                  )}
                </View>
                <View style={[s.camBadge, { backgroundColor: avatarColor }]}>
                  <AppIcon name="camera" size={13} color="#FFFFFF" />
                </View>
                <View style={[s.rankPill, { backgroundColor: avatarColor }]}>
                  <Text style={s.rankPillTxt}>LV.{gami.level}</Text>
                </View>
              </Pressable>

              <View style={{ alignItems: 'center', gap: 3 }}>
                <Text style={s.displayName}>{displayName || 'Můj profil'}</Text>
                <Text style={[s.handleSub, { color: avatarColor }]}>
                  {levelRankTitle(gami.level)}
                  {cloudSession ? (cloudProfileHandle ? ` · Cloud @${cloudProfileHandle}` : ' · Cloud') : ' · Jen v telefonu'}
                </Text>
                {Boolean(bio) && <Text style={s.bio}>{bio}</Text>}
              </View>

              {/* Compact XP Bar */}
              <View style={s.xpWrap}>
                <View style={s.rowBetween}>
                  <Text style={s.xpLbl}>POSTUP NA LV. {gami.level + 1}</Text>
                  <Text style={s.xpVal}>{gami.xpInLevel} / {gami.xpForNextLevel} XP</Text>
                </View>
                <View style={s.xpTrack}>
                  <View style={[s.xpFill, { width: `${xpPct}%`, backgroundColor: avatarColor }]} />
                </View>
              </View>

              {/* 3 Glass Stat Tiles */}
              <View style={s.statsRow}>
                <View style={s.statTile}>
                  <Text style={s.statVal}>{doneWorkouts.length}</Text>
                  <Text style={s.statLbl}>Tréninky</Text>
                </View>
                <View style={s.statTile}>
                  <Text style={s.statVal}>{totalSets}</Text>
                  <Text style={s.statLbl}>Série</Text>
                </View>
                <View style={s.statTile}>
                  <Text style={[s.statVal, { color: avatarColor }]}>{gami.currentStreak}</Text>
                  <Text style={s.statLbl}>Série dní</Text>
                </View>
              </View>

              <View style={s.actionRow}>
                <SpringPressable onPress={() => setEditOpen(true)} style={s.igSecBtn}>
                  <AppIcon name="sliders" size={14} color={theme.text} />
                  <Text style={s.igSecTxt}>Upravit profil</Text>
                </SpringPressable>
                <SpringPressable onPress={shareProfile} style={[s.igPrimBtn, { backgroundColor: avatarColor }]}>
                  <AppIcon name="share" size={14} color="#FFFFFF" />
                  <Text style={s.igPrimTxt}>Sdílet profil</Text>
                </SpringPressable>
              </View>
            </SurfaceCard>

            <View style={{ paddingHorizontal: 14 }}>
              <LiquidSegmentControl<'gallery' | 'workouts'>
                items={[
                  { key: 'gallery', label: `Galerie (${photos.length})`, icon: 'camera', color: avatarColor },
                  { key: 'workouts', label: `Tréninky (${doneWorkouts.length})`, icon: 'dumbbell', color: theme.gymAccent },
                ]}
                activeKey={profileTab}
                onChange={setProfileTab}
                compact
              />
            </View>

            {profileTab === 'gallery' ? (
              photos.length === 0 ? (
                <SurfaceCard style={s.emptyCard}>
                  <AppIcon name="camera" size={28} color={theme.textDim} />
                  <Text style={s.muted}>Soukromá galerie pokroku (jen v telefonu)</Text>
                  <SpringPressable
                    onPress={promptAddPhoto}
                    style={[s.igPrimBtn, { backgroundColor: avatarColor, paddingHorizontal: 20 }]}
                  >
                    <AppIcon name="plus" size={15} color="#FFFFFF" />
                    <Text style={s.igPrimTxt}>Přidat první fotku</Text>
                  </SpringPressable>
                </SurfaceCard>
              ) : (
                <View style={{ gap: 10, paddingHorizontal: 14 }}>
                  <SpringPressable
                    onPress={promptAddPhoto}
                    style={[s.igSecBtn, { width: '100%' }]}
                  >
                    <AppIcon name="camera" size={15} color={theme.accent} />
                    <Text style={[s.igSecTxt, { color: theme.accent }]}>Přidat další fotku pokroku</Text>
                  </SpringPressable>
                  <View style={s.igGrid}>
                    {photos.map((p) => (
                      <Pressable key={p.id} onPress={() => setPreviewPhoto(p)} style={s.igTile}>
                        <Image source={{ uri: p.uri }} style={s.igImg} resizeMode="cover" />
                        <View style={s.photoDatePill}>
                          <Text style={s.photoDateTxt}>{p.day.slice(5)}</Text>
                        </View>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )
            ) : doneWorkouts.length === 0 ? (
              <SurfaceCard style={s.emptyCard}>
                <Text style={s.muted}>Zatím žádné dokončené tréninky.</Text>
              </SurfaceCard>
            ) : (
              <View style={{ paddingHorizontal: 14, gap: 9 }}>
                {doneWorkouts.slice(0, 20).map((w) => (
                  <SurfaceCard key={w.id} style={s.workoutRow}>
                    <View style={[s.wIcon, { backgroundColor: theme.accentSoft }]}>
                      <AppIcon name="dumbbell" size={16} color={theme.accent} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.workoutName}>{w.name}</Text>
                      <Text style={s.muted}>{w.day} · {(w.moves ?? []).length} cviků</Text>
                    </View>
                    <AppIcon name="check" size={16} color={theme.foodAccent} />
                  </SurfaceCard>
                ))}
              </View>
            )}
          </ScrollView>

          <Modal visible={editOpen} animationType="slide" onRequestClose={() => setEditOpen(false)}>
            <SafeAreaView style={s.root} edges={['top', 'bottom']}>
              <ThemeBackdrop />
              <View style={s.header}>
                <Pressable onPress={() => setEditOpen(false)} style={s.iconBtn}><AppIcon name="close" size={20} color={theme.text} /></Pressable>
                <Text style={s.handleTitle}>Upravit profil</Text>
                <View style={{ width: 42 }} />
              </View>
              <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
                <SurfaceCard style={{ padding: 16, gap: 12 }} inModal>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <View style={[s.avatar, { width: 64, height: 64, borderRadius: 32, backgroundColor: hexToRgba(avatarColor, 0.22), overflow: 'hidden', borderWidth: 1.5, borderColor: avatarColor }]}>
                      {avatarUri && isOwnPhoto(avatarUri) ? (
                        <Image source={{ uri: avatarUri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                      ) : (
                        <AppIcon name="user" size={28} color={avatarColor} />
                      )}
                    </View>
                    <SpringPressable onPress={promptChangeAvatar} style={[s.igSecBtn, { flex: 1 }]}>
                      <AppIcon name="camera" size={15} color={theme.accent} />
                      <Text style={[s.igSecTxt, { color: theme.accent }]}>Změnit profilovku</Text>
                    </SpringPressable>
                  </View>
                  <Text style={s.label}>Veřejný @handle (3–24 znaků: a-z, 0-9, _)</Text>
                  <TextInput
                    value={handle}
                    onChangeText={setHandle}
                    onBlur={() => setHandle((h) => h.trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_]/g, '').slice(0, 24))}
                    autoCapitalize="none"
                    autoCorrect={false}
                    spellCheck={false}
                    style={s.input}
                  />
                  <Text style={s.label}>Jméno</Text>
                  <TextInput value={displayName} onChangeText={setDisplayName} style={s.input} />
                  <Text style={s.label}>Bio</Text>
                  <TextInput value={bio} onChangeText={setBio} multiline style={[s.input, { minHeight: 72, textAlignVertical: 'top' }]} />
                  <Text style={s.label}>Barva profilu</Text>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    {AVATAR_STYLES.map((st) => {
                      const c = st === 'ice' ? '#4F8CFF' : st === 'ember' ? '#F97316' : st === 'emerald' ? '#10B981' : st === 'violet' ? '#A855F7' : theme.accent;
                      return (
                        <Pressable key={st} onPress={() => setAvatarStyle(st)} style={[s.swatch, { backgroundColor: c, borderColor: avatarStyle === st ? theme.text : 'transparent' }]} />
                      );
                    })}
                  </View>
                  <SpringPressable disabled={busy} onPress={() => void persistProfile(photos, true)} style={[s.igPrimBtn, { backgroundColor: theme.accent, minHeight: 48, marginTop: 8 }]}>
                    <Text style={[s.igPrimTxt, { color: theme.onAccent }]}>{busy ? 'Ukládám…' : 'Uložit změny'}</Text>
                  </SpringPressable>
                </SurfaceCard>
              </ScrollView>
            </SafeAreaView>
          </Modal>

          <Modal visible={Boolean(previewPhoto)} transparent animationType="fade" onRequestClose={() => setPreviewPhoto(null)}>
            <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.94)', justifyContent: 'center', padding: 16, gap: 12 }}>
              {previewPhoto && (
                <>
                  <Image source={{ uri: previewPhoto.uri }} style={{ width: '100%', height: '74%', borderRadius: 14 }} resizeMode="contain" />
                  <Text style={{ color: '#FFFFFF', textAlign: 'center', fontWeight: '700' }}>{previewPhoto.day}</Text>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <Pressable onPress={() => setPreviewPhoto(null)} style={s.igSecBtn}><Text style={s.igSecTxt}>Zavřít</Text></Pressable>
                    <Pressable onPress={() => deletePhoto(previewPhoto)} style={[s.igSecBtn, { backgroundColor: theme.dangerBg, borderColor: theme.dangerBorder }]}>
                      <AppIcon name="trash" size={15} color={theme.danger} />
                      <Text style={[s.igSecTxt, { color: theme.danger }]}>Smazat</Text>
                    </Pressable>
                  </View>
                </>
              )}
            </View>
          </Modal>

          <Modal visible={camOpen} animationType="fade" onRequestClose={() => setCamOpen(false)}>
            <SafeAreaView style={{ flex: 1, backgroundColor: '#000000' }} edges={['top', 'bottom']}>
              <CameraView ref={camRef} facing="back" style={{ flex: 1 }} onCameraReady={() => setCamReady(true)} />
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingVertical: 18 }}>
                <Pressable onPress={() => setCamOpen(false)} style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: '#22262C', alignItems: 'center', justifyContent: 'center' }}>
                  <AppIcon name="close" size={22} color="#FFFFFF" />
                </Pressable>
                <Pressable onPress={() => void snapPhoto()} style={{ width: 70, height: 70, borderRadius: 35, borderWidth: 4, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' }}>
                  <View style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: '#FFFFFF' }} />
                </Pressable>
                <View style={{ width: 48 }} />
              </View>
            </SafeAreaView>
          </Modal>
        </SafeAreaView>
      </BlurTargetProvider>
    </Modal>
  );
}

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.bg },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderBottomWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.useBlur ? 'rgba(10,14,20,0.45)' : theme.bg,
    },
    iconBtn: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
    handleTitle: { color: theme.text, fontSize: 16.5, fontWeight: '900' },
    body: { paddingTop: 14, paddingBottom: 34, gap: 14 },
    rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    heroCard: {
      marginHorizontal: 14,
      padding: 18,
      alignItems: 'center',
      gap: 12,
    },
    avatarRing: {
      width: 96,
      height: 96,
      borderRadius: 48,
      borderWidth: 2.5,
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
      shadowOpacity: 0.45,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 4 },
    },
    avatar: { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center' },
    camBadge: {
      position: 'absolute',
      right: -2,
      top: 4,
      width: 26,
      height: 26,
      borderRadius: 13,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: theme.bg,
    },
    rankPill: {
      position: 'absolute',
      bottom: -5,
      paddingHorizontal: 9,
      paddingVertical: 2,
      borderRadius: 99,
      borderWidth: 2,
      borderColor: theme.bg,
    },
    rankPillTxt: { color: '#FFFFFF', fontSize: 10, fontWeight: '900', letterSpacing: 0.4 },
    displayName: { color: theme.text, fontSize: 20, fontWeight: '900' },
    handleSub: { fontSize: 12, fontWeight: '800', letterSpacing: 0.3 },
    bio: { color: theme.textMuted, fontSize: 13, textAlign: 'center', lineHeight: 18, marginTop: 2 },
    xpWrap: { width: '100%', gap: 5 },
    xpLbl: { color: theme.textMuted, fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
    xpVal: { color: theme.text, fontSize: 11, fontWeight: '800', fontVariant: ['tabular-nums'] },
    xpTrack: { height: 7, borderRadius: 4, backgroundColor: theme.surfaceSubtle, overflow: 'hidden' },
    xpFill: { height: '100%', borderRadius: 4 },
    statsRow: { flexDirection: 'row', gap: 8, width: '100%' },
    statTile: {
      flex: 1,
      alignItems: 'center',
      gap: 2,
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
      paddingVertical: 10,
    },
    statVal: { color: theme.text, fontSize: 18, fontWeight: '900', fontVariant: ['tabular-nums'] },
    statLbl: { color: theme.textMuted, fontSize: 11, fontWeight: '700' },
    actionRow: { flexDirection: 'row', gap: 8, width: '100%' },
    igSecBtn: {
      flex: 1,
      minHeight: 42,
      borderRadius: 13,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.modalCardBg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    igSecTxt: { color: theme.text, fontSize: 13.5, fontWeight: '800' },
    igPrimBtn: {
      flex: 1,
      minHeight: 42,
      borderRadius: 13,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    igPrimTxt: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '900' },
    igGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    igTile: { width: '32%', aspectRatio: 1, borderRadius: 14, overflow: 'hidden', position: 'relative' },
    igImg: { width: '100%', height: '100%' },
    photoDatePill: { position: 'absolute', bottom: 4, left: 4, backgroundColor: 'rgba(0,0,0,0.68)', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
    photoDateTxt: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '800' },
    emptyCard: { marginHorizontal: 14, padding: 28, alignItems: 'center', gap: 10 },
    muted: { color: theme.textMuted, fontSize: 12.5 },
    workoutRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 11,
      padding: 13,
    },
    wIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    workoutName: { color: theme.text, fontSize: 14.5, fontWeight: '800' },
    label: { color: theme.textMuted, fontSize: 12.5, fontWeight: '700' },
    input: {
      backgroundColor: theme.modalCardBg,
      color: theme.text,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 14.5,
    },
    swatch: { width: 34, height: 34, borderRadius: 17, borderWidth: 3 },
  });
