import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { Entry, ScreenProps } from '@forma/domain';
import { getDailyCoaching } from '@forma/domain/autoPlanner';
import { computeGamification, levelRankTitle } from '@forma/domain/gamification';
import { summary } from '@forma/domain/journal';
import {
  DEFAULT_HOME_WIDGETS,
  energyUnitLabel,
  formatDecimal,
  formatEnergyValue,
  formatLength,
  formatWeight,
  HOME_WIDGET_IDS,
  type HomeWidgetId,
} from '@forma/domain/preferences';
import {
  calcPantryMatch,
  calcRecipeMetrics,
  INGS,
  RECIPES,
  recipeDietFitScore,
  recipeMatchesExclusions,
  type IngId,
} from '@forma/domain/recipes';
import { calcMuscleRecovery } from '@forma/domain/recovery';
import { analyzeSleep } from '@forma/domain/sleep';
import { analyzeSteps } from '@forma/domain/steps';
import AiAssistantModal from './AiAssistantModal';
import { useApp } from './AppContext';
import { appAlert } from './DialogContext';
import { exercises } from './exercises';
import { FoodThumb } from './FoodIllustration';
import {
  openHealthConnectApp,
  type WearableDevice,
} from './healthConnect';
import { AppIcon, type IconName } from './icons';
import {
  AnimatedScene,
  hexToRgba,
  LiquidGlassSheen,
  LiquidSegmentControl,
  SpringPressable,
  SurfaceCard,
} from './Motion';
import { MacroPieChart } from './NutritionWidgets';
import SleepModal from './SleepModal';
import StepsModal from './StepsModal';
import type { AppTheme } from './theme';

const watchKeyOf = (d: WearableDevice) => `${d.name}|${d.addressTail}`;

type HomeSub = 'overview' | 'watch' | 'guide' | 'metrics';

const WIDGET_META: Record<HomeWidgetId, { title: string; sub: string; icon: IconName }> = {
  workout: { title: 'Trénink', sub: 'Rychlý start / aktivní relace', icon: 'dumbbell' },
  nutrition: { title: 'Energie & Makra', sub: 'Graf, bílkoviny, skener', icon: 'flame' },
  watch: { title: 'Hodinky', sub: 'Kroky, tep, baterie, aktivita', icon: 'watch' },
  sleep: { title: 'Spánek', sub: 'Kvalita a čas ulehnutí', icon: 'bed' },
  ai: { title: 'AI Asistent', sub: 'Rychlá rada podle dne', icon: 'sparkles' },
  guide: { title: 'Doporučené jídlo', sub: 'Návrh podle cíle a spíže', icon: 'utensils' },
  plan: { title: 'Tréninkový fokus', sub: 'Čerstvé partie z regenerace', icon: 'activity' },
  streak: { title: 'Rank & Série', sub: 'Level, XP a denní série', icon: 'trophy' },
};

const latestOf = (entries: Entry[], kind: Entry['kind']) =>
  entries.reduce<Entry | undefined>(
    (b, e) => (e.kind === kind && (!b || e.updated >= b.updated) ? e : b),
    undefined,
  );

