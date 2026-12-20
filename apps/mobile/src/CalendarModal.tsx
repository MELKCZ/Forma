import React, { useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BlurTargetView } from 'expo-blur';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Entry } from '@forma/domain';
import { computeGamification, RARITY_LABEL, type RarityTier } from '@forma/domain/gamification';
import { useApp } from './AppContext';
import { AppIcon, type IconName } from './icons';
import { BlurTargetProvider, SpringPressable, SurfaceCard } from './Motion';
import ThemeBackdrop from './ThemeBackdrop';
import type { AppTheme } from './theme';

const WEEKDAYS_CZ = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];
const MONTHS_CZ = [
  'Leden', 'Únor', 'Březen', 'Duben', 'Květen', 'Červen',
  'Červenec', 'Srpen', 'Září', 'Říjen', 'Listopad', 'Prosinec',
];

function rarityColor(tier: RarityTier, theme: AppTheme): string {
  switch (tier) {
    case 'mythic': return theme.rarity.mythic;
    case 'legendary': return theme.rarity.legendary;
    case 'epic': return theme.rarity.epic;
    case 'rare': return theme.rarity.rare;
    case 'common': return theme.rarity.common;
    default: return 'transparent';
  }
}

function rarityIcon(tier: RarityTier): IconName {
  if (tier === 'mythic' || tier === 'legendary') return 'crown';
  if (tier === 'epic') return 'trophy';
  if (tier === 'rare') return 'shield';
  return 'star';
}

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

