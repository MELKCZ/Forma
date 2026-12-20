import React, { useMemo } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Entry } from '@forma/domain';
import type { DailyCoaching } from '@forma/domain/autoPlanner';
import { computeGamification } from '@forma/domain/gamification';
import { shiftDay } from '@forma/domain/journal';
import { INGS, type IngId } from '@forma/domain/recipes';
import type { RecoveryReport } from '@forma/domain/recovery';
import { useApp } from './AppContext';
import { FoodThumb } from './FoodIllustration';
import { AppIcon } from './icons';
import type { AppTheme } from './theme';

export default function CoachModal({
  all,
  day,
  coaching,
  recovery,
  onClose,
  onNavigate,
}: {
  all: readonly Entry[];
  day: string;
  coaching: DailyCoaching;
  recovery: RecoveryReport;
  onClose: () => void;
  onNavigate: (tab: number, foodSub?: number) => void;
}) {
  const { theme, profile, diet, targets } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);

  const gami = useMemo(() => computeGamification(all, day), [all, day]);

  const weekStats = useMemo(() => {
    const days = new Set(Array.from({ length: 7 }, (_, i) => shiftDay(day, -i)));
    let workouts = 0;
    let sleepSum = 0;
    let sleepCnt = 0;
    const proteinByDay = new Map<string, number>();

    for (const e of all) {
      if (!days.has(e.day)) continue;
      if (e.kind === 'workout' && e.ended) workouts++;
      if (e.kind === 'sleep' && typeof e.value === 'number') {
        sleepSum += e.value;
        sleepCnt++;
      }
      if (e.kind === 'food' && typeof e.protein === 'number' && typeof e.qty === 'number') {
        proteinByDay.set(e.day, (proteinByDay.get(e.day) ?? 0) + (e.protein * e.qty) / 100);
      }
    }
    const avgProt = proteinByDay.size
      ? Math.round(Array.from(proteinByDay.values()).reduce((a, b) => a + b, 0) / proteinByDay.size)
      : null;
    const avgSleep = sleepCnt ? Math.round((sleepSum / sleepCnt) * 10) / 10 : null;
    return { workouts, avgProt, avgSleep };
  }, [all, day]);

  const tuningItems = useMemo(() => {
    const list: { title: string; detail: string; color: string }[] = [];
    if (weekStats.workouts < profile.trainingDaysPerWeek) {
      list.push({
        title: `Tréninky tento týden: ${weekStats.workouts} / ${profile.trainingDaysPerWeek}`,
        detail: `Zkus doplnit ještě ${profile.trainingDaysPerWeek - weekStats.workouts} trénink(y) podle tvého splitu.`,
        color: theme.gymAccent,
      });
    } else {
      list.push({
        title: 'Tréninkový cíl týdne splněn',
        detail: `Máš ${weekStats.workouts} dokončených tréninků za posledních 7 dní.`,
        color: theme.foodAccent,
      });
    }
    if (weekStats.avgProt !== null && weekStats.avgProt < targets.proteinG * 0.85) {
      list.push({
        title: `Průměr bílkovin (${weekStats.avgProt} g / cíl ${targets.proteinG} g)`,
        detail: 'Přidej porci masa, vajec, lososa nebo tvarohu k hlavnímu jídlu.',
        color: theme.protein,
      });
    }
    if (weekStats.avgSleep !== null && weekStats.avgSleep < profile.sleepHoursGoal - 0.5) {
      list.push({
        title: `Spánek (${weekStats.avgSleep} h / cíl ${profile.sleepHoursGoal} h)`,
        detail: 'Delší spánek výrazně zrychlí svalovou regeneraci a denní energii.',
        color: theme.rarity.epic,
      });
    }
    list.push({
      title: coaching.nutrientHint.title,
      detail: coaching.nutrientHint.detail,
      color: theme.recipeAccent,
    });
    return list;
  }, [weekStats, profile, targets, coaching, theme]);

  const favNames = profile.favoriteIngIds
    .map((id: IngId) => INGS[id]?.name)
    .filter((x): x is string => Boolean(x));

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.root} edges={['top', 'bottom']}>
        <View style={s.header}>
          <Pressable onPress={onClose} style={s.backBtn}>
            <AppIcon name="chevronLeft" size={20} color={theme.accent} />
            <Text style={s.backTxt}>Zpět</Text>
          </Pressable>
          <Text style={s.title}>Chytrý průvodce</Text>
          <View style={{ width: 64 }} />
        </View>

        <ScrollView contentContainerStyle={s.body}>
          <View style={s.card}>
            <View style={s.rowBetween}>
              <Text style={s.kicker}>POKROK ZA 7 DNÍ</Text>
              <Text style={[s.badge, { color: theme.accent }]}>Level {gami.level} · Série {gami.currentStreak} d.</Text>
            </View>
            <View style={s.grid3}>
              <View style={s.tile}>
                <AppIcon name="dumbbell" size={16} color={theme.gymAccent} />
                <Text style={s.tileVal}>{weekStats.workouts}/{profile.trainingDaysPerWeek}</Text>
                <Text style={s.tileLbl}>Tréninky</Text>
              </View>
              <View style={s.tile}>
                <AppIcon name="zap" size={16} color={theme.recoveryFresh} />
                <Text style={s.tileVal}>{recovery.avgPct} %</Text>
                <Text style={s.tileLbl}>Regenerace</Text>
              </View>
              <View style={s.tile}>
                <AppIcon name="protein" size={16} color={theme.protein} />
                <Text style={s.tileVal}>{weekStats.avgProt ?? '—'} g</Text>
                <Text style={s.tileLbl}>Bílkoviny/d</Text>
              </View>
            </View>
          </View>

          <View style={s.card}>
            <Text style={[s.kicker, { color: theme.recipeAccent }]}>CO TEĎ VYLADIT</Text>
            {tuningItems.map((item, i) => (
              <View key={i} style={s.tuneRow}>
                <View style={[s.dot, { backgroundColor: item.color }]} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.rowTitle}>{item.title}</Text>
                  <Text style={s.muted}>{item.detail}</Text>
                </View>
              </View>
            ))}
          </View>

          {coaching.mealSuggestion && (
            <View style={s.card}>
              <Text style={[s.kicker, { color: theme.foodAccent }]}>DOPORUČENÉ DALŠÍ JÍDLO</Text>
              <Pressable
                onPress={() => {
                  onClose();
                  onNavigate(1, 2);
                }}
                style={s.mealRow}
              >
                <FoodThumb
                  image={coaching.mealSuggestion.recipe.image}
                  category={coaching.mealSuggestion.recipe.category}
                  size={56}
                />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.rowTitle}>{coaching.mealSuggestion.recipe.name}</Text>
                  <Text style={s.muted}>{coaching.mealSuggestion.reason}</Text>
                  <Text style={[s.muted, { color: theme.foodAccent, fontWeight: '800' }]}>
                    {coaching.mealSuggestion.kcal} kcal · {coaching.mealSuggestion.protein} g bílkovin
                  </Text>
                </View>
                <AppIcon name="chevronRight" size={16} color={theme.textDim} />
              </Pressable>
            </View>
          )}

          <View style={s.card}>
            <Text style={[s.kicker, { color: theme.gymAccent }]}>DNEŠNÍ TRÉNINKOVÝ FOKUS</Text>
            <Text style={s.rowTitle}>{coaching.workoutSuggestion.headline}</Text>
            <Text style={s.muted}>{coaching.workoutSuggestion.detail}</Text>
            <Pressable
              onPress={() => {
                onClose();
                onNavigate(2);
              }}
              style={s.actionBtn}
            >
              <AppIcon name="dumbbell" size={15} color={theme.onAccent} />
              <Text style={s.actionTxt}>Otevřít trénink</Text>
            </Pressable>
          </View>

          <View style={s.card}>
            <Text style={s.kicker}>NAUČENÝ PROFIL ALGORITMU</Text>
            <Text style={s.muted}>
              Dieta: {diet.name.cs} · Cíl dne: {targets.kcal} kcal · B {targets.proteinG} g / S {targets.carbsG} g / T {targets.fatG} g
            </Text>
            {targets.ageBracketLabel ? <Text style={s.muted}>{targets.ageBracketLabel}</Text> : null}
            {favNames.length > 0 && (
              <Text style={s.muted}>Preferované suroviny: {favNames.join(', ')}</Text>
            )}
          </View>
        </ScrollView>
      </SafeAreaView>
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
    },
    backBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, minWidth: 64, minHeight: 40 },
    backTxt: { color: theme.accent, fontSize: 14, fontWeight: '700' },
    title: { color: theme.text, fontSize: 18, fontWeight: '900' },
    body: { padding: 16, gap: 13, paddingBottom: 30 },
    card: {
      backgroundColor: theme.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 15,
      gap: 10,
    },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    kicker: { color: theme.accent, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.9 },
    badge: { fontSize: 12, fontWeight: '800' },
    grid3: { flexDirection: 'row', gap: 8 },
    tile: {
      flex: 1,
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
      paddingVertical: 11,
      alignItems: 'center',
      gap: 4,
    },
    tileVal: { color: theme.text, fontSize: 16, fontWeight: '900', fontVariant: ['tabular-nums'] },
    tileLbl: { color: theme.textMuted, fontSize: 11, fontWeight: '600' },
    tuneRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
    dot: { width: 9, height: 9, borderRadius: 5, marginTop: 5 },
    rowTitle: { color: theme.text, fontSize: 14.5, fontWeight: '800' },
    muted: { color: theme.textMuted, fontSize: 12.5, lineHeight: 18 },
    mealRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 14,
      padding: 10,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
    },
    actionBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: theme.gymAccent,
      borderRadius: 13,
      minHeight: 46,
      marginTop: 2,
    },
    actionTxt: { color: theme.onAccent, fontSize: 14, fontWeight: '900' },
  });
