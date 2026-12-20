import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  NativeModules,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';
import { useApp } from './AppContext';
import { appAlert } from './DialogContext';
import { readWatchDashboardSnapshot } from './healthConnect';
import { AppIcon } from './icons';
import { hexToRgba, LiquidGlassSheen, SurfaceCard } from './Motion';
import type { AppTheme } from './theme';

export type SharePosterStyle = 'liquid_glass' | 'neon_pulse' | 'editorial' | 'photo_minimal';

export type ShareWorkoutPayload = {
  title: string;
  day: string;
  durationMin?: number;
  volumeKg: number;
  setsCount: number;
  recordsCount?: number;
  category?: string;
  difficultyNum?: number;
  moves: string[];
  initialPhotoUri?: string;
  fallbackText?: string;
};

type PosterStat = { label: string; value: string; highlight?: boolean };

const STYLE_OPTIONS: { id: SharePosterStyle; label: string; accent: string; bg: [string, string] }[] = [
  { id: 'liquid_glass', label: 'Liquid Glass', accent: '#7DD3FC', bg: ['#0A1324', '#18112B'] },
  { id: 'neon_pulse', label: 'Neon', accent: '#B6F361', bg: ['#0A140F', '#131D14'] },
  { id: 'editorial', label: 'Zlatý', accent: '#F5C16C', bg: ['#181512', '#1E1813'] },
  { id: 'photo_minimal', label: 'Minimal', accent: '#FFFFFF', bg: ['#0D0F14', '#14171F'] },
];

const shareCardNative = NativeModules.ShareCard as
  | { renderWorkoutPoster?: (json: string) => Promise<string> }
  | undefined;

const fmtInt = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const fmtDay = (d: string) => {
  const p = d.split('-');
  return p.length === 3 ? `${Number(p[2])}. ${Number(p[1])}. ${p[0]}` : d;
};

