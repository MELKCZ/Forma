import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';
import { useApp } from './AppContext';
import { AppIcon, type IconName } from './icons';
import type { AppTheme } from './theme';

export type MacroPieChartProps = {
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  size?: 'sm' | 'md' | 'lg';
  centerValue?: string;
  centerLabel?: string;
  showEmptyIcon?: boolean;
};

const SIZE_MAP = {
  sm: { px: 42, stroke: 5.5, gap: 2.2 },
  md: { px: 82, stroke: 8, gap: 3 },
  lg: { px: 108, stroke: 9, gap: 3.5 },
} as const;

export function MacroPieChart({
  proteinG = 0,
  carbsG = 0,
  fatG = 0,
  size = 'md',
  centerValue,
  centerLabel,
  showEmptyIcon = false,
}: MacroPieChartProps): React.ReactElement {
  const { theme } = useApp();
  const cfg = SIZE_MAP[size];
  const r = (cfg.px - cfg.stroke) / 2;
  const c = 2 * Math.PI * r;
  const half = cfg.px / 2;

  const segments = useMemo(() => {
    const raw = [
      { key: 'protein', energy: Math.max(0, proteinG) * 4, color: theme.protein },
      { key: 'carbs', energy: Math.max(0, carbsG) * 4, color: theme.carbs },
      { key: 'fat', energy: Math.max(0, fatG) * 9, color: theme.fat },
    ].filter((s) => s.energy > 0);
    const total = raw.reduce((acc, s) => acc + s.energy, 0);
    if (total <= 0) return { total: 0, arcs: [] as { key: string; color: string; dash: number; offset: number }[] };
    let acc = 0;
    const arcs = raw.map((s) => {
      const len = (s.energy / total) * c;
      const gap = raw.length > 1 && len > cfg.gap * 1.5 ? cfg.gap : 0;
      const arc = { key: s.key, color: s.color, dash: Math.max(1.2, len - gap), offset: -acc };
      acc += len;
      return arc;
    });
    return { total, arcs };
  }, [proteinG, carbsG, fatG, theme.protein, theme.carbs, theme.fat, c, cfg.gap]);

  return (
    <View style={{ width: cfg.px, height: cfg.px, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={cfg.px} height={cfg.px} viewBox={`0 0 ${cfg.px} ${cfg.px}`}>
        {segments.total > 0 ? (
          <G rotation={-90} originX={half} originY={half}>
            <Circle cx={half} cy={half} r={r} stroke={theme.surface} strokeWidth={cfg.stroke} fill="none" />
            {segments.arcs.map((a) => (
              <Circle
                key={a.key}
                cx={half}
                cy={half}
                r={r}
                stroke={a.color}
                strokeWidth={cfg.stroke}
                fill="none"
                strokeDasharray={`${a.dash} ${c}`}
                strokeDashoffset={a.offset}
              />
            ))}
          </G>
        ) : (
          <Circle
            cx={half}
            cy={half}
            r={r}
            stroke={theme.border}
            strokeWidth={cfg.stroke}
            fill="none"
            strokeDasharray={size === 'sm' ? '6 4' : '14 5.5'}
          />
        )}
      </Svg>
      {(centerValue !== undefined || centerLabel !== undefined || (showEmptyIcon && segments.total <= 0)) && (
        <View style={staticStyles.ringCenter} pointerEvents="none">
          {showEmptyIcon && segments.total <= 0 && size !== 'sm' && (
            <AppIcon name="flame" size={14} color={theme.textDim} />
          )}
          {centerValue !== undefined && (
            <Text
              numberOfLines={1}
              style={{
                color: theme.text,
                fontSize: size === 'lg' ? 19 : size === 'md' ? 14 : 10,
                fontWeight: '800',
                fontVariant: ['tabular-nums'],
                letterSpacing: -0.3,
              }}
            >
              {centerValue}
            </Text>
          )}
          {centerLabel !== undefined && size !== 'sm' && (
            <Text
              numberOfLines={1}
              style={{
                color: theme.textMuted,
                fontSize: size === 'lg' ? 11 : 9.5,
                fontWeight: '600',
                textTransform: 'lowercase',
              }}
            >
              {centerLabel}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

export type NutrientTileItem = {
  key: string;
  icon: IconName;
  label: string;
  value: string;
  color: string;
  partial?: boolean;
  missing?: boolean;
  badge?: string;
};

export function NutrientTileGrid({
  items,
}: {
  items: NutrientTileItem[];
}): React.ReactElement {
  const { theme } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);

  return (
    <View style={s.grid}>
      {items.map((item) => (
        <View key={item.key} style={s.tile}>
          <View style={s.tileTop}>
            <View style={[s.iconBadge, { borderColor: item.color + '55', backgroundColor: item.color + '1A' }]}>
              <AppIcon name={item.icon} size={14} color={item.color} />
            </View>
            <Text style={s.tileLabel} numberOfLines={1}>
              {item.label}
            </Text>
            {(item.partial || item.badge) && (
              <View style={[s.partialPill, { backgroundColor: item.partial ? theme.warnBg : theme.surface }]}>
                <Text style={[s.partialTxt, { color: item.partial ? theme.warn : theme.textMuted }]}>
                  {item.badge ?? '*'}
                </Text>
              </View>
            )}
          </View>
          <Text style={[s.tileValue, item.missing && { color: theme.textDim }]} numberOfLines={1}>
            {item.value}
          </Text>
        </View>
      ))}
    </View>
  );
}

export type MacroBadgeItem = {
  key: string;
  icon: IconName;
  value: string;
  color: string;
  label: string;
};

export function MacroBadgeRow({
  proteinG,
  carbsG,
  fatG,
  items,
}: {
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  items: MacroBadgeItem[];
}): React.ReactElement {
  const { theme } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);

  return (
    <View style={s.badgeStrip}>
      <MacroPieChart size="sm" proteinG={proteinG} carbsG={carbsG} fatG={fatG} />
      <View style={s.badgeGrid}>
        {items.map((item) => (
          <View
            key={item.key}
            style={[s.badgeBox, { borderColor: item.color + '3D', backgroundColor: theme.surfaceSubtle }]}
            accessibilityLabel={`${item.label}: ${item.value}`}
          >
            <AppIcon name={item.icon} size={13} color={item.color} />
            <Text style={[s.badgeVal, { color: item.value === '—' ? theme.textDim : theme.text }]} numberOfLines={1}>
              {item.value}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const staticStyles = StyleSheet.create({
  ringCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
});

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    tile: {
      flexGrow: 1,
      flexBasis: '46%',
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 12,
      paddingVertical: 10,
      gap: 7,
    },
    tileTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
    },
    iconBadge: {
      width: 26,
      height: 26,
      borderRadius: 8,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    tileLabel: {
      flex: 1,
      color: theme.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    partialPill: {
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 6,
    },
    partialTxt: {
      fontSize: 10,
      fontWeight: '800',
    },
    tileValue: {
      color: theme.text,
      fontSize: 16,
      fontWeight: '800',
      fontVariant: ['tabular-nums'],
    },
    badgeStrip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    badgeGrid: {
      flex: 1,
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
    },
    badgeBox: {
      minWidth: '46%',
      flexGrow: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderWidth: 1,
      borderRadius: 10,
      paddingHorizontal: 9,
      paddingVertical: 6,
    },
    badgeVal: {
      fontSize: 12.5,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
  });
