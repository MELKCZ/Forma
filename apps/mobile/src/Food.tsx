import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { Draft, Entry, ScreenProps } from '@forma/domain';
import { checkFoodForDiet } from '@forma/domain/diets';
import { scalePer100, summary } from '@forma/domain/journal';
import {
  getAllMealCategories,
  groupFoodsByMealCategory,
} from '@forma/domain/mealCategories';
import {
  energyUnitLabel,
  formatDecimal,
  formatEnergy,
  formatEnergyValue,
  formatMoney,
  formatPortion,
} from '@forma/domain/preferences';
import { useApp } from './AppContext';
import { appAlert } from './DialogContext';
import { FoodThumb, inferFoodCategory } from './FoodIllustration';
import { AppIcon } from './icons';
import { hexToRgba, SurfaceCard } from './Motion';
import {
  MacroBadgeRow,
  MacroPieChart,
  type MacroBadgeItem,
} from './NutritionWidgets';
import type { AppTheme } from './theme';

type QuickRepeatItem = {
  key: string;
  entry: Entry;
  count: number;
};

function formatTime(timestamp: number): string {
  if (!Number.isFinite(timestamp)) return '—';
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return '—';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatItemsCount(count: number, locale: 'cs' | 'en'): string {
  if (locale === 'en') return `${count} ${count === 1 ? 'item' : 'items'}`;
  if (count === 1) return '1 položka';
  if (count >= 2 && count <= 4) return `${count} položky`;
  return `${count} položek`;
}

function buildFoodPreset(entry: Entry): Partial<Draft> {
  const preset: Partial<Draft> = {
    barcode: entry.barcode,
    source: entry.source,
    ingredients: entry.ingredients,
    nova: entry.nova,
    brand: entry.brand,
    pack: entry.pack,
    recipeId: entry.recipeId,
    mealCategory: entry.mealCategory,
    image: entry.image,
    vitaminD: entry.vitaminD,
    zinc: entry.zinc,
    magnesium: entry.magnesium,
    phosphorus: entry.phosphorus,
    iron: entry.iron,
    fiber: entry.fiber,
    sugars: entry.sugars,
    salt: entry.salt,
    saturated: entry.saturated,
    kind: 'food',
    name: entry.name,
  };
  if (typeof entry.qty === 'number' && Number.isFinite(entry.qty)) preset.qty = entry.qty;
  if (entry.unit === 'g' || entry.unit === 'ml') preset.unit = entry.unit;
  if (typeof entry.kcal === 'number' && Number.isFinite(entry.kcal)) preset.kcal = entry.kcal;
  if (typeof entry.protein === 'number' && Number.isFinite(entry.protein)) preset.protein = entry.protein;
  if (typeof entry.carbs === 'number' && Number.isFinite(entry.carbs)) preset.carbs = entry.carbs;
  if (typeof entry.fat === 'number' && Number.isFinite(entry.fat)) preset.fat = entry.fat;
  if (typeof entry.calcium === 'number' && Number.isFinite(entry.calcium)) preset.calcium = entry.calcium;
  if (typeof entry.cost === 'number' && Number.isFinite(entry.cost)) preset.cost = entry.cost;
  return preset;
}

export default function Food({ entries, all, edit, add, remove, openScan }: ScreenProps & { openScan: () => void }) {
  const { prefs, theme, profile, diet, targets, t } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const [viewMode, setViewMode] = useState<'eaten' | 'remaining'>('eaten');

  const foodEntries = useMemo(
    () => entries.filter((entry) => entry.kind === 'food').sort((a, b) => b.created - a.created),
    [entries],
  );
  const mealCategories = useMemo(
    () => getAllMealCategories(prefs.mealCategories),
    [prefs.mealCategories],
  );
  const mealGroups = useMemo(
    () => groupFoodsByMealCategory(foodEntries, mealCategories),
    [foodEntries, mealCategories],
  );

  const kcal = useMemo(() => summary(foodEntries, 'kcal'), [foodEntries]);
  const protein = useMemo(() => summary(foodEntries, 'protein'), [foodEntries]);
  const carbs = useMemo(() => summary(foodEntries, 'carbs'), [foodEntries]);
  const fat = useMemo(() => summary(foodEntries, 'fat'), [foodEntries]);
  const calcium = useMemo(() => summary(foodEntries, 'calcium'), [foodEntries]);
  const cost = useMemo(() => summary(foodEntries, 'cost'), [foodEntries]);

  const quickRepeats = useMemo<QuickRepeatItem[]>(() => {
    const map = new Map<string, QuickRepeatItem>();
    for (const item of all) {
      if (item.kind !== 'food') continue;
      const key = `${item.name.trim().toLowerCase()}|${item.unit ?? ''}|${item.qty ?? ''}`;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, { key, entry: item, count: 1 });
      } else {
        map.set(key, {
          key,
          entry: item.created > existing.entry.created ? item : existing.entry,
          count: existing.count + 1,
        });
      }
    }
    return Array.from(map.values())
      .sort((a, b) => (b.count !== a.count ? b.count - a.count : b.entry.created - a.entry.created))
      .slice(0, 10);
  }, [all]);

  const entryCount = foodEntries.length;
  const anyPartial =
    (kcal.known > 0 && kcal.known < entryCount) ||
    (protein.known > 0 && protein.known < entryCount) ||
    (carbs.known > 0 && carbs.known < entryCount) ||
    (fat.known > 0 && fat.known < entryCount) ||
    (prefs.visibility.micros && calcium.known > 0 && calcium.known < entryCount) ||
    (prefs.visibility.prices && cost.known > 0 && cost.known < entryCount);

  const kcalShown =
    viewMode === 'remaining' && kcal.value !== undefined
      ? Math.max(0, targets.kcal - kcal.value)
      : viewMode === 'remaining'
        ? targets.kcal
        : kcal.value;

  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={s.content}
      showsVerticalScrollIndicator={false}
    >
      <SurfaceCard style={s.card}>
        <View style={s.summaryTopRow}>
          <View style={s.heroColumn}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Pressable
                onPress={() => setViewMode((m) => (m === 'eaten' ? 'remaining' : 'eaten'))}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  backgroundColor: theme.surfaceSubtle,
                  borderWidth: 1,
                  borderColor: theme.border,
                  borderRadius: 99,
                  paddingHorizontal: 9,
                  paddingVertical: 3,
                }}
              >
                <Text style={{ color: theme.text, fontSize: 10.5, fontWeight: '800' }}>
                  {viewMode === 'eaten' ? 'SNĚDENO' : 'ZBÝVÁ'}
                </Text>
                <AppIcon name="refresh" size={10} color={theme.textMuted} />
              </Pressable>
              <View style={{ backgroundColor: diet.accent + '22', borderRadius: 99, paddingHorizontal: 7, paddingVertical: 2 }}>
                <Text style={{ color: diet.accent, fontSize: 10, fontWeight: '800' }}>{diet.shortName[prefs.locale]}</Text>
              </View>
            </View>
            <View style={s.heroValueRow}>
              <Text style={s.heroNumber}>
                {formatEnergyValue(kcalShown, prefs.units, prefs.locale)}
              </Text>
              <Text style={s.heroUnit}>
                / {formatEnergyValue(targets.kcal, prefs.units, prefs.locale)} {energyUnitLabel(prefs.units)}
              </Text>
              {kcal.known > 0 && kcal.known < entryCount && (
                <Text style={s.partialMark}>*</Text>
              )}
            </View>
            <Text style={s.heroCaption}>
              {entryCount === 0
                ? t('emptyTodayFood')
                : formatItemsCount(entryCount, prefs.locale)}
            </Text>
          </View>

          <MacroPieChart
            size="md"
            proteinG={protein.value ?? 0}
            carbsG={carbs.value ?? 0}
            fatG={fat.value ?? 0}
            centerLabel={t('ratio')}
          />
        </View>

        <View style={{ gap: 7 }}>
          {[
            { label: t('protein'), val: protein.value ?? 0, target: targets.proteinG, unit: 'g', color: theme.protein },
            { label: t('carbs'), val: carbs.value ?? 0, target: targets.carbsG, unit: 'g', color: theme.carbs },
            { label: t('fat'), val: fat.value ?? 0, target: targets.fatG, unit: 'g', color: theme.fat },
          ].map((bar) => {
            const pct = Math.min(100, Math.round((bar.val / Math.max(1, bar.target)) * 100));
            const shown = viewMode === 'remaining' ? Math.max(0, bar.target - bar.val) : bar.val;
            return (
              <View key={bar.label} style={{ gap: 3 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={{ color: theme.textMuted, fontSize: 11.5, fontWeight: '700' }}>{bar.label}</Text>
                  <Text style={{ color: theme.text, fontSize: 11.5, fontWeight: '800', fontVariant: ['tabular-nums'] }}>
                    {viewMode === 'remaining' ? 'zbývá ' : ''}{formatDecimal(shown, prefs.locale, 0)} / {bar.target} {bar.unit}
                  </Text>
                </View>
                <View style={{ height: 6, borderRadius: 4, backgroundColor: theme.surfaceSubtle, overflow: 'hidden' }}>
                  <View style={{ width: `${pct}%`, height: '100%', backgroundColor: bar.color, borderRadius: 4 }} />
                </View>
              </View>
            );
          })}
        </View>

        {(prefs.visibility.micros || prefs.visibility.prices || anyPartial) && (
          <View style={s.summaryFooter}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              {prefs.visibility.micros && (
                <View style={s.rowCenter}>
                  <AppIcon name="calcium" size={14} color={theme.calcium} />
                  <Text style={s.summaryFooterValue}>
                    {calcium.value === undefined ? '—' : `${formatDecimal(calcium.value, prefs.locale, 0)} mg`}
                  </Text>
                </View>
              )}
              {prefs.visibility.prices && (
                <View style={s.rowCenter}>
                  <AppIcon name="coin" size={14} color={theme.pantryAccent} />
                  <Text style={s.summaryFooterValue}>
                    {cost.value === undefined
                      ? '—'
                      : formatMoney(Math.round(cost.value * 100), prefs.units, prefs.locale)}
                    {cost.known > 0 && cost.known < entryCount ? ' *' : ''}
                  </Text>
                </View>
              )}
            </View>
            {anyPartial && (
              <View style={s.warnRow}>
                <AppIcon name="alert" size={13} color={theme.warn} />
                <Text style={s.missingHint}>{t('partialSum')}</Text>
              </View>
            )}
          </View>
        )}
      </SurfaceCard>

      <View style={{ flexDirection: 'row', gap: 9 }}>
        <Pressable
          onPress={() => add('food')}
          style={({ pressed }) => [s.primaryButton, { flex: 1.25, backgroundColor: theme.foodAccent }, pressed && s.pressed]}
          accessibilityRole="button"
          accessibilityLabel={t('addFood')}
        >
          <AppIcon name="plus" size={18} color="#09110D" strokeWidth={2.6} />
          <Text style={[s.primaryButtonText, { color: '#09110D' }]}>{t('addFood')}</Text>
        </Pressable>
        <Pressable
          onPress={openScan}
          style={({ pressed }) => [
            s.primaryButton,
            {
              flex: 1,
              backgroundColor: theme.accentSoft,
              borderWidth: 1,
              borderColor: theme.accentBorder,
            },
            pressed && s.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel={t('scanBarcode')}
        >
          <AppIcon name="scan" size={18} color={theme.accent} />
          <Text style={[s.primaryButtonText, { color: theme.accent }]}>Skenovat</Text>
        </Pressable>
      </View>

      {quickRepeats.length > 0 && (
        <View style={s.sectionBlock}>
          <View style={s.sectionHeader}>
            <Text style={s.sectionTitle}>{t('quickRepeat')}</Text>
            <Text style={s.sectionSubtitle}>{t('fromHistory')}</Text>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.quickRail}
          >
            {quickRepeats.map((item) => {
              const pKcal = scalePer100(item.entry.kcal, item.entry.qty);
              return (
                <Pressable
                  key={item.key}
                  onPress={() => add('food', buildFoodPreset(item.entry))}
                  style={({ pressed }) => [s.quickCard, pressed && s.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={item.entry.name}
                >
                  <View style={s.quickTop}>
                    <FoodThumb image={item.entry.image} category={inferFoodCategory(item.entry.name)} size={30} />
                    <Text style={s.quickName} numberOfLines={1}>
                      {item.entry.name}
                    </Text>
                    <View style={s.quickPlus}>
                      <AppIcon name="plus" size={12} color={theme.accent} strokeWidth={2.6} />
                    </View>
                  </View>
                  <Text style={s.quickPortion} numberOfLines={1}>
                    {formatPortion(item.entry.qty, item.entry.unit, prefs.locale)}
                  </Text>
                  <View style={s.quickBottom}>
                    <Text style={s.quickKcal}>
                      {formatEnergy(pKcal, prefs.units, prefs.locale)}
                    </Text>
                    {prefs.visibility.prices && item.entry.cost !== undefined && (
                      <Text style={s.quickCost}>
                        {formatMoney(item.entry.cost, prefs.units, prefs.locale)}
                      </Text>
                    )}
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      )}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.quickCatRail}
      >
        {mealCategories.map((cat) => (
          <Pressable
            key={cat.id}
            onPress={() => add('food', { mealCategory: cat.id })}
            style={({ pressed }) => [
              s.quickCatChip,
              {
                backgroundColor: hexToRgba(cat.color, 0.14),
                borderColor: hexToRgba(cat.color, 0.45),
              },
              pressed && s.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={`Přidat do kategorie ${cat.label}`}
          >
            <View style={[s.quickCatIcon, { backgroundColor: hexToRgba(cat.color, 0.24) }]}>
              <AppIcon name={cat.icon} size={13} color={cat.color} strokeWidth={2.2} />
            </View>
            <Text style={[s.quickCatTxt, { color: cat.color }]}>{cat.label}</Text>
            <AppIcon name="plus" size={11} color={cat.color} strokeWidth={2.5} />
          </Pressable>
        ))}
      </ScrollView>

      <View style={s.sectionBlock}>
        <View style={s.sectionHeader}>
          <Text style={s.sectionTitle}>{t('todaysMenu')}</Text>
          <Text style={s.sectionSubtitle}>{formatItemsCount(entryCount, prefs.locale)}</Text>
        </View>

        {entryCount === 0 ? (
          <View style={s.emptyCard}>
            <View style={s.emptyIconWrap}>
              <AppIcon name="utensils" size={24} color={theme.textMuted} />
            </View>
            <Text style={s.emptyTitle}>{t('emptyFoodTitle')}</Text>
            <Text style={s.emptyBody}>{t('emptyFoodBody')}</Text>
          </View>
        ) : (
          <View style={{ gap: 14 }}>
            {mealGroups.map((group) => {
              const gColor = group.category?.color ?? theme.textMuted;
              const gLabel = group.category?.label ?? 'Ostatní';
              const gIcon = group.category?.icon ?? 'utensils';
              const gKcal = summary(group.items, 'kcal');
              const gProt = summary(group.items, 'protein');
              return (
                <View key={group.id} style={s.groupBlock}>
                  <View
                    style={[
                      s.groupHeader,
                      {
                        backgroundColor: hexToRgba(gColor, 0.11),
                        borderColor: hexToRgba(gColor, 0.34),
                      },
                    ]}
                  >
                    <View style={[s.groupIconBadge, { backgroundColor: hexToRgba(gColor, 0.22) }]}>
                      <AppIcon name={gIcon} size={14} color={gColor} strokeWidth={2.3} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[s.groupTitle, { color: gColor }]} numberOfLines={1}>
                        {gLabel}
                      </Text>
                      <Text style={s.groupMeta} numberOfLines={1}>
                        {formatItemsCount(group.items.length, prefs.locale)}
                        {gKcal.value !== undefined
                          ? ` · ${formatEnergy(gKcal.value, prefs.units, prefs.locale)}`
                          : ''}
                        {gProt.value !== undefined
                          ? ` · ${formatDecimal(gProt.value, prefs.locale, 0)} g B`
                          : ''}
                      </Text>
                    </View>
                    {group.category && (
                      <Pressable
                        onPress={() => add('food', { mealCategory: group.category!.id })}
                        hitSlop={8}
                        style={[s.groupAddBtn, { backgroundColor: hexToRgba(gColor, 0.22) }]}
                        accessibilityLabel={`Přidat jídlo do ${gLabel}`}
                      >
                        <AppIcon name="plus" size={14} color={gColor} strokeWidth={2.6} />
                      </Pressable>
                    )}
                  </View>

                  <View style={s.listStack}>
                    {group.items.map((item) => {
                      const pKcal = scalePer100(item.kcal, item.qty);
                      const pProtein = scalePer100(item.protein, item.qty);
                      const pCarbs = scalePer100(item.carbs, item.qty);
                      const pFat = scalePer100(item.fat, item.qty);
                      const pCalcium = scalePer100(item.calcium, item.qty);

                      const incomplete =
                        item.qty === undefined ||
                        !item.unit ||
                        item.kcal === undefined ||
                        item.protein === undefined ||
                        item.carbs === undefined ||
                        item.fat === undefined;

                      const badges: MacroBadgeItem[] = [
                        {
                          key: 'protein',
                          icon: 'protein',
                          label: t('protein'),
                          value: pProtein === undefined ? '—' : `${formatDecimal(pProtein, prefs.locale, 1)}\u00A0g`,
                          color: theme.protein,
                        },
                        {
                          key: 'carbs',
                          icon: 'carbs',
                          label: t('carbs'),
                          value: pCarbs === undefined ? '—' : `${formatDecimal(pCarbs, prefs.locale, 1)}\u00A0g`,
                          color: theme.carbs,
                        },
                        {
                          key: 'fat',
                          icon: 'fat',
                          label: t('fat'),
                          value: pFat === undefined ? '—' : `${formatDecimal(pFat, prefs.locale, 1)}\u00A0g`,
                          color: theme.fat,
                        },
                      ];
                      if (prefs.visibility.micros) {
                        badges.push({
                          key: 'calcium',
                          icon: 'calcium',
                          label: t('calcium'),
                          value: pCalcium === undefined ? '—' : `${formatDecimal(pCalcium, prefs.locale, 0)}\u00A0mg`,
                          color: theme.calcium,
                        });
                      }

                      return (
                        <Pressable
                          key={item.id}
                          onPress={() => edit(item)}
                          style={({ pressed }) => [
                            s.entryCard,
                            { borderLeftWidth: 3.5, borderLeftColor: gColor },
                            pressed && s.pressed,
                          ]}
                          accessibilityRole="button"
                          accessibilityLabel={`${t('edit')} ${item.name}`}
                        >
                          <View style={s.entryTop}>
                            <FoodThumb image={item.image} category={inferFoodCategory(item.name)} size={48} />
                            <View style={s.entryTitleWrap}>
                              <Text style={s.entryName} numberOfLines={2}>
                                {item.name}
                              </Text>
                              <Text style={s.entryMeta} numberOfLines={1}>
                                {item.brand ? `${item.brand} · ` : ''}
                                {formatTime(item.created)} · {formatPortion(item.qty, item.unit, prefs.locale)}
                                {item.unit ? ` · /100\u00A0${item.unit}` : ''}
                              </Text>
                              {prefs.visibility.primalAlerts && (() => {
                                const alerts = checkFoodForDiet(item, profile.dietId);
                                if (!alerts.length) return null;
                                return (
                                  <View style={s.novaPill}>
                                    <AppIcon name="alert" size={11} color={theme.danger} />
                                    <Text style={s.novaPillTxt} numberOfLines={1}>{alerts[0].title}</Text>
                                  </View>
                                );
                              })()}
                            </View>
                            <View style={s.entryRight}>
                              <View style={s.entryEnergyBox}>
                                <Text style={s.entryEnergyVal}>
                                  {formatEnergyValue(pKcal, prefs.units, prefs.locale)}
                                </Text>
                                <Text style={s.entryEnergyUnit}>{energyUnitLabel(prefs.units)}</Text>
                              </View>
                              <Pressable
                                hitSlop={10}
                                onPress={(ev) => {
                                  ev.stopPropagation();
                                  appAlert('Smazat jídlo?', `Opravdu odstranit „${item.name}“ z dnešního deníku?`, [
                                    { text: 'Zrušit', style: 'cancel' },
                                    {
                                      text: 'Smazat',
                                      style: 'destructive',
                                      onPress: () => void remove(item.id).catch(() => appAlert('Chyba', 'Jídlo nelze smazat.')),
                                    },
                                  ]);
                                }}
                                style={{ padding: 6 }}
                                accessibilityLabel={`Smazat ${item.name}`}
                              >
                                <AppIcon name="trash" size={16} color={theme.danger} />
                              </Pressable>
                            </View>
                          </View>

                          <MacroBadgeRow
                            proteinG={pProtein ?? 0}
                            carbsG={pCarbs ?? 0}
                            fatG={pFat ?? 0}
                            items={badges}
                          />

                          {(prefs.visibility.prices || incomplete) && (
                            <View style={s.entryBottom}>
                              {prefs.visibility.prices ? (
                                <View style={s.rowCenter}>
                                  <AppIcon name="coin" size={12.5} color={item.cost !== undefined ? theme.accent : theme.textDim} />
                                  <Text style={item.cost !== undefined ? s.entryCost : s.entryCostUnknown}>
                                    {formatMoney(item.cost, prefs.units, prefs.locale)}
                                  </Text>
                                </View>
                              ) : (
                                <View />
                              )}
                              {incomplete && (
                                <View style={s.incompleteBadge}>
                                  <Text style={s.incompleteTxt}>{t('incompleteData')}</Text>
                                </View>
                              )}
                            </View>
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: 'transparent' },
    content: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 32, gap: 14 },
    pressed: { opacity: 0.84 },
    card: {
      backgroundColor: theme.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 16,
      gap: 14,
    },
    summaryTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    heroColumn: { flex: 1, gap: 4 },
    microLabel: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.8, color: theme.textMuted },
    heroValueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 5 },
    heroNumber: { fontSize: 32, fontWeight: '800', letterSpacing: -0.7, color: theme.text, fontVariant: ['tabular-nums'] },
    heroUnit: { fontSize: 14, fontWeight: '700', color: theme.textMuted },
    partialMark: { fontSize: 18, fontWeight: '800', color: theme.warn },
    heroCaption: { fontSize: 12.5, color: theme.textMuted },
    summaryFooter: { borderTopWidth: 1, borderTopColor: theme.borderSubtle, paddingTop: 10, gap: 8 },
    summaryFooterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    rowCenter: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    summaryFooterLabel: { fontSize: 13, fontWeight: '600', color: theme.textMuted },
    summaryFooterValue: { fontSize: 15, fontWeight: '800', color: theme.text, fontVariant: ['tabular-nums'] },
    warnRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: theme.warnBg,
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderRadius: 10,
    },
    missingHint: { flex: 1, fontSize: 11.5, color: theme.warn, fontWeight: '600', lineHeight: 15 },
    primaryButton: {
      backgroundColor: theme.accent,
      borderRadius: 15,
      minHeight: 50,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
    },
    primaryButtonText: { color: theme.onAccent, fontSize: 15, fontWeight: '800' },
    sectionBlock: { gap: 9 },
    sectionHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 2 },
    sectionTitle: { color: theme.text, fontSize: 16, fontWeight: '800' },
    sectionSubtitle: { color: theme.textMuted, fontSize: 12, fontWeight: '600' },
    quickRail: { gap: 9, paddingRight: 4 },
    quickCard: {
      width: 154,
      backgroundColor: theme.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 12,
      gap: 6,
    },
    quickTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    quickName: { flex: 1, color: theme.text, fontSize: 13.5, fontWeight: '700' },
    quickPlus: {
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: theme.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    quickPortion: { color: theme.textMuted, fontSize: 11.5, fontWeight: '600' },
    quickBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    quickKcal: { color: theme.text, fontSize: 12.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
    quickCost: { color: theme.accent, fontSize: 11.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
    emptyCard: {
      backgroundColor: theme.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 22,
      alignItems: 'center',
      gap: 8,
    },
    emptyIconWrap: {
      width: 48,
      height: 48,
      borderRadius: 14,
      backgroundColor: theme.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    emptyTitle: { color: theme.text, fontSize: 15, fontWeight: '700' },
    emptyBody: { color: theme.textMuted, fontSize: 13, textAlign: 'center', lineHeight: 18 },
    listStack: { gap: 10 },
    entryCard: {
      backgroundColor: theme.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 13,
      gap: 10,
    },
    entryTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    entryTitleWrap: { flex: 1, gap: 3 },
    entryName: { color: theme.text, fontSize: 15, fontWeight: '700' },
    entryMeta: { color: theme.textMuted, fontSize: 11.5, fontWeight: '500' },
    entryRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    entryEnergyBox: { alignItems: 'flex-end' },
    entryEnergyVal: { color: theme.text, fontSize: 17, fontWeight: '800', fontVariant: ['tabular-nums'] },
    entryEnergyUnit: { color: theme.textMuted, fontSize: 10.5, fontWeight: '600' },
    entryBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 2 },
    entryCost: { color: theme.text, fontSize: 12.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
    entryCostUnknown: { color: theme.textDim, fontSize: 12.5, fontWeight: '600' },
    incompleteBadge: {
      backgroundColor: theme.warnBg,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 8,
    },
    incompleteTxt: { color: theme.warn, fontSize: 11, fontWeight: '700' },
    novaPill: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: theme.dangerBg,
      borderRadius: 6,
      paddingHorizontal: 6,
      paddingVertical: 2,
      marginTop: 2,
    },
    novaPillTxt: { color: theme.danger, fontSize: 10.5, fontWeight: '800' },
    quickCatRail: { gap: 8, paddingRight: 4 },
    quickCatChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderWidth: 1,
      borderRadius: 99,
      paddingLeft: 5,
      paddingRight: 11,
      paddingVertical: 5,
      minHeight: 36,
    },
    quickCatIcon: {
      width: 24,
      height: 24,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    quickCatTxt: { fontSize: 12.5, fontWeight: '800' },
    groupBlock: { gap: 8 },
    groupHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9,
      borderWidth: 1,
      borderRadius: 14,
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    groupIconBadge: {
      width: 28,
      height: 28,
      borderRadius: 9,
      alignItems: 'center',
      justifyContent: 'center',
    },
    groupTitle: { fontSize: 13.5, fontWeight: '900' },
    groupMeta: { color: theme.textMuted, fontSize: 11.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
    groupAddBtn: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