export default function CalendarModal({
  all,
  selectedDay,
  today,
  onPickDay,
  onClose,
}: {
  all: readonly Entry[];
  selectedDay: string;
  today: string;
  onPickDay: (iso: string | undefined) => void;
  onClose: () => void;
}) {
  const { prefs, theme } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const blurRef = useRef<View | null>(null);

  const initParts = selectedDay.split('-').map(Number);
  const [year, setYear] = useState(initParts[0] || Number(today.slice(0, 4)));
  const [month, setMonth] = useState((initParts[1] || Number(today.slice(5, 7))) - 1);
  const [focusDay, setFocusDay] = useState(selectedDay);

  const gami = useMemo(() => computeGamification(all, today), [all, today]);
  const focusInfo = gami.byDay[focusDay];

  const cells = useMemo(() => {
    const first = new Date(year, month, 1);
    const startOffset = (first.getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const out: ({ iso: string; dayNum: number } | null)[] = [];
    for (let i = 0; i < startOffset; i++) out.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      out.push({ iso: `${year}-${pad2(month + 1)}-${pad2(d)}`, dayNum: d });
    }
    while (out.length % 7 !== 0) out.push(null);
    return out;
  }, [year, month]);

  const shiftMonth = (delta: number) => {
    const dt = new Date(year, month + delta, 1);
    setYear(dt.getFullYear());
    setMonth(dt.getMonth());
  };

  const focusColor = focusInfo ? rarityColor(focusInfo.rarity, theme) : theme.border;

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <BlurTargetProvider value={blurRef}>
        <SafeAreaView style={s.root} edges={['top', 'bottom']}>
          <BlurTargetView ref={blurRef} style={StyleSheet.absoluteFill} pointerEvents="none">
            <ThemeBackdrop />
          </BlurTargetView>
          <View style={s.header}>
            <Text style={s.title}>Kalendář dnů</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <SpringPressable
                onPress={() => {
                  onPickDay(undefined);
                  onClose();
                }}
                style={s.todayBtn}
              >
                <Text style={s.todayTxt}>Dnešek</Text>
              </SpringPressable>
              <Pressable onPress={onClose} style={s.closeBtn}>
                <AppIcon name="close" size={20} color={theme.text} />
              </Pressable>
            </View>
          </View>

          <ScrollView contentContainerStyle={s.body}>
            <SurfaceCard style={s.card}>
            <View style={s.monthRow}>
              <Pressable onPress={() => shiftMonth(-1)} style={s.arrowBtn}>
                <AppIcon name="chevronLeft" size={20} color={theme.text} />
              </Pressable>
              <Text style={s.monthTitle}>{MONTHS_CZ[month]} {year}</Text>
              <Pressable onPress={() => shiftMonth(1)} style={s.arrowBtn}>
                <AppIcon name="chevronRight" size={20} color={theme.text} />
              </Pressable>
            </View>

            <View style={s.weekRow}>
              {WEEKDAYS_CZ.map((w) => (
                <Text key={w} style={s.weekLbl}>{w}</Text>
              ))}
            </View>

            <View style={s.grid}>
              {cells.map((cell, idx) => {
                if (!cell) return <View key={`empty-${idx}`} style={s.cellSlot} />;
                const info = gami.byDay[cell.iso];
                const isSelected = cell.iso === focusDay;
                const isToday = cell.iso === today;
                const isFuture = cell.iso > today;
                const rCol =
                  prefs.visibility.gamification && info && info.rarity !== 'none'
                    ? rarityColor(info.rarity, theme)
                    : info && info.rarity !== 'none'
                      ? theme.accent
                      : 'transparent';

                return (
                  <Pressable
                    key={cell.iso}
                    disabled={isFuture}
                    onPress={() => setFocusDay(cell.iso)}
                    style={[
                      s.cellSlot,
                      s.dayCell,
                      rCol !== 'transparent' && { borderColor: rCol + 'AA', backgroundColor: rCol + '1F' },
                      isToday && { borderWidth: 2, borderColor: theme.text },
                      isSelected && { backgroundColor: theme.accent, borderColor: theme.accent },
                      isFuture && { opacity: 0.3 },
                    ]}
                  >
                    <Text style={[s.dayNum, isSelected && { color: theme.onAccent, fontWeight: '900' }]}>
                      {cell.dayNum}
                    </Text>
                    {info && info.rarity !== 'none' && (
                      <View style={[s.dot, { backgroundColor: isSelected ? theme.onAccent : rCol }]} />
                    )}
                  </Pressable>
                );
              })}
            </View>

            {prefs.visibility.gamification && (
              <View style={s.legend}>
                {(['common', 'rare', 'epic', 'legendary', 'mythic'] as const).map((key) => (
                  <View key={key} style={s.legItem}>
                    <View style={[s.dot, { backgroundColor: theme.rarity[key] }]} />
                    <Text style={s.legTxt}>{RARITY_LABEL[key]}</Text>
                  </View>
                ))}
              </View>
            )}
            </SurfaceCard>

          <SurfaceCard style={[s.card, focusInfo && focusInfo.rarity !== 'none' && { borderColor: focusColor + '88' }]}>
            <View style={s.rowBetween}>
              <View style={{ gap: 2 }}>
                <Text style={s.kicker}>DETAIL DNE</Text>
                <Text style={s.monthTitle}>{focusDay}</Text>
              </View>
              {prefs.visibility.gamification && focusInfo && focusInfo.rarity !== 'none' && (
                <View style={[s.rarityBadge, { backgroundColor: focusColor + '22', borderColor: focusColor }]}>
                  <AppIcon name={rarityIcon(focusInfo.rarity)} size={14} color={focusColor} filled />
                  <Text style={[s.rarityTxt, { color: focusColor }]}>{focusInfo.rarityLabel}</Text>
                </View>
              )}
            </View>

            {focusInfo && focusInfo.rarity !== 'none' ? (
              <>
                <View style={s.statsRow}>
                  <View style={s.statBox}>
                    <Text style={[s.statVal, { color: focusColor }]}>{focusInfo.score}/100</Text>
                    <Text style={s.statLbl}>Rating dne</Text>
                  </View>
                  {prefs.visibility.gamification && (
                    <View style={s.statBox}>
                      <Text style={[s.statVal, { color: theme.accent }]}>+{focusInfo.xp} XP</Text>
                      <Text style={s.statLbl}>Zkušenosti</Text>
                    </View>
                  )}
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {focusInfo.highlights.map((h) => (
                    <View key={h} style={s.hlChip}>
                      <AppIcon name="check" size={12} color={theme.accent} strokeWidth={2.5} />
                      <Text style={s.hlTxt}>{h}</Text>
                    </View>
                  ))}
                </View>
              </>
            ) : (
              <Text style={s.muted}>Pro tento den zatím nejsou žádné záznamy.</Text>
            )}

            <SpringPressable
              onPress={() => {
                onPickDay(focusDay === today ? undefined : focusDay);
                onClose();
              }}
              style={s.openBtn}
            >
              <Text style={s.openTxt}>Otevřít tento den</Text>
            </SpringPressable>
          </SurfaceCard>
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
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.useBlur ? 'rgba(10,14,20,0.45)' : theme.bg,
    },
    title: { color: theme.text, fontSize: 20, fontWeight: '900' },
    todayBtn: {
      backgroundColor: theme.accentSoft,
      borderWidth: 1,
      borderColor: theme.accentBorder,
      borderRadius: 10,
      paddingHorizontal: 12,
      justifyContent: 'center',
      minHeight: 38,
    },
    todayTxt: { color: theme.accent, fontSize: 13, fontWeight: '800' },
    closeBtn: {
      width: 38,
      height: 38,
      borderRadius: 10,
      backgroundColor: theme.card,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: theme.border,
    },
    body: { padding: 16, gap: 14 },
    card: {
      padding: 14,
      gap: 12,
    },
    rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
    monthRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    monthTitle: { color: theme.text, fontSize: 17, fontWeight: '800' },
    arrowBtn: {
      width: 38,
      height: 38,
      borderRadius: 11,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    weekRow: { flexDirection: 'row' },
    weekLbl: { flex: 1, textAlign: 'center', color: theme.textMuted, fontSize: 12, fontWeight: '700' },
    grid: { flexDirection: 'row', flexWrap: 'wrap' },
    cellSlot: { width: '14.285%', aspectRatio: 1, padding: 2.5 },
    dayCell: {
      flex: 1,
      borderRadius: 11,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
      backgroundColor: theme.surfaceSubtle,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
    },
    dayNum: { color: theme.text, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
    dot: { width: 6, height: 6, borderRadius: 3 },
    legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center', paddingTop: 4 },
    legItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    legTxt: { color: theme.textMuted, fontSize: 11, fontWeight: '600' },
    kicker: { color: theme.accent, fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8 },
    rarityBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      borderWidth: 1,
      borderRadius: 99,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    rarityTxt: { fontSize: 12, fontWeight: '800' },
    statsRow: { flexDirection: 'row', gap: 10 },
    statBox: {
      flex: 1,
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
      paddingVertical: 10,
      alignItems: 'center',
    },
    statVal: { fontSize: 18, fontWeight: '900', fontVariant: ['tabular-nums'] },
    statLbl: { color: theme.textMuted, fontSize: 11.5 },
    hlChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: theme.accentSoft,
      borderRadius: 8,
      paddingHorizontal: 8,
      paddingVertical: 4,
    },
    hlTxt: { color: theme.text, fontSize: 12, fontWeight: '600' },
    muted: { color: theme.textMuted, fontSize: 13 },
    openBtn: {
      backgroundColor: theme.accent,
      borderRadius: 13,
      paddingVertical: 13,
      alignItems: 'center',
    },
    openTxt: { color: theme.onAccent, fontSize: 14.5, fontWeight: '900' },
  });