export default function WorkoutShareModal({
  payload,
  onClose,
}: {
  payload: ShareWorkoutPayload | null;
  onClose: () => void;
}): React.ReactElement | null {
  const { theme } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);

  const [style, setStyle] = useState<SharePosterStyle>('liquid_glass');
  const [photoUri, setPhotoUri] = useState<string | undefined>(payload?.initialPhotoUri);
  const [showSteps, setShowSteps] = useState(true);
  const [showPrs, setShowPrs] = useState(true);
  const [showMoves, setShowMoves] = useState(true);
  const [stepsToday, setStepsToday] = useState<number | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!payload) return;
    setPhotoUri(payload.initialPhotoUri);
    let alive = true;
    void readWatchDashboardSnapshot(false)
      .then((snap) => {
        if (alive && typeof snap.stepsToday === 'number' && snap.stepsToday > 0) {
          setStepsToday(snap.stepsToday);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [payload?.title, payload?.day, payload?.initialPhotoUri]);

  if (!payload) return null;

  const activeStyle = STYLE_OPTIONS.find((x) => x.id === style) ?? STYLE_OPTIONS[0];
  const dateLabel = fmtDay(payload.day);
  const subtitleParts = [
    payload.category,
    payload.difficultyNum ? `Náročnost ${payload.difficultyNum}/10` : undefined,
    payload.setsCount > 0 ? `${payload.setsCount} sérií` : undefined,
  ].filter(Boolean);
  const subtitle = subtitleParts.join(' · ');

  const stats: PosterStat[] = [];
  if (payload.volumeKg > 0) stats.push({ label: 'Objem', value: `${fmtInt(payload.volumeKg)} kg`, highlight: true });
  if (payload.durationMin) stats.push({ label: 'Délka', value: `${payload.durationMin} min` });
  if (showPrs && (payload.recordsCount ?? 0) > 0) {
    stats.push({ label: 'Rekordy', value: `${payload.recordsCount} PR`, highlight: true });
  }
  if (showSteps && stepsToday && stepsToday > 0) {
    stats.push({ label: 'Kroky dnes', value: fmtInt(stepsToday) });
  }
  if (stats.length < 4 && payload.setsCount > 0 && !stats.some((x) => x.label === 'Série')) {
    stats.push({ label: 'Série', value: String(payload.setsCount) });
  }
  if (stats.length < 4 && payload.moves.length > 0) {
    stats.push({ label: 'Cviky', value: String(payload.moves.length) });
  }

  const pickGallery = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.85,
      });
      if (!res.canceled && res.assets?.[0]?.uri) {
        setPhotoUri(res.assets[0].uri);
      }
    } catch {
      appAlert('Fotku nešlo načíst', 'Zkus vybrat jiný obrázek z galerie.');
    }
  };

  const capturePhoto = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        appAlert('Kamera není povolená', 'Povol přístup ke kameře v nastavení zařízení.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.85,
      });
      if (!res.canceled && res.assets?.[0]?.uri) {
        setPhotoUri(res.assets[0].uri);
      }
    } catch {
      appAlert('Fotku nešlo pořídit', 'Zkus to prosím znovu.');
    }
  };

  const shareImage = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (!shareCardNative?.renderWorkoutPoster) {
        throw new Error('Generování obrázku není v tomto buildu dostupné.');
      }
      const json = JSON.stringify({
        style,
        dateLabel,
        title: payload.title,
        subtitle,
        photoUri: photoUri ?? '',
        stats: stats.slice(0, 4),
        moves: payload.moves.slice(0, 6),
        showMoves,
      });
      const uri = await shareCardNative.renderWorkoutPoster(json);
      const canShare = await Sharing.isAvailableAsync();
      if (canShare && uri) {
        await Sharing.shareAsync(uri, {
          mimeType: 'image/png',
          dialogTitle: `Sdílet ${payload.title}`,
        });
      } else {
        appAlert('Sdílení obrázku', 'Obrázek se vytvořil, ale systémové sdílení není dostupné.');
      }
    } catch (e) {
      appAlert('Obrázek nelze vytvořit', e instanceof Error ? e.message : 'Zkus to znovu.');
    } finally {
      setBusy(false);
    }
  };

  const shareTextFallback = () => {
    const msg =
      payload.fallbackText ??
      [`Forma · ${payload.title}`, dateLabel, subtitle, stats.map((x) => `${x.label}: ${x.value}`).join(' · ')]
        .filter(Boolean)
        .join('\n');
    void Share.share({ title: payload.title, message: msg }).catch(() =>
      appAlert('Chyba', 'Sdílení textu se nepodařilo otevřít.'),
    );
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.root} edges={['top', 'bottom']}>
        <View style={s.topBar}>
          <Pressable onPress={onClose} style={s.topBtn} hitSlop={8}>
            <AppIcon name="close" size={18} color={theme.text} />
          </Pressable>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={s.topTitle}>V tento den</Text>
            <Text style={s.topSub}>Sdílet obrázek tréninku</Text>
          </View>
          <Pressable onPress={shareTextFallback} style={s.topBtn} hitSlop={8} accessibilityLabel="Sdílet jako text">
            <AppIcon name="share" size={17} color={theme.accent} />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
          {/* Live 9:16 Story Preview */}
          <View style={[s.posterWrap, { backgroundColor: activeStyle.bg[0] }]}>
            {photoUri ? (
              <Image source={{ uri: photoUri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
            ) : (
              <View style={[StyleSheet.absoluteFill, { backgroundColor: activeStyle.bg[1] }]}>
                <View style={[s.orb, { top: -30, left: -40, backgroundColor: hexToRgba(activeStyle.accent, 0.28) }]} />
                <View style={[s.orb, { bottom: -40, right: -40, backgroundColor: hexToRgba(style === 'neon_pulse' ? '#2DD4BF' : '#8B5CF6', 0.26) }]} />
              </View>
            )}
            <View style={[StyleSheet.absoluteFill, s.posterScrim, photoUri && { backgroundColor: 'rgba(6, 9, 16, 0.48)' }]} />
            <View style={s.posterFrame}>
              <View style={s.posterHeader}>
                <Text style={[s.posterKicker, { color: activeStyle.accent }]} numberOfLines={1}>
                  V TENTO DEN · {dateLabel.toUpperCase()}
                </Text>
                <Text style={s.posterBrand}>FORMA</Text>
              </View>

              <View style={{ gap: 8 }}>
                <Text style={s.posterTitle} numberOfLines={2}>{payload.title}</Text>
                {Boolean(subtitle) && <Text style={s.posterSub} numberOfLines={1}>{subtitle}</Text>}

                <View style={s.posterStatsGrid}>
                  {stats.slice(0, 4).map((st) => (
                    <View key={st.label} style={s.posterStatTile}>
                      <Text
                        style={[s.posterStatVal, st.highlight && { color: activeStyle.accent }]}
                        numberOfLines={1}
                      >
                        {st.value}
                      </Text>
                      <Text style={s.posterStatLbl} numberOfLines={1}>{st.label.toUpperCase()}</Text>
                    </View>
                  ))}
                </View>

                {showMoves && payload.moves.length > 0 && (
                  <View style={{ gap: 2, marginTop: 4 }}>
                    <Text style={[s.posterMovesKicker, { color: activeStyle.accent }]}>CVIKY</Text>
                    {payload.moves.slice(0, 4).map((m) => (
                      <Text key={m} style={s.posterMoveLine} numberOfLines={1}>
                        · {m}
                      </Text>
                    ))}
                  </View>
                )}
              </View>
            </View>
          </View>

          {/* Style selector */}
          <SurfaceCard style={s.section}>
            <Text style={s.kicker}>STYL PLAKÁTU</Text>
            <View style={s.styleRow}>
              {STYLE_OPTIONS.map((opt) => {
                const on = opt.id === style;
                return (
                  <Pressable
                    key={opt.id}
                    onPress={() => setStyle(opt.id)}
                    style={[
                      s.styleChip,
                      on && { borderColor: opt.accent, backgroundColor: hexToRgba(opt.accent, 0.16) },
                    ]}
                  >
                    <View style={[s.styleDot, { backgroundColor: opt.accent }]} />
                    <Text style={[s.styleChipTxt, on && { color: theme.text }]} numberOfLines={1}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </SurfaceCard>

          {/* Photo Controls */}
          <SurfaceCard style={s.section}>
            <View style={s.rowBetween}>
              <Text style={s.kicker}>FOTKA NA POZADÍ</Text>
              {photoUri && (
                <Pressable onPress={() => setPhotoUri(undefined)}>
                  <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '700' }}>Odebrat</Text>
                </Pressable>
              )}
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable style={[s.actionGhost, { flex: 1 }]} onPress={() => void capturePhoto()}>
                <AppIcon name="camera" size={16} color={theme.accent} />
                <Text style={s.actionGhostTxt}>Vyfotit</Text>
              </Pressable>
              <Pressable style={[s.actionGhost, { flex: 1 }]} onPress={() => void pickGallery()}>
                <AppIcon name="image" size={16} color={theme.accent} />
                <Text style={s.actionGhostTxt}>Z galerie</Text>
              </Pressable>
            </View>
          </SurfaceCard>

          {/* Content Toggles */}
          <SurfaceCard style={s.section}>
            <Text style={s.kicker}>ÚDAJE NA KARTĚ</Text>
            <View style={s.styleRow}>
              <Pressable onPress={() => setShowPrs((v) => !v)} style={[s.toggleChip, showPrs && s.toggleChipOn]}>
                <AppIcon name="trophy" size={13} color={showPrs ? theme.accent : theme.textMuted} />
                <Text style={[s.toggleTxt, showPrs && { color: theme.accent }]}>Rekordy</Text>
              </Pressable>
              <Pressable onPress={() => setShowSteps((v) => !v)} style={[s.toggleChip, showSteps && s.toggleChipOn]}>
                <AppIcon name="footprints" size={13} color={showSteps ? theme.accent : theme.textMuted} />
                <Text style={[s.toggleTxt, showSteps && { color: theme.accent }]}>
                  Kroky{stepsToday ? ` (${fmtInt(stepsToday)})` : ''}
                </Text>
              </Pressable>
              <Pressable onPress={() => setShowMoves((v) => !v)} style={[s.toggleChip, showMoves && s.toggleChipOn]}>
                <AppIcon name="dumbbell" size={13} color={showMoves ? theme.accent : theme.textMuted} />
                <Text style={[s.toggleTxt, showMoves && { color: theme.accent }]}>Cviky</Text>
              </Pressable>
            </View>
          </SurfaceCard>
        </ScrollView>

        <View style={s.footer}>
          <LiquidGlassSheen radius={0} tint={theme.accent} strength={0.3} />
          <Pressable
            style={[s.primaryBtn, busy && { opacity: 0.55 }]}
            disabled={busy}
            onPress={() => void shareImage()}
          >
            {busy ? (
              <ActivityIndicator size="small" color={theme.onAccent} />
            ) : (
              <AppIcon name="share" size={17} color={theme.onAccent} strokeWidth={2.3} />
            )}
            <Text style={s.primaryBtnTxt}>{busy ? 'Vytvářím obrázek…' : 'Sdílet obrázek (9:16)'}</Text>
          </Pressable>
        </View>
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
    topBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    topTitle: { color: theme.text, fontSize: 16, fontWeight: '900' },
    topSub: { color: theme.textMuted, fontSize: 11.5, fontWeight: '600' },
    content: { padding: 14, gap: 12, paddingBottom: 24 },
    posterWrap: {
      width: '100%',
      maxWidth: 278,
      aspectRatio: 9 / 16,
      alignSelf: 'center',
      borderRadius: 24,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.22)',
    },
    orb: {
      position: 'absolute',
      width: 190,
      height: 190,
      borderRadius: 95,
    },
    posterScrim: {
      backgroundColor: 'rgba(6, 9, 16, 0.25)',
    },
    posterFrame: {
      flex: 1,
      padding: 18,
      justifyContent: 'space-between',
    },
    posterHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    posterKicker: { flex: 1, fontSize: 9.5, fontWeight: '900', letterSpacing: 1.1 },
    posterBrand: { color: 'rgba(255,255,255,0.88)', fontSize: 10, fontWeight: '900', letterSpacing: 2 },
    posterTitle: { color: '#FFFFFF', fontSize: 22, fontWeight: '900', letterSpacing: -0.4 },
    posterSub: { color: 'rgba(232,238,248,0.85)', fontSize: 11, fontWeight: '600' },
    posterStatsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 4 },
    posterStatTile: {
      width: '48%',
      borderRadius: 12,
      backgroundColor: 'rgba(16, 22, 34, 0.62)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.26)',
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    posterStatVal: { color: '#FFFFFF', fontSize: 15, fontWeight: '900', fontVariant: ['tabular-nums'] },
    posterStatLbl: { color: 'rgba(215,225,240,0.78)', fontSize: 8.5, fontWeight: '800', letterSpacing: 0.7, marginTop: 1 },
    posterMovesKicker: { fontSize: 9, fontWeight: '900', letterSpacing: 1.1, marginBottom: 1 },
    posterMoveLine: { color: 'rgba(255,255,255,0.9)', fontSize: 10.5, fontWeight: '600' },
    section: { padding: 13, gap: 10 },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    kicker: { color: theme.textMuted, fontSize: 11, fontWeight: '800', letterSpacing: 0.8 },
    styleRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
    styleChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 99,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.border,
    },
    styleDot: { width: 9, height: 9, borderRadius: 5 },
    styleChipTxt: { color: theme.textMuted, fontSize: 12, fontWeight: '800' },
    actionGhost: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      minHeight: 44,
      borderRadius: 13,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.border,
    },
    actionGhostTxt: { color: theme.text, fontSize: 13, fontWeight: '800' },
    toggleChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 99,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.border,
    },
    toggleChipOn: { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder },
    toggleTxt: { color: theme.textMuted, fontSize: 12, fontWeight: '700' },
    footer: {
      padding: 14,
      borderTopWidth: 1,
      borderTopColor: theme.border,
      backgroundColor: theme.navBg,
      overflow: 'hidden',
    },
    primaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      minHeight: 52,
      borderRadius: 16,
      backgroundColor: theme.accent,
    },
    primaryBtnTxt: { color: theme.onAccent, fontSize: 15, fontWeight: '900' },
  });