function parseStock(raw?: string): Partial<Record<IngId, number>> {
  if (!raw) return {};
  try {
    const obj = JSON.parse(raw) as { stock?: Record<string, unknown> };
    const out: Partial<Record<IngId, number>> = {};
    if (obj?.stock && typeof obj.stock === 'object') {
      for (const [k, v] of Object.entries(obj.stock)) {
        if (k in INGS && typeof v === 'number' && v > 0) out[k as IngId] = Math.round(v);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export default function Today(
  props: ScreenProps & {
    go: (tab: number, foodSub?: number) => void;
    openScan: () => void;
    openWorkout?: () => void;
  },
) {
  const {
    prefs,
    theme,
    profile,
    diet,
    targets,
    updatePrefs,
    wearables,
    watchSnap,
    watchBusy,
    connectedWatchName,
    connectWatchBluetooth,
    syncWatchNow,
    t,
  } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const [sub, setSub] = useState<HomeSub>('overview');
  const [viewMode, setViewMode] = useState<'eaten' | 'remaining'>('eaten');
  const [aiOpen, setAiOpen] = useState(false);
  const [sleepOpen, setSleepOpen] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<{ key: string; currentName: string; defaultName: string } | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Widget customization modal
  const [editingWidget, setEditingWidget] = useState<HomeWidgetId | null>(null);
  const [addWidgetOpen, setAddWidgetOpen] = useState(false);

  const handleConnectBluetooth = () => connectWatchBluetooth();
  const handleSyncHealth = () => syncWatchNow(props.save);

  const widgetOrder: HomeWidgetId[] =
    prefs.homeWidgets && prefs.homeWidgets.length > 0
      ? prefs.homeWidgets
      : DEFAULT_HOME_WIDGETS;

  const setWidgets = (next: HomeWidgetId[]) => {
    void updatePrefs((prev) => ({
      ...prev,
      homeWidgets: next.length > 0 ? next : [...DEFAULT_HOME_WIDGETS],
    }));
  };

  const active =
    props.entries.find((e) => e.kind === 'workout' && e.ended === undefined) ??
    props.all.find((e) => e.kind === 'workout' && e.ended === undefined);
  const activeSets = active
    ? props.all.filter((e) => e.kind === 'set' && e.session === active.id).length
    : 0;

  const p = summary(props.entries, 'protein');
  const c = summary(props.entries, 'carbs');
  const f = summary(props.entries, 'fat');
  const kcal = summary(props.entries, 'kcal');

  const pantryPlanner = useMemo(
    () => props.all.find((e) => e.kind === 'planner' && e.name === 'Spíž v1'),
    [props.all],
  );
  const stock = useMemo(() => parseStock(pantryPlanner?.settings), [pantryPlanner?.settings]);
  const recovery = useMemo(() => calcMuscleRecovery(props.all, Date.now(), exercises), [props.all]);
  const coaching = useMemo(
    () =>
      getDailyCoaching(profile, targets, props.entries, recovery.muscles, RECIPES, stock, {
        calcMetrics: calcRecipeMetrics,
        calcPantry: calcPantryMatch,
        calcDietFit: recipeDietFitScore,
        matchesExclusions: recipeMatchesExclusions,
      }),
    [profile, targets, props.entries, recovery.muscles, stock],
  );

  const todayWorkoutsCount = useMemo(
    () => props.entries.filter((e) => e.kind === 'workout' && e.ended).length,
    [props.entries],
  );
  const todaySetsCount = useMemo(
    () => props.entries.filter((e) => e.kind === 'set' && e.setType !== 'warmup').length,
    [props.entries],
  );
  const sleepAnalysis = useMemo(
    () =>
      analyzeSleep({
        entries: props.all,
        watchSessions: watchSnap?.sleepSessions,
        profile,
        todayWorkouts: todayWorkoutsCount,
        todaySets: todaySetsCount,
        today: props.day,
      }),
    [props.all, watchSnap?.sleepSessions, profile, todayWorkoutsCount, todaySetsCount, props.day],
  );

  const stepsAnalysis = useMemo(
    () =>
      analyzeSteps({
        history: watchSnap?.stepsHistory,
        todaySteps: watchSnap?.stepsToday,
        goal: prefs.stepGoal ?? 10000,
        today: props.day,
      }),
    [watchSnap?.stepsHistory, watchSnap?.stepsToday, prefs.stepGoal, props.day],
  );

  const gami = useMemo(() => computeGamification(props.all, props.day), [props.all, props.day]);

  const kcalPct = Math.min(100, Math.round(((kcal.value ?? 0) / Math.max(1, targets.kcal)) * 100));
  const kcalDisplay =
    viewMode === 'remaining'
      ? Math.max(0, targets.kcal - (kcal.value ?? 0))
      : kcal.value;

  const macroRows = [
    { key: 'p', icon: 'protein' as IconName, label: t('protein'), val: p.value ?? 0, target: targets.proteinG, color: theme.protein },
    { key: 'c', icon: 'carbs' as IconName, label: t('carbs'), val: c.value ?? 0, target: targets.carbsG, color: theme.carbs },
    { key: 'f', icon: 'fat' as IconName, label: t('fat'), val: f.value ?? 0, target: targets.fatG, color: theme.fat },
  ];

  const getWatchDisplayName = (d: WearableDevice) => {
    const k = watchKeyOf(d);
    return prefs.watchAliases?.[k] ?? d.name;
  };

  const primaryWatch =
    (prefs.selectedWatchKey
      ? wearables.devices.find((d) => watchKeyOf(d) === prefs.selectedWatchKey)
      : undefined) ??
    wearables.devices.find((d) => d.connected) ??
    wearables.devices[0] ??
    null;

  const selectWatch = (d: WearableDevice) => {
    const key = watchKeyOf(d);
    void updatePrefs((prev) => ({ ...prev, selectedWatchKey: key }));
  };

  const saveWatchRename = () => {
    if (!renameTarget) return;
    const clean = renameDraft.trim().slice(0, 48);
    void updatePrefs((prev) => {
      const nextAliases = { ...(prev.watchAliases ?? {}) };
      if (!clean || clean === renameTarget.defaultName) {
        delete nextAliases[renameTarget.key];
      } else {
        nextAliases[renameTarget.key] = clean;
      }
      return { ...prev, watchAliases: nextAliases };
    });
    setRenameTarget(null);
  };

  const changeStepGoal = (nextGoal: number) => {
    void updatePrefs((prev) => ({ ...prev, stepGoal: nextGoal }));
  };

  const workouts7d = useMemo(() => {
    const cutoff = Date.now() - 7 * 86400000;
    return props.all.filter((e) => e.kind === 'workout' && e.ended && e.ended >= cutoff).length;
  }, [props.all]);

  const unusedWidgets = HOME_WIDGET_IDS.filter((id) => !widgetOrder.includes(id));

  const renderWidget = (id: HomeWidgetId) => {
    const onLong = () => setEditingWidget(id);
    switch (id) {
      case 'workout':
        return (
          <Pressable
            key={id}
            onPress={() => (active && props.openWorkout ? props.openWorkout() : props.go(2))}
            onLongPress={onLong}
            delayLongPress={360}
          >
            <SurfaceCard style={s.heroBar}>
              <View style={[s.heroIconBox, { backgroundColor: theme.accentSoft }]}>
                <AppIcon name="dumbbell" size={20} color={theme.accent} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.heroKicker}>
                  {active ? `PROBÍHÁ · ${activeSets} SÉRIÍ` : 'TRÉNINK'}
                </Text>
                <Text style={s.heroTitle} numberOfLines={1}>
                  {active ? active.name : 'Začít trénink'}
                </Text>
              </View>
              <View style={[s.heroGoBtn, { backgroundColor: theme.accent }]}>
                <Text style={{ color: theme.onAccent, fontSize: 12.5, fontWeight: '900' }}>
                  {active ? 'Otevřít' : 'Start'}
                </Text>
              </View>
            </SurfaceCard>
          </Pressable>
        );

      case 'nutrition':
        return (
          <Pressable key={id} onLongPress={onLong} delayLongPress={360}>
            <SurfaceCard style={s.mainCard}>
              <View style={s.rowBetween}>
                <Pressable
                  onPress={() => setViewMode((m) => (m === 'eaten' ? 'remaining' : 'eaten'))}
                  style={s.modeToggle}
                >
                  <Text style={s.modeTxt}>
                    {viewMode === 'eaten' ? 'SNĚDENO' : 'ZBÝVÁ'}
                  </Text>
                  <AppIcon name="refresh" size={11} color={theme.textMuted} />
                </Pressable>
                <View style={[s.dietTag, { borderColor: diet.accent + '66', backgroundColor: diet.accent + '1C' }]}>
                  <Text style={{ color: diet.accent, fontSize: 10.5, fontWeight: '800' }} numberOfLines={1}>
                    {diet.shortName[prefs.locale]}
                  </Text>
                </View>
              </View>

              <View style={s.pieRow}>
                <MacroPieChart
                  size="md"
                  proteinG={p.value ?? 0}
                  carbsG={c.value ?? 0}
                  fatG={f.value ?? 0}
                  centerValue={formatEnergyValue(kcalDisplay, prefs.units, prefs.locale)}
                  centerLabel={`${kcalPct} % cíle`}
                  showEmptyIcon
                />
                <View style={s.pieLegend}>
                  {macroRows.map((row) => {
                    const pct = Math.min(100, Math.round((row.val / Math.max(1, row.target)) * 100));
                    const shown = viewMode === 'remaining' ? Math.max(0, row.target - row.val) : row.val;
                    return (
                      <View key={row.key} style={{ gap: 3 }}>
                        <View style={s.rowBetween}>
                          <View style={s.rowCenter}>
                            <AppIcon name={row.icon} size={12} color={row.color} />
                            <Text style={s.legendLabel} numberOfLines={1}>{row.label}</Text>
                          </View>
                          <Text style={s.legendVal} numberOfLines={1}>
                            {formatDecimal(shown, prefs.locale, 0)}
                            <Text style={s.legendTarget}>/{row.target}g</Text>
                          </Text>
                        </View>
                        <View style={s.barTrack}>
                          <View style={[s.barFill, { width: `${pct}%`, backgroundColor: row.color }]} />
                        </View>
                      </View>
                    );
                  })}
                </View>
              </View>

              <View style={s.actionRow}>
                <Pressable style={[s.primaryBtn, { flex: 1.25, minHeight: 42 }]} onPress={() => props.add('food')}>
                  <AppIcon name="plus" size={16} color={theme.onAccent} strokeWidth={2.5} />
                  <Text style={s.primaryTxt}>Přidat jídlo</Text>
                </Pressable>
                <Pressable style={[s.secondaryBtn, { flex: 1, minHeight: 42 }]} onPress={props.openScan}>
                  <AppIcon name="scan" size={16} color={theme.accent} />
                  <Text style={s.secondaryTxt}>Skenovat</Text>
                </Pressable>
              </View>
            </SurfaceCard>
          </Pressable>
        );

      case 'watch':
        return (
          <Pressable key={id} onPress={() => setSub('watch')} onLongPress={onLong} delayLongPress={360}>
            <SurfaceCard style={s.widgetCard}>
              <View style={s.rowBetween}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }}>
                  <View style={[s.miniIcon, { backgroundColor: hexToRgba(theme.info, 0.16) }]}>
                    <AppIcon name="watch" size={15} color={theme.info} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.widgetTitle} numberOfLines={1}>
                      {primaryWatch ? getWatchDisplayName(primaryWatch) : watchSnap?.sourceApp ?? 'Hodinky'}
                    </Text>
                    <Text style={s.widgetSub} numberOfLines={1}>
                      {primaryWatch
                        ? `${primaryWatch.brand} · ${primaryWatch.connected ? 'Připojeno' : 'Spárováno'}`
                        : watchSnap?.available
                          ? 'Auto-sync aktivní'
                          : 'Klepni pro připojení'}
                    </Text>
                  </View>
                </View>
                {primaryWatch?.batteryPct != null ? (
                  <View style={s.batPill}>
                    <AppIcon name="battery" size={12} color={theme.recoveryFresh} />
                    <Text style={[s.batTxt, { color: theme.recoveryFresh }]}>
                      {primaryWatch.batteryPct} %
                    </Text>
                  </View>
                ) : (
                  <AppIcon name="chevronRight" size={15} color={theme.textMuted} />
                )}
              </View>
              <View style={s.statStrip3}>
                <Pressable
                  style={s.stripCell}
                  onPress={(ev) => {
                    ev.stopPropagation();
                    setStepsOpen(true);
                  }}
                >
                  <AppIcon name="footprints" size={13} color={theme.recoveryFresh} />
                  <Text style={s.stripVal} numberOfLines={1}>
                    {stepsAnalysis.todaySteps !== null
                      ? stepsAnalysis.todaySteps.toLocaleString('cs-CZ')
                      : '—'}
                  </Text>
                  <Text style={s.stripLbl}>Kroky</Text>
                </Pressable>
                <Pressable
                  style={s.stripCell}
                  onPress={(ev) => {
                    ev.stopPropagation();
                    setSub('watch');
                  }}
                >
                  <AppIcon name="heart" size={13} color={theme.danger} />
                  <Text style={s.stripVal} numberOfLines={1}>
                    {watchSnap?.heartRateLatest !== undefined
                      ? `${watchSnap.heartRateLatest} bpm`
                      : watchSnap?.heartRateAvg !== undefined
                        ? `${watchSnap.heartRateAvg} bpm`
                        : '—'}
                  </Text>
                  <Text style={s.stripLbl}>Tep</Text>
                </Pressable>
                <Pressable
                  style={s.stripCell}
                  onPress={(ev) => {
                    ev.stopPropagation();
                    setSleepOpen(true);
                  }}
                >
                  <AppIcon name="bed" size={13} color={theme.rarity.epic} />
                  <Text style={s.stripVal} numberOfLines={1}>
                    {sleepAnalysis.lastNightHours !== null
                      ? `${formatDecimal(sleepAnalysis.lastNightHours, prefs.locale, 1)} h`
                      : '—'}
                  </Text>
                  <Text style={s.stripLbl}>Spánek</Text>
                </Pressable>
              </View>
            </SurfaceCard>
          </Pressable>
        );

      case 'sleep':
        return (
          <Pressable key={id} onPress={() => setSleepOpen(true)} onLongPress={onLong} delayLongPress={360}>
            <SurfaceCard style={s.widgetCard}>
              <View style={s.rowBetween}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1, minWidth: 0 }}>
                  <View style={[s.miniIcon, { backgroundColor: hexToRgba(theme.rarity.epic, 0.16) }]}>
                    <AppIcon name="bed" size={16} color={theme.rarity.epic} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.widgetTitle} numberOfLines={1}>
                      Spánek · {sleepAnalysis.qualityLabel}
                    </Text>
                    <Text style={s.widgetSub} numberOfLines={1}>
                      Doporučeno jít spát ve {sleepAnalysis.recommendedBedtime}
                    </Text>
                  </View>
                </View>
                <Text style={[s.sleepBig, { color: theme.rarity.epic }]}>
                  {sleepAnalysis.lastNightHours !== null
                    ? `${formatDecimal(sleepAnalysis.lastNightHours, prefs.locale, 1)} h`
                    : '—'}
                </Text>
              </View>
            </SurfaceCard>
          </Pressable>
        );

      case 'ai':
        return (
          <Pressable key={id} onPress={() => setAiOpen(true)} onLongPress={onLong} delayLongPress={360}>
            <SurfaceCard style={s.aiStrip}>
              <View style={[s.aiIcon, { backgroundColor: theme.accentSoft }]}>
                <AppIcon name="sparkles" size={18} color={theme.accent} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.aiTitle} numberOfLines={1}>AI Asistent (Gemini / Groq)</Text>
                <Text style={s.aiSub} numberOfLines={1}>
                  Rychlá rada podle dnešního jídla a regenerace
                </Text>
              </View>
              <AppIcon name="chevronRight" size={16} color={theme.textMuted} />
            </SurfaceCard>
          </Pressable>
        );

      case 'guide':
        return coaching.mealSuggestion ? (
          <Pressable key={id} onPress={() => props.go(1, 2)} onLongPress={onLong} delayLongPress={360}>
            <SurfaceCard style={s.widgetCard}>
              <View style={s.rowBetween}>
                <Text style={[s.kicker, { color: theme.foodAccent }]}>DOPORUČENÉ JÍDLO</Text>
                <AppIcon name="chevronRight" size={15} color={theme.textMuted} />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
                <FoodThumb
                  image={coaching.mealSuggestion.recipe.image}
                  category={coaching.mealSuggestion.recipe.category}
                  size={50}
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.widgetTitle} numberOfLines={1}>
                    {coaching.mealSuggestion.recipe.name}
                  </Text>
                  <Text style={s.widgetSub} numberOfLines={1}>
                    {coaching.mealSuggestion.kcal} kcal · {coaching.mealSuggestion.protein} g bílkovin
                  </Text>
                </View>
              </View>
            </SurfaceCard>
          </Pressable>
        ) : null;

      case 'plan':
        return (
          <Pressable key={id} onPress={() => props.go(2)} onLongPress={onLong} delayLongPress={360}>
            <SurfaceCard style={s.widgetCard}>
              <View style={s.rowBetween}>
                <Text style={s.kicker}>TRÉNINKOVÝ FOKUS</Text>
                <AppIcon name="chevronRight" size={15} color={theme.textMuted} />
              </View>
              <Text style={s.widgetTitle} numberOfLines={1}>{coaching.workoutSuggestion.headline}</Text>
              <Text style={s.widgetSub} numberOfLines={2}>{coaching.workoutSuggestion.detail}</Text>
            </SurfaceCard>
          </Pressable>
        );

      case 'streak':
        return (
          <Pressable key={id} onPress={() => props.go(3)} onLongPress={onLong} delayLongPress={360}>
            <SurfaceCard style={s.widgetCard}>
              <View style={s.rowBetween}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1, minWidth: 0 }}>
                  <View style={[s.miniIcon, { backgroundColor: hexToRgba(theme.rarity.legendary, 0.16) }]}>
                    <AppIcon name="trophy" size={16} color={theme.rarity.legendary} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.widgetTitle} numberOfLines={1}>
                      Lv. {gami.level} · {levelRankTitle(gami.level)}
                    </Text>
                    <Text style={s.widgetSub} numberOfLines={1}>
                      {gami.totalXp} XP · série {gami.currentStreak} dní
                    </Text>
                  </View>
                </View>
                <AppIcon name="chevronRight" size={16} color={theme.textMuted} />
              </View>
            </SurfaceCard>
          </Pressable>
        );
    }
  };

  const editingIdx = editingWidget ? widgetOrder.indexOf(editingWidget) : -1;

  const moveWidget = (delta: -1 | 1) => {
    if (editingIdx < 0) return;
    const nextIdx = editingIdx + delta;
    if (nextIdx < 0 || nextIdx >= widgetOrder.length) return;
    const copy = [...widgetOrder];
    const [item] = copy.splice(editingIdx, 1);
    copy.splice(nextIdx, 0, item);
    setWidgets(copy);
  };

  const removeWidget = () => {
    if (!editingWidget) return;
    if (widgetOrder.length <= 1) {
      appAlert('Nelze odebrat', 'Na hlavní obrazovce musí zůstat alespoň jeden widget.');
      return;
    }
    setWidgets(widgetOrder.filter((w) => w !== editingWidget));
    setEditingWidget(null);
  };

  const swapWidget = (replacement: HomeWidgetId) => {
    if (!editingWidget) return;
    setWidgets(widgetOrder.map((w) => (w === editingWidget ? replacement : w)));
    setEditingWidget(null);
  };

  return (
    <View style={s.root}>
      {/* Compact Sub-Window Switcher + Edit Widgets Icon */}
      <View style={s.topSegRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <LiquidSegmentControl<HomeSub>
            items={[
              { key: 'overview', label: 'Přehled' },
              { key: 'watch', label: 'Hodinky' },
              { key: 'guide', label: 'Průvodce' },
              { key: 'metrics', label: 'Míry' },
            ]}
            activeKey={sub}
            onChange={setSub}
            compact
          />
        </View>
        {sub === 'overview' && (
          <Pressable
            onPress={() => setAddWidgetOpen(true)}
            style={s.gridIconBtn}
            hitSlop={6}
            accessibilityLabel="Upravit widgety"
          >
            <AppIcon name="grid" size={16} color={theme.accent} />
          </Pressable>
        )}
      </View>

      <AnimatedScene key={sub} axis="x" style={s.scenePad}>
        {sub === 'overview' && (
          widgetOrder.length <= 4 ? (
            <View style={s.fixedHomeCol}>
              {widgetOrder.map((wId) => renderWidget(wId))}
            </View>
          ) : (
            <ScrollView contentContainerStyle={s.scrollCol} showsVerticalScrollIndicator={false}>
              {widgetOrder.map((wId) => renderWidget(wId))}
            </ScrollView>
          )
        )}

        {sub === 'watch' && (
          <ScrollView contentContainerStyle={s.scrollCol} showsVerticalScrollIndicator={false}>
            {/* Connected Wearable Status Card */}
            <SurfaceCard style={s.mainCard}>
              <View style={s.rowBetween}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
                  <View style={[s.heroIconBox, { backgroundColor: hexToRgba(theme.info, 0.18) }]}>
                    <AppIcon name="watch" size={22} color={theme.info} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.heroKicker}>
                      {primaryWatch
                        ? primaryWatch.connected
                          ? 'PŘIPOJENO PŘES BLUETOOTH'
                          : 'SPÁROVÁNO'
                        : 'CHYTRÉ HODINKY & NÁRAMKY'}
                    </Text>
                    <Text style={s.heroTitle} numberOfLines={1}>
                      {primaryWatch ? getWatchDisplayName(primaryWatch) : 'Žádné hodinky připojené'}
                    </Text>
                    <Text style={s.guideSub} numberOfLines={1}>
                      {primaryWatch
                        ? `${primaryWatch.brand}${watchSnap?.sourceApp ? ` · ${watchSnap.sourceApp}` : ''} · Auto-sync`
                        : 'Samsung Galaxy Watch, Xiaomi Band, Amazfit, Garmin'}
                    </Text>
                  </View>
                </View>
                {primaryWatch && (
                  <Pressable
                    hitSlop={8}
                    onPress={() => {
                      const k = watchKeyOf(primaryWatch);
                      const cur = getWatchDisplayName(primaryWatch);
                      setRenameDraft(cur);
                      setRenameTarget({ key: k, currentName: cur, defaultName: primaryWatch.name });
                    }}
                    style={s.watchRenameBtn}
                    accessibilityLabel="Přejmenovat hodinky"
                  >
                    <AppIcon name="edit" size={15} color={theme.accent} />
                  </Pressable>
                )}
                {primaryWatch?.batteryPct != null && (
                  <View style={s.batBigBox}>
                    <AppIcon name="battery" size={18} color={theme.recoveryFresh} />
                    <Text style={[s.batBigVal, { color: theme.recoveryFresh }]}>
                      {primaryWatch.batteryPct} %
                    </Text>
                  </View>
                )}
              </View>

              {primaryWatch?.batteryPct != null && (
                <View style={s.barTrack}>
                  <View
                    style={[
                      s.barFill,
                      {
                        width: `${Math.max(4, primaryWatch.batteryPct)}%`,
                        backgroundColor:
                          primaryWatch.batteryPct >= 30 ? theme.recoveryFresh : theme.warn,
                      },
                    ]}
                  />
                </View>
              )}

              {wearables.devices.length > 0 && (
                <View style={{ gap: 6 }}>
                  <Text style={s.kicker}>DOSTUPNÉ HODINKY ({wearables.devices.length})</Text>
                  {wearables.devices.map((dev) => {
                    const dk = watchKeyOf(dev);
                    const isSelected = primaryWatch ? watchKeyOf(primaryWatch) === dk : false;
                    const display = getWatchDisplayName(dev);
                    return (
                      <Pressable
                        key={dk}
                        onPress={() => selectWatch(dev)}
                        style={[
                          s.extraDevRow,
                          isSelected && { borderWidth: 1, borderColor: theme.accentBorder, backgroundColor: theme.accentSoft },
                        ]}
                      >
                        <View
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: 4,
                            backgroundColor: dev.connected ? theme.recoveryFresh : theme.textDim,
                          }}
                        />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={[s.legendLabel, { color: theme.text }]} numberOfLines={1}>
                            {display}
                          </Text>
                          <Text style={{ color: theme.textDim, fontSize: 10.5 }} numberOfLines={1}>
                            {dev.brand}{dev.batteryPct != null ? ` · ${dev.batteryPct} %` : ''}{isSelected ? ' · Aktivní' : ''}
                          </Text>
                        </View>
                        <Pressable
                          hitSlop={6}
                          onPress={(ev) => {
                            ev.stopPropagation();
                            setRenameDraft(display);
                            setRenameTarget({ key: dk, currentName: display, defaultName: dev.name });
                          }}
                          style={{ padding: 5 }}
                          accessibilityLabel="Přejmenovat"
                        >
                          <AppIcon name="edit" size={14} color={theme.textMuted} />
                        </Pressable>
                        {isSelected ? (
                          <AppIcon name="check" size={15} color={theme.accent} strokeWidth={2.6} />
                        ) : (
                          <Text style={{ color: theme.accent, fontSize: 11.5, fontWeight: '800' }}>Vybrat</Text>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              )}

              <View style={s.actionRow}>
                <Pressable
                  disabled={watchBusy}
                  style={[s.primaryBtn, { flex: 1.25 }, watchBusy && { opacity: 0.55 }]}
                  onPress={() => void handleSyncHealth()}
                >
                  <AppIcon name="refresh" size={16} color={theme.onAccent} />
                  <Text style={s.primaryTxt}>{watchBusy ? 'Načítám…' : 'Synchronizovat'}</Text>
                </Pressable>
                <Pressable style={[s.secondaryBtn, { flex: 1 }]} onPress={() => void handleConnectBluetooth()}>
                  <AppIcon name="watch" size={16} color={theme.accent} />
                  <Text style={s.secondaryTxt} numberOfLines={1}>
                    {wearables.permissionGranted ? 'Obnovit BT' : 'Povolit BT'}
                  </Text>
                </Pressable>
              </View>
            </SurfaceCard>

            {/* 2x2 Live Health Metrics Grid */}
            <View style={s.grid2}>
              <Pressable style={s.watchTileWrap} onPress={() => setStepsOpen(true)}>
                <SurfaceCard style={s.watchTile}>
                  <View style={s.rowCenter}>
                    <AppIcon name="footprints" size={16} color={theme.recoveryFresh} />
                    <Text style={s.statLbl}>Kroky dnes</Text>
                  </View>
                  <Text style={s.watchBigVal} numberOfLines={1}>
                    {stepsAnalysis.todaySteps !== null
                      ? stepsAnalysis.todaySteps.toLocaleString('cs-CZ')
                      : '—'}
                  </Text>
                  <Text style={s.guideSub} numberOfLines={1}>
                    {stepsAnalysis.pctOfGoal !== null
                      ? `${stepsAnalysis.pctOfGoal} % z ${stepsAnalysis.goal.toLocaleString('cs-CZ')}`
                      : 'Otevřít analýzu'}
                  </Text>
                </SurfaceCard>
              </Pressable>

              <View style={s.watchTileWrap}>
                <SurfaceCard style={s.watchTile}>
                  <View style={s.rowCenter}>
                    <AppIcon name="heart" size={16} color={theme.danger} />
                    <Text style={s.statLbl}>Srdeční tep</Text>
                  </View>
                  <Text style={s.watchBigVal} numberOfLines={1}>
                    {watchSnap?.heartRateLatest !== undefined
                      ? `${watchSnap.heartRateLatest} bpm`
                      : watchSnap?.heartRateAvg !== undefined
                        ? `${watchSnap.heartRateAvg} bpm`
                        : '—'}
                  </Text>
                  <Text style={s.guideSub} numberOfLines={1}>
                    {watchSnap?.heartRateMin !== undefined
                      ? `Min ${watchSnap.heartRateMin} · ø ${watchSnap.heartRateAvg ?? '—'}`
                      : 'Klidový / denní'}
                  </Text>
                </SurfaceCard>
              </View>

              <View style={s.watchTileWrap}>
                <SurfaceCard style={s.watchTile}>
                  <View style={s.rowCenter}>
                    <AppIcon name="flame" size={16} color={theme.warn} />
                    <Text style={s.statLbl}>Aktivní kcal</Text>
                  </View>
                  <Text style={s.watchBigVal} numberOfLines={1}>
                    {watchSnap?.activeCalories !== undefined
                      ? `${watchSnap.activeCalories}`
                      : '—'}
                  </Text>
                  <Text style={s.guideSub} numberOfLines={1}>Pohyb za dnešek</Text>
                </SurfaceCard>
              </View>

              <Pressable style={s.watchTileWrap} onPress={() => setSleepOpen(true)}>
                <SurfaceCard style={s.watchTile}>
                  <View style={s.rowCenter}>
                    <AppIcon name="bed" size={16} color={theme.rarity.epic} />
                    <Text style={s.statLbl}>Spánek</Text>
                  </View>
                  <Text style={s.watchBigVal} numberOfLines={1}>
                    {sleepAnalysis.lastNightHours !== null
                      ? `${formatDecimal(sleepAnalysis.lastNightHours, prefs.locale, 1)} h`
                      : '—'}
                  </Text>
                  <Text style={s.guideSub} numberOfLines={1}>
                    {sleepAnalysis.qualityScore !== null
                      ? `Kvalita ${sleepAnalysis.qualityScore}/100`
                      : 'Otevřít analýzu'}
                  </Text>
                </SurfaceCard>
              </Pressable>
            </View>

            <Pressable style={s.secondaryBtn} onPress={() => void openHealthConnectApp()}>
              <AppIcon name="settings" size={16} color={theme.accent} />
              <Text style={s.secondaryTxt}>Otevřít oprávnění Health Connect</Text>
            </Pressable>
          </ScrollView>
        )}

        {sub === 'guide' && (
          <ScrollView contentContainerStyle={s.scrollCol} showsVerticalScrollIndicator={false}>
            <View style={s.grid3}>
              <SurfaceCard style={s.statTile}>
                <AppIcon name="dumbbell" size={16} color={theme.accent} />
                <Text style={s.statVal}>{workouts7d}/{profile.trainingDaysPerWeek}</Text>
                <Text style={s.statLbl}>Tréninky</Text>
              </SurfaceCard>
              <SurfaceCard style={s.statTile}>
                <AppIcon name="zap" size={16} color={theme.recoveryFresh} />
                <Text style={s.statVal}>{recovery.avgPct}%</Text>
                <Text style={s.statLbl}>Regenerace</Text>
              </SurfaceCard>
              <SurfaceCard style={s.statTile}>
                <AppIcon name="protein" size={16} color={theme.protein} />
                <Text style={s.statVal}>{Math.round(p.value ?? 0)} g</Text>
                <Text style={s.statLbl}>Bílkoviny</Text>
              </SurfaceCard>
            </View>

            {coaching.mealSuggestion && (
              <Pressable onPress={() => props.go(1, 2)}>
                <SurfaceCard style={s.guideCard}>
                  <View style={s.rowBetween}>
                    <Text style={[s.kicker, { color: theme.foodAccent }]}>DOPORUČENÉ JÍDLO</Text>
                    <AppIcon name="chevronRight" size={15} color={theme.textMuted} />
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <FoodThumb
                      image={coaching.mealSuggestion.recipe.image}
                      category={coaching.mealSuggestion.recipe.category}
                      size={56}
                    />
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text style={s.guideTitle} numberOfLines={2}>
                        {coaching.mealSuggestion.recipe.name}
                      </Text>
                      <Text style={s.guideSub} numberOfLines={1}>
                        {coaching.mealSuggestion.kcal} kcal · {coaching.mealSuggestion.protein} g bílkovin
                      </Text>
                    </View>
                  </View>
                </SurfaceCard>
              </Pressable>
            )}

            <Pressable onPress={() => props.go(2)}>
              <SurfaceCard style={s.guideCard}>
                <View style={s.rowBetween}>
                  <Text style={s.kicker}>TRÉNINKOVÝ FOKUS</Text>
                  <AppIcon name="chevronRight" size={15} color={theme.textMuted} />
                </View>
                <Text style={s.guideTitle}>{coaching.workoutSuggestion.headline}</Text>
                <Text style={s.guideSub} numberOfLines={2}>
                  {coaching.workoutSuggestion.detail}
                </Text>
              </SurfaceCard>
            </Pressable>

            <Pressable onPress={() => setSleepOpen(true)}>
              <SurfaceCard style={s.guideCard}>
                <View style={s.rowBetween}>
                  <Text style={[s.kicker, { color: theme.rarity.epic }]}>SPÁNKOVÝ PLÁN</Text>
                  <AppIcon name="chevronRight" size={15} color={theme.textMuted} />
                </View>
                <Text style={s.guideTitle}>Doporučené ulehnutí: {sleepAnalysis.recommendedBedtime}</Text>
                <Text style={s.guideSub}>{sleepAnalysis.bedtimeReason}</Text>
              </SurfaceCard>
            </Pressable>

            <Pressable style={s.primaryBtn} onPress={() => setAiOpen(true)}>
              <AppIcon name="sparkles" size={17} color={theme.onAccent} />
              <Text style={s.primaryTxt}>Zeptat se AI asistenta</Text>
            </Pressable>
          </ScrollView>
        )}

        {sub === 'metrics' && (
          <ScrollView contentContainerStyle={s.scrollCol} showsVerticalScrollIndicator={false}>
            {(['mass', 'height'] as const).map((kind) => {
              const latest = latestOf(props.entries, kind);
              const color = kind === 'mass' ? theme.accent : theme.growthAccent;
              const icon: IconName = kind === 'mass' ? 'scale' : 'ruler';
              const label = kind === 'mass' ? t('mass') : t('height');
              const val =
                kind === 'mass'
                  ? formatWeight(latest?.value, prefs.units, prefs.locale, 1)
                  : formatLength(latest?.value, prefs.units, prefs.locale);
              return (
                <Pressable key={kind} onPress={() => (latest ? props.edit(latest) : props.add(kind))}>
                  <SurfaceCard style={s.metricRowCard}>
                    <View style={[s.heroIconBox, { backgroundColor: hexToRgba(color, 0.16) }]}>
                      <AppIcon name={icon} size={20} color={color} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.guideSub}>{label}</Text>
                      <Text style={s.metricBigVal}>{val}</Text>
                    </View>
                    <Pressable
                      onPress={(ev) => {
                        ev.stopPropagation();
                        props.add(kind);
                      }}
                      style={[s.metricPlusBtn, { borderColor: color + '66', backgroundColor: color + '1C' }]}
                    >
                      <AppIcon name="plus" size={18} color={color} strokeWidth={2.5} />
                    </Pressable>
                  </SurfaceCard>
                </Pressable>
              );
            })}

            {/* Expanded Sleep Analytics Row */}
            <Pressable onPress={() => setSleepOpen(true)}>
              <SurfaceCard style={s.metricRowCard}>
                <View style={[s.heroIconBox, { backgroundColor: hexToRgba(theme.rarity.epic, 0.18) }]}>
                  <AppIcon name="bed" size={20} color={theme.rarity.epic} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.guideSub}>
                    Spánek · kvalita {sleepAnalysis.qualityLabel.toLowerCase()}
                  </Text>
                  <Text style={s.metricBigVal}>
                    {sleepAnalysis.lastNightHours !== null
                      ? `${formatDecimal(sleepAnalysis.lastNightHours, prefs.locale, 1)} h`
                      : '—'}
                  </Text>
                  <Text style={s.guideSub}>
                    Jít spát ve {sleepAnalysis.recommendedBedtime} · ø {sleepAnalysis.avg7dHours !== null ? `${formatDecimal(sleepAnalysis.avg7dHours, prefs.locale, 1)} h` : '—'}
                  </Text>
                </View>
                <Pressable
                  onPress={(ev) => {
                    ev.stopPropagation();
                    props.add('sleep');
                  }}
                  style={[s.metricPlusBtn, { borderColor: theme.rarity.epic + '66', backgroundColor: theme.rarity.epic + '1C' }]}
                >
                  <AppIcon name="plus" size={18} color={theme.rarity.epic} strokeWidth={2.5} />
                </Pressable>
              </SurfaceCard>
            </Pressable>

            <Pressable style={s.secondaryBtn} onPress={() => props.go(3)}>
              <Text style={s.secondaryTxt}>Otevřít grafy a pokrok</Text>
            </Pressable>
          </ScrollView>
        )}
      </AnimatedScene>

      {/* Long-press Widget Action Sheet */}
      <Modal
        visible={Boolean(editingWidget)}
        transparent
        animationType="slide"
        onRequestClose={() => setEditingWidget(null)}
      >
        <Pressable style={s.modalBg} onPress={() => setEditingWidget(null)}>
          <Pressable style={s.modalSheet} onPress={() => {}}>
            <LiquidGlassSheen radius={28} tint={theme.accent} strength={0.7} />
            <View style={s.sheetHandle} />
            {editingWidget && (
              <>
                <View style={s.rowBetween}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                    <AppIcon name={WIDGET_META[editingWidget].icon} size={18} color={theme.accent} />
                    <Text style={s.sheetTitle}>{WIDGET_META[editingWidget].title}</Text>
                  </View>
                  <Pressable onPress={() => setEditingWidget(null)} hitSlop={8}>
                    <AppIcon name="close" size={19} color={theme.textMuted} />
                  </Pressable>
                </View>

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Pressable
                    disabled={editingIdx <= 0}
                    onPress={() => moveWidget(-1)}
                    style={[s.secondaryBtn, { flex: 1, opacity: editingIdx <= 0 ? 0.35 : 1 }]}
                  >
                    <AppIcon name="chevronUp" size={16} color={theme.text} />
                    <Text style={s.secondaryTxt}>Výš</Text>
                  </Pressable>
                  <Pressable
                    disabled={editingIdx < 0 || editingIdx >= widgetOrder.length - 1}
                    onPress={() => moveWidget(1)}
                    style={[s.secondaryBtn, { flex: 1, opacity: editingIdx >= widgetOrder.length - 1 ? 0.35 : 1 }]}
                  >
                    <AppIcon name="chevronDown" size={16} color={theme.text} />
                    <Text style={s.secondaryTxt}>Níž</Text>
                  </Pressable>
                </View>

                {unusedWidgets.length > 0 && (
                  <View style={{ gap: 7 }}>
                    <Text style={s.kicker}>VYMĚNIT ZA</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
                      {unusedWidgets.map((alt) => (
                        <Pressable
                          key={alt}
                          onPress={() => swapWidget(alt)}
                          style={s.swapChip}
                        >
                          <AppIcon name={WIDGET_META[alt].icon} size={14} color={theme.accent} />
                          <Text style={s.swapChipTxt}>{WIDGET_META[alt].title}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                )}

                <Pressable
                  style={[s.secondaryBtn, { borderColor: theme.dangerBorder, backgroundColor: theme.dangerBg }]}
                  onPress={removeWidget}
                >
                  <AppIcon name="trash" size={16} color={theme.danger} />
                  <Text style={[s.secondaryTxt, { color: theme.danger }]}>Odebrat z přehledu</Text>
                </Pressable>
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Add / Reset Widgets Modal */}
      <Modal
        visible={addWidgetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setAddWidgetOpen(false)}
      >
        <Pressable style={s.modalBg} onPress={() => setAddWidgetOpen(false)}>
          <Pressable style={s.modalSheet} onPress={() => {}}>
            <LiquidGlassSheen radius={28} tint={theme.accent} strength={0.7} />
            <View style={s.sheetHandle} />
            <View style={s.rowBetween}>
              <Text style={s.sheetTitle}>Widgety na domovské obrazovce</Text>
              <Pressable onPress={() => setAddWidgetOpen(false)} hitSlop={8}>
                <AppIcon name="close" size={19} color={theme.textMuted} />
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: 380 }} contentContainerStyle={{ gap: 8 }}>
              {HOME_WIDGET_IDS.map((wId) => {
                const enabled = widgetOrder.includes(wId);
                return (
                  <Pressable
                    key={wId}
                    onPress={() => {
                      if (enabled) {
                        if (widgetOrder.length > 1) setWidgets(widgetOrder.filter((x) => x !== wId));
                      } else {
                        setWidgets([...widgetOrder, wId]);
                      }
                    }}
                    style={[
                      s.widgetToggleRow,
                      enabled && { borderColor: theme.accent, backgroundColor: theme.accentSoft },
                    ]}
                  >
                    <AppIcon name={WIDGET_META[wId].icon} size={18} color={enabled ? theme.accent : theme.textMuted} />
                    <View style={{ flex: 1 }}>
                      <Text style={s.widgetTitle}>{WIDGET_META[wId].title}</Text>
                      <Text style={s.widgetSub}>{WIDGET_META[wId].sub}</Text>
                    </View>
                    <AppIcon
                      name={enabled ? 'check' : 'plus'}
                      size={18}
                      color={enabled ? theme.accent : theme.textMuted}
                      strokeWidth={2.4}
                    />
                  </Pressable>
                );
              })}
            </ScrollView>
            <SpringPressable
              style={s.secondaryBtn}
              onPress={() => {
                setWidgets([...DEFAULT_HOME_WIDGETS]);
                setAddWidgetOpen(false);
              }}
            >
              <AppIcon name="refresh" size={15} color={theme.accent} />
              <Text style={s.secondaryTxt}>Obnovit výchozí rozložení</Text>
            </SpringPressable>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Rename Watch Modal */}
      <Modal
        visible={Boolean(renameTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setRenameTarget(null)}
      >
        <Pressable style={s.renameBg} onPress={() => setRenameTarget(null)}>
          <Pressable style={s.renameCard} onPress={() => {}}>
            <LiquidGlassSheen radius={24} tint={theme.accent} strength={0.65} />
            <Text style={s.sheetTitle}>Přejmenovat hodinky</Text>
            <Text style={s.widgetSub}>
              Původní název: {renameTarget?.defaultName ?? ''}
            </Text>
            <TextInput
              value={renameDraft}
              onChangeText={setRenameDraft}
              placeholder="Vlastní název (např. Moje Watch 6)"
              placeholderTextColor={theme.textDim}
              maxLength={48}
              autoFocus
              style={s.renameInput}
              onSubmitEditing={saveWatchRename}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable style={[s.secondaryBtn, { flex: 1 }]} onPress={() => setRenameTarget(null)}>
                <Text style={s.secondaryTxt}>Zrušit</Text>
              </Pressable>
              <Pressable style={[s.primaryBtn, { flex: 1.2 }]} onPress={saveWatchRename}>
                <Text style={s.primaryTxt}>Uložit</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {stepsOpen && (
        <StepsModal
          analysis={stepsAnalysis}
          activeCalories={watchSnap?.activeCalories}
          syncing={watchBusy}
          onChangeGoal={changeStepGoal}
          onSyncWatch={() => void handleSyncHealth()}
          onClose={() => setStepsOpen(false)}
        />
      )}

      {sleepOpen && (
        <SleepModal
          analysis={sleepAnalysis}
          connectedWatchName={connectedWatchName}
          heartRateMin={watchSnap?.heartRateMin}
          heartRateAvg={watchSnap?.heartRateAvg}
          syncing={watchBusy}
          onLogSleep={() => {
            setSleepOpen(false);
            props.add('sleep');
          }}
          onSyncWatch={() => void handleSyncHealth()}
          onClose={() => setSleepOpen(false)}
        />
      )}

      {aiOpen && (
        <AiAssistantModal
          entries={props.entries}
          all={props.all}
          day={props.day}
          recovery={recovery}
          save={props.save}
          onClose={() => setAiOpen(false)}
        />
      )}
    </View>
  );
}

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent', paddingHorizontal: 14, paddingTop: 4, gap: 10 },
    scenePad: { flex: 1 },
    topSegRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
    gridIconBtn: {
      width: 36,
      height: 36,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.card,
      alignItems: 'center',
      justifyContent: 'center',
    },
    fixedHomeCol: {
      flex: 1,
      justifyContent: 'space-between',
      paddingBottom: 10,
      gap: 8,
    },
    scrollCol: { gap: 10, paddingBottom: 24 },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    rowCenter: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    heroBar: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 13, paddingVertical: 11 },
    heroIconBox: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
    heroKicker: { color: theme.accent, fontSize: 10, fontWeight: '900', letterSpacing: 0.8 },
    heroTitle: { color: theme.text, fontSize: 15.5, fontWeight: '900' },
    heroGoBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: theme.pillRadius },
    mainCard: { padding: 13, gap: 10 },
    widgetCard: { padding: 12, gap: 9 },
    miniIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
    widgetTitle: { color: theme.text, fontSize: 14.5, fontWeight: '800' },
    widgetSub: { color: theme.textMuted, fontSize: 12 },
    batPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: hexToRgba(theme.recoveryFresh, 0.14),
      borderRadius: 99,
      paddingHorizontal: 9,
      paddingVertical: 4,
    },
    batTxt: { fontSize: 11.5, fontWeight: '900', fontVariant: ['tabular-nums'] },
    batBigBox: { alignItems: 'center', gap: 2 },
    batBigVal: { fontSize: 15, fontWeight: '900', fontVariant: ['tabular-nums'] },
    statStrip3: { flexDirection: 'row', gap: 8 },
    stripCell: {
      flex: 1,
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
      paddingVertical: 8,
      paddingHorizontal: 6,
      alignItems: 'center',
      gap: 2,
    },
    stripVal: { color: theme.text, fontSize: 13.5, fontWeight: '900', fontVariant: ['tabular-nums'] },
    stripLbl: { color: theme.textMuted, fontSize: 10.5, fontWeight: '700' },
    sleepBig: { fontSize: 20, fontWeight: '900', fontVariant: ['tabular-nums'] },
    extraDevRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 6,
      paddingHorizontal: 10,
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 10,
    },
    widgetFooterRow: { alignItems: 'center', paddingTop: 2 },
    editHomeBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 99,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.card,
    },
    editHomeTxt: { color: theme.textMuted, fontSize: 12.5, fontWeight: '700' },
    modeToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
      borderRadius: 99,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    modeTxt: { color: theme.text, fontSize: 10.5, fontWeight: '800', letterSpacing: 0.6 },
    dietTag: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 9, paddingVertical: 3, maxWidth: '58%' },
    pieRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
    pieLegend: { flex: 1, minWidth: 0, gap: 10 },
    legendLabel: { color: theme.textMuted, fontSize: 12, fontWeight: '700', flexShrink: 1 },
    legendVal: { color: theme.text, fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
    legendTarget: { color: theme.textDim, fontWeight: '600' },
    barTrack: { height: 6, borderRadius: 4, backgroundColor: theme.surfaceSubtle, overflow: 'hidden' },
    barFill: { height: '100%', borderRadius: 4 },
    targetLine: { color: theme.textMuted, fontSize: 12, fontWeight: '600', textAlign: 'center' },
    actionRow: { flexDirection: 'row', gap: 9 },
    primaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      minHeight: 46,
      borderRadius: theme.pillRadius,
      backgroundColor: theme.accent,
      paddingHorizontal: 14,
    },
    primaryTxt: { color: theme.onAccent, fontSize: 14, fontWeight: '800' },
    secondaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 46,
      borderRadius: theme.pillRadius,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 14,
    },
    secondaryTxt: { color: theme.text, fontSize: 13.5, fontWeight: '700' },
    aiStrip: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 13 },
    aiIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    aiTitle: { color: theme.text, fontSize: 14, fontWeight: '800' },
    aiSub: { color: theme.textMuted, fontSize: 11.5 },
    grid2: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
    watchTileWrap: { width: '48.5%' },
    watchTile: { padding: 14, gap: 5 },
    watchRenameBtn: {
      width: 34,
      height: 34,
      borderRadius: 11,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    renameBg: {
      flex: 1,
      backgroundColor: 'rgba(2, 6, 12, 0.8)',
      justifyContent: 'center',
      padding: 20,
    },
    renameCard: {
      backgroundColor: hexToRgba(theme.modalSurface, 0.96),
      borderRadius: 24,
      borderWidth: 1.2,
      borderColor: theme.glassRimTop,
      padding: 18,
      gap: 12,
      overflow: 'hidden',
    },
    renameInput: {
      minHeight: 46,
      borderRadius: 13,
      backgroundColor: theme.modalCardBg,
      borderWidth: 1,
      borderColor: theme.accentBorder,
      paddingHorizontal: 13,
      color: theme.text,
      fontSize: 15,
      fontWeight: '700',
    },
    watchBigVal: { color: theme.text, fontSize: 22, fontWeight: '900', fontVariant: ['tabular-nums'] },
    grid3: { flexDirection: 'row', gap: 8 },
    statTile: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 14, paddingHorizontal: 8 },
    statVal: { color: theme.text, fontSize: 17, fontWeight: '900', fontVariant: ['tabular-nums'] },
    statLbl: { color: theme.textMuted, fontSize: 11, fontWeight: '700' },
    guideCard: { padding: 15, gap: 8 },
    kicker: { color: theme.accent, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.7 },
    guideTitle: { color: theme.text, fontSize: 15, fontWeight: '800' },
    guideSub: { color: theme.textMuted, fontSize: 12, lineHeight: 17 },
    metricRowCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
    metricBigVal: { color: theme.text, fontSize: 22, fontWeight: '900', fontVariant: ['tabular-nums'] },
    metricPlusBtn: { width: 42, height: 42, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
    modalBg: { flex: 1, backgroundColor: 'rgba(2, 6, 12, 0.80)', justifyContent: 'flex-end' },
    modalSheet: {
      backgroundColor: hexToRgba(theme.modalSurface, 0.94),
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      padding: 18,
      gap: 12,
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
    sheetTitle: { color: theme.text, fontSize: 17, fontWeight: '900' },
    swapChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: theme.modalCardBg,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      paddingHorizontal: 11,
      paddingVertical: 9,
    },
    swapChipTxt: { color: theme.text, fontSize: 12.5, fontWeight: '800' },
    widgetToggleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 11,
      padding: 12,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.modalCardBg,
    },
  });
