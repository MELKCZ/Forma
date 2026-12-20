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
import type { SleepAnalysis } from '@forma/domain/sleep';
import { formatDecimal } from '@forma/domain/preferences';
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

function fmtMins(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

export function SleepOverviewPanel({
  analysis,
  connectedWatchName,
  heartRateMin,
  heartRateAvg,
  onLogSleep,
  onSyncWatch,
  syncing = false,
}: {
  analysis: SleepAnalysis;
  connectedWatchName?: string;
  heartRateMin?: number;
  heartRateAvg?: number;
  onLogSleep: () => void;
  onSyncWatch: () => void;
  syncing?: boolean;
}): React.ReactElement {
  const { prefs, theme } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);

  const scoreColor =
    analysis.qualityScore === null
      ? theme.textMuted
      : analysis.qualityScore >= 85
        ? theme.recoveryFresh
        : analysis.qualityScore >= 70
          ? theme.info
          : analysis.qualityScore >= 52
            ? theme.recoveryMid
            : theme.recoveryHigh;

  const stages = analysis.latestStages;
  const stageTotal = stages
    ? stages.deepMin + stages.remMin + stages.lightMin + stages.awakeMin
    : 0;
  const hasWatchMetrics =
    (Boolean(stages) && stageTotal > 0) || heartRateMin !== undefined || heartRateAvg !== undefined;
  const showWatchSection = hasWatchMetrics || Boolean(connectedWatchName);

  return (
    <View style={{ gap: 12 }}>
      {/* Quality Hero Card */}
      <SurfaceCard style={s.heroCard}>
        <View style={s.rowBetween}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={s.kicker}>
              KVALITA SPÁNKU{analysis.sourceApp ? ` · ${analysis.sourceApp.toUpperCase()}` : ''}
            </Text>
            <Text style={[s.heroLabel, { color: scoreColor }]}>{analysis.qualityLabel}</Text>
            <Text style={s.muted}>
              Poslední noc:{' '}
              {analysis.lastNightHours !== null
                ? `${formatDecimal(analysis.lastNightHours, prefs.locale, 1)} h`
                : '—'}
              {' · '}cíl {formatDecimal(analysis.targetHours, prefs.locale, 1)} h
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
              {analysis.qualityScore !== null ? analysis.qualityScore : '—'}
            </Text>
            <Text style={s.scoreSub}>/ 100</Text>
          </View>
        </View>

        <View style={s.tileRow}>
          <View style={s.miniTile}>
            <Text style={s.miniLbl}>Průměr 7 dní</Text>
            <Text style={s.miniVal}>
              {analysis.avg7dHours !== null
                ? `${formatDecimal(analysis.avg7dHours, prefs.locale, 1)} h`
                : '—'}
            </Text>
          </View>
          <View style={s.miniTile}>
            <Text style={s.miniLbl}>Konzistence</Text>
            <Text style={s.miniVal}>
              {analysis.consistencyPct !== null ? `${analysis.consistencyPct} %` : '—'}
            </Text>
          </View>
          <View style={s.miniTile}>
            <Text style={s.miniLbl}>Dluh 7 dní</Text>
            <Text
              style={[
                s.miniVal,
                analysis.debtHours7d !== null && analysis.debtHours7d >= 3
                  ? { color: theme.warn }
                  : undefined,
              ]}
            >
              {analysis.debtHours7d !== null
                ? `${formatDecimal(analysis.debtHours7d, prefs.locale, 1)} h`
                : '—'}
            </Text>
          </View>
        </View>
      </SurfaceCard>

      {/* Algorithmic Recommended Bedtime */}
      <SurfaceCard style={s.card}>
        <View style={s.rowBetween}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <AppIcon name="bed" size={18} color={theme.rarity.epic} />
            <Text style={s.kicker}>DOPORUČENÝ ČAS ULEHNUTÍ</Text>
          </View>
          <Text style={s.muted}>budík ~{analysis.estimatedWakeTime}</Text>
        </View>
        <Text style={[s.bedtimeBig, { color: theme.text }]}>{analysis.recommendedBedtime}</Text>
        <Text style={s.muted}>{analysis.bedtimeReason}</Text>
      </SurfaceCard>

      {/* Watch Sleep Stages & Heart Rate (shown only when watch is connected / has data) */}
      {showWatchSection ? (
        <SurfaceCard style={s.card}>
          <View style={s.rowBetween}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <AppIcon name="watch" size={15} color={theme.accent} />
              <Text style={s.kicker}>
                {connectedWatchName ? `HODINKY · ${connectedWatchName.toUpperCase()}` : 'DATA Z HODINEK'}
              </Text>
            </View>
            {analysis.sourceApp ? <Text style={s.muted}>{analysis.sourceApp}</Text> : null}
          </View>
          {stages && stageTotal > 0 ? (
            <View style={{ gap: 9 }}>
              <View style={s.stageBar}>
                {stages.deepMin > 0 && (
                  <View style={{ flex: stages.deepMin, backgroundColor: '#6366F1' }} />
                )}
                {stages.remMin > 0 && (
                  <View style={{ flex: stages.remMin, backgroundColor: '#38BDF8' }} />
                )}
                {stages.lightMin > 0 && (
                  <View style={{ flex: stages.lightMin, backgroundColor: '#A78BFA' }} />
                )}
                {stages.awakeMin > 0 && (
                  <View style={{ flex: stages.awakeMin, backgroundColor: '#F59E0B' }} />
                )}
              </View>
              <View style={s.stageGrid}>
                {[
                  ['Hluboký', stages.deepMin, '#6366F1'],
                  ['REM', stages.remMin, '#38BDF8'],
                  ['Lehký', stages.lightMin, '#A78BFA'],
                  ['Bdění', stages.awakeMin, '#F59E0B'],
                ].map(([lbl, min, col]) => (
                  <View key={lbl as string} style={s.stageItem}>
                    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: col as string }} />
                    <Text style={s.muted}>{lbl as string}</Text>
                    <Text style={s.stageVal}>{fmtMins(min as number)}</Text>
                  </View>
                ))}
              </View>
            </View>
          ) : (
            <Text style={s.muted}>
              Hodinky jsou připojené — fáze spánku se zobrazí po synchronizaci z Health Connect.
            </Text>
          )}
          {(heartRateMin !== undefined || heartRateAvg !== undefined) && (
            <View style={s.tileRow}>
              <View style={s.miniTile}>
                <Text style={s.miniLbl}>Nejnižší tep</Text>
                <Text style={[s.miniVal, { color: theme.danger }]}>
                  {heartRateMin !== undefined ? `${heartRateMin} bpm` : '—'}
                </Text>
              </View>
              <View style={s.miniTile}>
                <Text style={s.miniLbl}>Průměrný tep</Text>
                <Text style={s.miniVal}>
                  {heartRateAvg !== undefined ? `${heartRateAvg} bpm` : '—'}
                </Text>
              </View>
            </View>
          )}
        </SurfaceCard>
      ) : null}

      {/* 7-Day Bar Chart */}
      <SurfaceCard style={s.card}>
        <Text style={s.kicker}>POSLEDNÍCH 7 DNÍ</Text>
        <View style={s.chartRow}>
          {analysis.days.map((d) => {
            const pct =
              d.hours !== null
                ? Math.min(100, Math.round((d.hours / Math.max(9.5, analysis.targetHours + 1)) * 100))
                : 0;
            const col =
              d.hours === null
                ? theme.surfaceSubtle
                : d.hours >= analysis.targetHours - 0.3
                  ? theme.recoveryFresh
                  : d.hours >= analysis.targetHours - 1.2
                    ? theme.info
                    : theme.warn;
            return (
              <View key={d.day} style={s.barCol}>
                <Text style={s.barTopVal}>
                  {d.hours !== null ? formatDecimal(d.hours, prefs.locale, 1) : '—'}
                </Text>
                <View style={s.barTrackV}>
                  <View style={[s.barFillV, { height: `${Math.max(d.hours !== null ? 8 : 0, pct)}%`, backgroundColor: col }]} />
                </View>
                <Text style={s.barDay}>{shortDayLabel(d.day)}</Text>
              </View>
            );
          })}
        </View>
      </SurfaceCard>

      {/* Concise Actionable Tips */}
      <SurfaceCard style={s.card}>
        <Text style={s.kicker}>DOPORUČENÍ</Text>
        {analysis.tips.map((tip, i) => (
          <Text key={i} style={s.tipTxt}>
            • {tip}
          </Text>
        ))}
      </SurfaceCard>

      <View style={{ flexDirection: 'row', gap: 9 }}>
        <SpringPressable style={[s.primBtn, { flex: 1.15 }]} onPress={onLogSleep}>
          <AppIcon name="plus" size={16} color={theme.onAccent} strokeWidth={2.5} />
          <Text style={s.primTxt}>Zapsat spánek</Text>
        </SpringPressable>
        {showWatchSection && (
          <SpringPressable
            disabled={syncing}
            style={[s.secBtn, { flex: 1 }, syncing && { opacity: 0.5 }]}
            onPress={onSyncWatch}
          >
            <AppIcon name="watch" size={16} color={theme.accent} />
            <Text style={s.secTxt}>{syncing ? 'Načítám…' : 'Sync hodinky'}</Text>
          </SpringPressable>
        )}
      </View>
    </View>
  );
}

