import React, { useMemo } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import type { Draft } from '@forma/domain';
import { productImage } from '@forma/domain/barcode';
import { parseInput, scalePer100 } from '@forma/domain/journal';
import { energyUnitLabel, formatDecimal, formatEnergyValue } from '@forma/domain/preferences';
import { useApp } from './AppContext';
import { AppIcon, type IconName } from './icons';
import { MacroPieChart, NutrientTileGrid, type NutrientTileItem } from './NutritionWidgets';
import type { AppTheme } from './theme';

const NUTRIENTS = [
  ['kcal', 'Energie', 'kcal'],
  ['protein', 'Bílkoviny', 'g'],
  ['carbs', 'Sacharidy', 'g'],
  ['fat', 'Tuky', 'g'],
  ['sugars', 'Z toho cukry', 'g'],
  ['saturated', 'Nasycené tuky', 'g'],
  ['fiber', 'Vláknina', 'g'],
  ['salt', 'Sůl', 'g'],
  ['calcium', 'Vápník', 'mg'],
  ['magnesium', 'Hořčík', 'mg'],
  ['iron', 'Železo', 'mg'],
  ['zinc', 'Zinek', 'mg'],
  ['phosphorus', 'Fosfor', 'mg'],
  ['vitaminD', 'Vitamin D', 'µg'],
] as const;

export function fixedFood(d: Draft) {
  return (
    d.kind === 'food' &&
    !!d.unit &&
    (!!d.barcode || d.source === 'Odhad receptu' || d.source === 'Recept · odhad') &&
    NUTRIENTS.some(([k]) => typeof d[k] === 'number')
  );
}

export default function Portion({ item, text }: { item: Draft; text: string }) {
  const { prefs, theme, t } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);

  let grams: number | undefined;
  try {
    grams = parseInput(text);
  } catch {
    grams = undefined;
  }

  const image = productImage(item.image);
  const pKcal = scalePer100(item.kcal, grams);
  const pProt = scalePer100(item.protein, grams);
  const pCarbs = scalePer100(item.carbs, grams);
  const pFat = scalePer100(item.fat, grams);

  const iconFor = (key: (typeof NUTRIENTS)[number][0]): { icon: IconName; color: string } => {
    switch (key) {
      case 'kcal':
        return { icon: 'flame', color: theme.accent };
      case 'protein':
        return { icon: 'protein', color: theme.protein };
      case 'carbs':
        return { icon: 'carbs', color: theme.carbs };
      case 'sugars':
        return { icon: 'sugar', color: '#F472B6' };
      case 'fiber':
        return { icon: 'fiber', color: '#4ADE80' };
      case 'fat':
      case 'saturated':
        return { icon: 'fat', color: theme.fat };
      case 'salt':
        return { icon: 'salt', color: '#94A3B8' };
      case 'calcium':
        return { icon: 'calcium', color: theme.calcium };
      case 'vitaminD':
        return { icon: 'sun', color: theme.warn };
      case 'magnesium':
        return { icon: 'magnesium', color: '#A78BFA' };
      case 'iron':
        return { icon: 'iron', color: '#F87171' };
      case 'zinc':
        return { icon: 'zinc', color: '#4ECDC4' };
      case 'phosphorus':
        return { icon: 'phosphorus', color: '#FB923C' };
    }
  };

  const tiles: NutrientTileItem[] = [];
  NUTRIENTS.forEach(([key, label, unit], i) => {
    const raw = item[key];
    if (raw === undefined && i > 3) return;
    if (i > 7 && !prefs.visibility.micros) return;
    const scaled = scalePer100(raw, grams);
    const visual = iconFor(key);
    let valueStr = '—';
    if (scaled !== undefined) {
      valueStr =
        key === 'kcal'
          ? `${formatEnergyValue(scaled, prefs.units, prefs.locale)}\u00A0${energyUnitLabel(prefs.units)}`
          : `${formatDecimal(scaled, prefs.locale, 3)}\u00A0${unit}`;
    }
    tiles.push({
      key,
      icon: visual.icon,
      label,
      value: valueStr,
      color: visual.color,
      missing: scaled === undefined,
    });
  });

  return (
    <View style={s.wrap}>
      <View style={s.topRow}>
        {image && (
          <Image
            style={s.img}
            resizeMode="contain"
            source={{ uri: image }}
          />
        )}
        <View style={{ flex: 1, gap: 5 }}>
          <Text style={s.title}>{item.name}</Text>
          <Text style={s.muted}>
            {item.source} {item.barcode}
          </Text>
          {prefs.visibility.primalAlerts && item.nova !== undefined && (
            <View style={[s.novaBadge, item.nova === 4 && { backgroundColor: theme.dangerBg, borderColor: theme.dangerBorder }]}>
              <AppIcon name="alert" size={13} color={item.nova === 4 ? theme.danger : theme.warn} />
              <Text style={{ color: item.nova === 4 ? theme.danger : theme.warn, fontSize: 12, fontWeight: '700' }}>
                NOVA {item.nova}
                {item.nova === 4 ? ' · Vysoce zpracované' : ''}
              </Text>
            </View>
          )}
        </View>
      </View>

      <View style={s.pieCard}>
        <MacroPieChart
          size="md"
          proteinG={pProt ?? 0}
          carbsG={pCarbs ?? 0}
          fatG={pFat ?? 0}
          centerValue={formatEnergyValue(pKcal, prefs.units, prefs.locale)}
          centerLabel={energyUnitLabel(prefs.units)}
        />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={s.portionTitle}>
            V porci · {grams ? formatDecimal(grams, prefs.locale, 1) : '—'} {item.unit}
          </Text>
          <Text style={s.muted}>
            Hodnoty se mění společně podle porce. Chybějící údaje nejsou nula.
          </Text>
        </View>
      </View>

      <NutrientTileGrid items={tiles} />

      {!!item.ingredients && (
        <Text style={s.ingredients}>Složení · {item.ingredients}</Text>
      )}

      {item.barcode && (
        <Pressable
          style={s.linkRow}
          onPress={() =>
            void Linking.openURL(
              'https://world.openfoodfacts.org/product/' + encodeURIComponent(item.barcode!),
            ).catch(() => {})
          }
        >
          <Text style={s.linkTxt}>Open Food Facts · data ODbL · fotky CC BY-SA</Text>
          <AppIcon name="externalLink" size={14} color={theme.accent} />
        </Pressable>
      )}
    </View>
  );
}

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    wrap: { gap: 12 },
    topRow: { flexDirection: 'row', gap: 12, alignItems: 'center' },
    img: { width: 84, height: 100, borderRadius: 12, backgroundColor: '#FFFFFF' },
    title: { fontWeight: '800', color: theme.text, fontSize: 19 },
    muted: { color: theme.textMuted, fontSize: 12.5, lineHeight: 17 },
    novaBadge: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: theme.warnBg,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 8,
      paddingHorizontal: 8,
      paddingVertical: 4,
    },
    pieCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 12,
    },
    portionTitle: { color: theme.accent, fontWeight: '800', fontSize: 14.5 },
    ingredients: { color: theme.text, fontSize: 13, lineHeight: 19 },
    linkRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    linkTxt: { color: theme.accent, fontSize: 12.5, fontWeight: '700' },
  });
