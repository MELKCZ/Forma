import React, { useMemo, useRef } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { BlurTargetView } from 'expo-blur';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatDistance } from '@forma/domain/preferences';
import type { StepsAnalysis } from '@forma/domain/steps';
import { useApp } from './AppContext';
import { AppIcon } from './icons';
import { BlurTargetProvider, hexToRgba, SpringPressable, SurfaceCard } from './Motion';
import ThemeBackdrop from './ThemeBackdrop';
import type { AppTheme } from './theme';

const DAYS_CZ = ['Ne', 'Po', 'Út', 'St', 'Čt', 'Pá', 'So'];

function shortDayLabel(iso: string): string {
  const dt = new Date(iso + 'T12:00:00');
  return DAYS_CZ[dt.getDay()] ?? iso.slice(8);
}

export default function StepsModal({
  analysis,
  activeCalories,
  onChangeGoal,
  onSyncWatch,
  syncing = false,
  onClose,
}: {
  analysis: StepsAnalysis;
  activeCalories?: number;
  onChangeGoal: (nextGoal: number) => void;
  onSyncWatch: () => void;
  syncing?: boolean;
  onClose: () => void;
}): React.ReactElement {
  const { prefs, theme } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const blurRef = useRef<View | null>(null);

  const scoreColor =
    analysis.activityScore === null
      ? theme.textMuted
      : analysis.activityScore >= 85
        ? theme.recoveryFresh
        : analysis.activityScore >= 65
          ? theme.info
          : analysis.activityScore >= 40
            ? theme.recoveryMid
            : theme.recoveryHigh;

  const pctBar = Math.min(100, analysis.pctOfGoal ?? 0);
  const maxDaySteps = Math.max(
    analysis.goal,
    ...analysis.days.map((d) => d.steps ?? 0),
    1000,
  );
  const kcalShown = activeCalories ?? analysis.estActiveKcal;

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <BlurTargetProvider value={blurRef}>
        <SafeAreaView style={s.root} edges={['top', 'bottom']}>
          <BlurTargetView ref={blurRef} style={StyleSheet.absoluteFill} pointerEvents="none">
            <ThemeBackdrop />
          </BlurTargetView>

          <View style={s.header}>
            <Pressable onPress={onClose} style={s.backBtn} hitSlop={8}>
              <AppIcon name="chevronLeft" size={20} color={theme.accent} />
              <Text style={s.backTxt}>Zpět</Text>
            </Pressable>
            <Text style={s.title}>Analýza kroků</Text>
            <View style={{ width: 64 }} />
          </View>

          <ScrollView contentContainerStyle={s.body} showsVerticalScrollIndicator={false}>
            {/* Hero Score Card */}
            <SurfaceCard style={s.heroCard}>
              <View style={s.rowBetween}>
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <Text style={s.kicker}>
                    POHYB DNES{analysis.sourceApp ? ` · ${analysis.sourceApp.toUpperCase()}` : ''}
                  </Text>
                  <Text style={[s.heroLabel, { color: scoreColor }]}>{analysis.activityLabel}</Text>
                  <Text style={s.muted}>
                    {analysis.todaySteps !== null
                      ? `${analysis.todaySteps.toLocaleString('cs-CZ')} / ${analysis.goal.toLocaleString('cs-CZ')} kroků`
                      : `Cíl ${analysis.goal.toLocaleString('cs-CZ')} kroků`}
                  </Text>
                </View>
                <View
                  style={[
                    s.scoreRing,
                    {
                      borderColor: scoreColor,
                      backgroundColor: hexToRgba(scoreColor, 0.14),
                    },
                  ]}
                >
                  <Text style={[s.scoreVal, { color: scoreColor }]}>
                    {analysis.activityScore !== null ? analysis.activityScore : '—'}
                  </Text>
                  <Text style={s.scoreSub}>/ 100</Text>
                </View>
              </View>

              <View style={s.progressTrack}>
                <View
                  style={[
                    s.progressFill,
                    {
                      width: `${Math.max(analysis.todaySteps !== null && analysis.todaySteps > 0 ? 4 : 0, pctBar)}%`,
                      backgroundColor: scoreColor,
                    },
                  ]}
                />
              </View>

              <View style={s.tileRow}>
                <View style={s.miniTile}>
                  <Text style={s.miniLbl}>Průměr 7 dní</Text>
                  <Text style={s.miniVal} numberOfLines={1}>
                    {analysis.avg7d !== null ? analysis.avg7d.toLocaleString('cs-CZ') : '—'}
                  </Text>
                </View>
                <View style={s.miniTile}>
                  <Text style={s.miniLbl}>Série</Text>
                  <Text style={s.miniVal} numberOfLines={1}>
                    {analysis.streakDays} {analysis.streakDays === 1 ? 'den' : analysis.streakDays < 5 ? 'dny' : 'dní'}
                  </Text>
                </View>
                <View style={s.miniTile}>
                  <Text style={s.miniLbl}>Vzdálenost</Text>
                  <Text style={s.miniVal} numberOfLines={1}>
                    {analysis.estDistanceKm !== null
                      ? formatDistance(analysis.estDistanceKm, prefs.units, prefs.locale)
                      : '—'}
                  </Text>
                </View>
              </View>
            </SurfaceCard>

            {/* Step Goal Stepper */}
            <SurfaceCard style={s.card}>
              <View style={s.rowBetween}>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text style={s.kicker}>DENNÍ CÍL KROKŮ</Text>
                  <Text style={s.goalBig}>{analysis.goal.toLocaleString('cs-CZ')}</Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Pressable
                    onPress={() => onChangeGoal(Math.max(2000, analysis.goal - 1000))}
                    style={s.stepBtn}
                    accessibilityLabel="Snížit cíl o 1000 kroků"
                  >
                    <Text style={s.stepBtnTxt}>−1 000</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => onChangeGoal(Math.min(50000, analysis.goal + 1000))}
                    style={[s.stepBtn, { borderColor: theme.accentBorder, backgroundColor: theme.accentSoft }]}
                    accessibilityLabel="Zvýšit cíl o 1000 kroků"
                  >
                    <Text style={[s.stepBtnTxt, { color: theme.accent }]}>+1 000</Text>
                  </Pressable>
                </View>
              </View>
              {kcalShown !== null && (
                <Text style={s.muted}>
                  {activeCalories !== undefined
                    ? `Aktivní výdej z hodinek: ${activeCalories.toLocaleString('cs-CZ')} kcal`
                    : `Odhad aktivního výdeje: ~${kcalShown.toLocaleString('cs-CZ')} kcal`}
                </Text>
              )}
            </SurfaceCard>

            {/* 7-Day Steps Bar Chart */}
            <SurfaceCard style={s.card}>
              <View style={s.rowBetween}>
                <Text style={s.kicker}>POSLEDNÍCH 7 DNÍ</Text>
                {analysis.total7d !== null && (
                  <Text style={s.muted}>Celkem {analysis.total7d.toLocaleString('cs-CZ')}</Text>
                )}
              </View>
              <View style={s.chartRow}>
                {analysis.days.map((d) => {
                  const pct =
                    d.steps !== null
                      ? Math.min(100, Math.round((d.steps / maxDaySteps) * 100))
                      : 0;
                  const col =
                    d.steps === null
                      ? theme.surfaceSubtle
                      : d.steps >= analysis.goal
                        ? theme.recoveryFresh
                        : d.steps >= analysis.goal * 0.65
                          ? theme.info
                          : theme.warn;
                  return (
                    <View key={d.day} style={s.barCol}>
                      <Text style={s.barTopVal} numberOfLines={1}>
                        {d.steps !== null
                          ? d.steps >= 1000
                            ? `${(d.steps / 1000).toFixed(1).replace('.', ',')}k`
                            : String(d.steps)
                          : '—'}
                      </Text>
                      <View style={s.barTrackV}>
                        <View
                          style={[
                            s.barFillV,
                            { height: `${Math.max(d.steps !== null && d.steps > 0 ? 8 : 0, pct)}%`, backgroundColor: col },
                          ]}
                        />
                      </View>
                      <Text style={s.barDay}>{shortDayLabel(d.day)}</Text>
                    </View>
                  );
                })}
              </View>
            </SurfaceCard>

            {/* Tips */}
            <SurfaceCard style={s.card}>
              <Text style={s.kicker}>DOPORUČENÍ</Text>
              {analysis.tips.map((tip, i) => (
                <Text key={i} style={s.tipTxt}>
                  • {tip}
                </Text>
              ))}
            </SurfaceCard>

            <SpringPressable
              disabled={syncing}
              style={[s.primBtn, syncing && { opacity: 0.55 }]}
              onPress={onSyncWatch}
            >
              <AppIcon name="watch" size={16} color={theme.onAccent} />
              <Text style={s.primTxt}>{syncing ? 'Synchronizuji…' : 'Synchronizovat hodinky'}</Text>
            </SpringPressable>
          </ScrollView>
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
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.useBlur ? 'rgba(10,14,20,0.48)' : theme.bg,
    },
    backBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, minWidth: 64, minHeight: 38 },
    backTxt: { color: theme.accent, fontSize: 14.5, fontWeight: '700' },
    title: { color: theme.text, fontSize: 17, fontWeight: '900' },
    body: { padding: 14, gap: 12, paddingBottom: 34 },
    heroCard: { padding: 16, gap: 13 },
    card: { padding: 15, gap: 10 },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    kicker: { color: theme.accent, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.8 },
    heroLabel: { fontSize: 22, fontWeight: '900' },
    goalBig: { color: theme.text, fontSize: 26, fontWeight: '900', fontVariant: ['tabular-nums'] },
    muted: { color: theme.textMuted, fontSize: 12, lineHeight: 17 },
    scoreRing: {
      width: 74,
      height: 74,
      borderRadius: 37,
      borderWidth: 3,
      alignItems: 'center',
      justifyContent: 'center',
    },
    scoreVal: { fontSize: 24, fontWeight: '900', fontVariant: ['tabular-nums'] },
    scoreSub: { color: theme.textMuted, fontSize: 10, fontWeight: '700' },
    progressTrack: {
      height: 9,
      borderRadius: 5,
      backgroundColor: theme.surfaceSubtle,
      overflow: 'hidden',
    },
    progressFill: { height: '100%', borderRadius: 5 },
    tileRow: { flexDirection: 'row', gap: 8 },
    miniTile: {
      flex: 1,
      minWidth: 0,
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
      padding: 10,
      gap: 3,
    },
    miniLbl: { color: theme.textMuted, fontSize: 10.5, fontWeight: '700' },
    miniVal: { color: theme.text, fontSize: 14, fontWeight: '900', fontVariant: ['tabular-nums'] },
    stepBtn: {
      paddingHorizontal: 12,
      minHeight: 38,
      borderRadius: 11,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepBtnTxt: { color: theme.text, fontSize: 12.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
    chartRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 6, height: 132, paddingTop: 6 },
    barCol: { flex: 1, alignItems: 'center', gap: 4, height: '100%' },
    barTopVal: { color: theme.textMuted, fontSize: 10, fontWeight: '700', fontVariant: ['tabular-nums'] },
    barTrackV: {
      flex: 1,
      width: '72%',
      borderRadius: 8,
      backgroundColor: theme.surfaceSubtle,
      justifyContent: 'flex-end',
      overflow: 'hidden',
    },
    barFillV: { width: '100%', borderRadius: 8 },
    barDay: { color: theme.textMuted, fontSize: 11, fontWeight: '800' },
    tipTxt: { color: theme.text, fontSize: 13, lineHeight: 19 },
    primBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      minHeight: 48,
      borderRadius: theme.pillRadius,
      backgroundColor: theme.accent,
      paddingHorizontal: 16,
    },
    primTxt: { color: theme.onAccent, fontSize: 14, fontWeight: '800' },
  });