export default function SleepModal({
  analysis,
  connectedWatchName,
  heartRateMin,
  heartRateAvg,
  onLogSleep,
  onSyncWatch,
  syncing = false,
  onClose,
}: {
  analysis: SleepAnalysis;
  connectedWatchName?: string;
  heartRateMin?: number;
  heartRateAvg?: number;
  onLogSleep: () => void;
  onSyncWatch: () => void;
  syncing?: boolean;
  onClose: () => void;
}): React.ReactElement {
  const { theme } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const blurRef = useRef<View | null>(null);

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
            <Text style={s.title}>Analýza spánku</Text>
            <View style={{ width: 64 }} />
          </View>

          <ScrollView contentContainerStyle={s.body} showsVerticalScrollIndicator={false}>
            <SleepOverviewPanel
              analysis={analysis}
              connectedWatchName={connectedWatchName}
              heartRateMin={heartRateMin}
              heartRateAvg={heartRateAvg}
              onLogSleep={onLogSleep}
              onSyncWatch={onSyncWatch}
              syncing={syncing}
            />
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
    heroCard: { padding: 16, gap: 14 },
    card: { padding: 15, gap: 10 },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    kicker: { color: theme.accent, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.8 },
    heroLabel: { fontSize: 22, fontWeight: '900' },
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
    tileRow: { flexDirection: 'row', gap: 8 },
    miniTile: {
      flex: 1,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
      borderRadius: 13,
      paddingVertical: 10,
      paddingHorizontal: 8,
      alignItems: 'center',
      gap: 2,
    },
    miniLbl: { color: theme.textMuted, fontSize: 10.5, fontWeight: '700' },
    miniVal: { color: theme.text, fontSize: 15, fontWeight: '900', fontVariant: ['tabular-nums'] },
    bedtimeBig: { fontSize: 38, fontWeight: '900', letterSpacing: -1, fontVariant: ['tabular-nums'] },
    stageBar: {
      height: 14,
      borderRadius: 7,
      flexDirection: 'row',
      overflow: 'hidden',
      backgroundColor: theme.surfaceSubtle,
    },
    stageGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    stageItem: { width: '47%', flexDirection: 'row', alignItems: 'center', gap: 6 },
    stageVal: { color: theme.text, fontSize: 12.5, fontWeight: '800', marginLeft: 'auto', fontVariant: ['tabular-nums'] },
    chartRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 118, paddingTop: 12 },
    barCol: { flex: 1, alignItems: 'center', gap: 4, height: '100%' },
    barTopVal: { color: theme.textMuted, fontSize: 10, fontWeight: '700', fontVariant: ['tabular-nums'] },
    barTrackV: {
      flex: 1,
      width: '72%',
      borderRadius: 7,
      backgroundColor: theme.surfaceSubtle,
      justifyContent: 'flex-end',
      overflow: 'hidden',
    },
    barFillV: { width: '100%', borderRadius: 7 },
    barDay: { color: theme.textMuted, fontSize: 11, fontWeight: '700' },
    tipTxt: { color: theme.text, fontSize: 13, lineHeight: 19 },
    primBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 48,
      borderRadius: 15,
      backgroundColor: theme.accent,
    },
    primTxt: { color: theme.onAccent, fontSize: 14, fontWeight: '900' },
    secBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 48,
      borderRadius: 15,
      backgroundColor: theme.modalCardBg,
      borderWidth: 1,
      borderColor: theme.border,
    },
    secTxt: { color: theme.text, fontSize: 13.5, fontWeight: '800' },
  });
