import React, { createContext, useContext, useEffect, useId, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { BlurView } from 'expo-blur';
import Svg, { Defs, Ellipse, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useApp } from './AppContext';
import { AppIcon, type IconName } from './icons';

export function hexToRgba(color: string, alpha: number): string {
  const c = color.trim();
  if (c.startsWith('rgba(') || c.startsWith('rgb(')) return c;
  if (c.startsWith('#')) {
    const raw = c.slice(1);
    const full =
      raw.length === 3
        ? raw
            .split('')
            .map((ch) => ch + ch)
            .join('')
        : raw.slice(0, 6);
    if (full.length === 6) {
      const r = parseInt(full.slice(0, 2), 16);
      const g = parseInt(full.slice(2, 4), 16);
      const b = parseInt(full.slice(4, 6), 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
      }
    }
  }
  return `rgba(255, 255, 255, ${alpha})`;
}

export function LiquidGlassSheen({
  radius,
  tint,
  rimTop = 'rgba(255, 255, 255, 0.44)',
  rimSide = 'rgba(255, 255, 255, 0.18)',
  strength = 1,
}: {
  radius: number;
  tint?: string;
  rimTop?: string;
  rimSide?: string;
  strength?: number;
}): React.ReactElement {
  const rawId = useId();
  const gradId = `lgs-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const bottomEdge = tint ? hexToRgba(tint, 0.24 * strength) : 'rgba(255, 255, 255, 0.12)';
  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        {
          borderRadius: radius,
          overflow: 'hidden',
          borderTopWidth: 1.2,
          borderLeftWidth: 0.75,
          borderRightWidth: 0.55,
          borderBottomWidth: 0.75,
          borderTopColor: rimTop,
          borderLeftColor: rimSide,
          borderRightColor: 'rgba(255, 255, 255, 0.11)',
          borderBottomColor: bottomEdge,
        },
      ]}
    >
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#FFFFFF" stopOpacity={String(0.2 * strength)} />
            <Stop offset="28%" stopColor="#FFFFFF" stopOpacity={String(0.05 * strength)} />
            <Stop offset="58%" stopColor="#FFFFFF" stopOpacity="0" />
            <Stop offset="100%" stopColor={tint ?? '#FFFFFF'} stopOpacity={String(0.09 * strength)} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${gradId})`} />
      </Svg>
    </View>
  );
}

const BlurTargetContext = createContext<React.RefObject<View | null> | undefined>(undefined);

export function BlurTargetProvider({
  value,
  children,
}: {
  value: React.RefObject<View | null>;
  children: React.ReactNode;
}): React.ReactElement {
  return <BlurTargetContext.Provider value={value}>{children}</BlurTargetContext.Provider>;
}

export function useBlurTarget(): React.RefObject<View | null> | undefined {
  return useContext(BlurTargetContext);
}

export function SurfaceCard({
  children,
  style,
  intensity = 52,
  inModal = false,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  intensity?: number;
  inModal?: boolean;
}): React.ReactElement {
  const { theme } = useApp();
  const ctxTarget = useBlurTarget();
  const blurTarget = inModal ? undefined : ctxTarget;

  if (!theme.useBlur) {
    return (
      <View
        style={[
          {
            backgroundColor: theme.card,
            borderRadius: theme.cardRadius,
            borderWidth: theme.borderWidth,
            borderColor: theme.border,
          },
          style,
        ]}
      >
        {children}
      </View>
    );
  }

  return (
    <View
      style={[
        {
          borderRadius: theme.cardRadius,
          borderWidth: 0.7,
          borderColor: 'rgba(255,255,255,0.18)',
          overflow: 'hidden',
          backgroundColor: blurTarget ? 'rgba(255,255,255,0.075)' : 'rgba(20,25,35,0.86)',
        },
        style,
      ]}
    >
      {blurTarget ? (
        <BlurView
          blurTarget={blurTarget}
          blurMethod="dimezisBlurViewSdk31Plus"
          intensity={intensity}
          blurReductionFactor={3}
          tint="dark"
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
      ) : null}
      <LiquidGlassSheen
        radius={theme.cardRadius}
        tint={theme.accent}
        rimTop={theme.glassRimTop}
        rimSide={theme.glassRimSide}
        strength={0.95}
      />
      {children}
    </View>
  );
}

export function AnimatedScene({
  children,
  style,
  axis = 'y',
  animateOnMount = true,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  axis?: 'y' | 'x';
  animateOnMount?: boolean;
}): React.ReactElement {
  const opacity = useRef(new Animated.Value(animateOnMount ? 0 : 1)).current;
  const shift = useRef(new Animated.Value(animateOnMount ? 1 : 0)).current;

  useEffect(() => {
    if (!animateOnMount) {
      opacity.setValue(1);
      shift.setValue(0);
      return;
    }
    opacity.setValue(0);
    shift.setValue(1);
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 190,
        useNativeDriver: true,
      }),
      Animated.spring(shift, {
        toValue: 0,
        damping: 20,
        stiffness: 240,
        mass: 0.85,
        useNativeDriver: true,
      }),
    ]).start();
  }, [opacity, shift, animateOnMount]);

  const offset = shift.interpolate({
    inputRange: [0, 1],
    outputRange: [0, axis === 'x' ? 16 : 12],
  });
  const scale = shift.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.985],
  });

  return (
    <Animated.View
      style={[
        { flex: 1, opacity },
        {
          transform: [
            axis === 'x' ? { translateX: offset } : { translateY: offset },
            { scale },
          ],
        },
        style,
      ]}
    >
      {children}
    </Animated.View>
  );
}

function LiquidBubbleSheen({
  radius,
  tint,
  isWhite,
}: {
  radius: number;
  tint: string;
  isWhite: boolean;
}): React.ReactElement {
  const rawId = useId();
  const baseId = `lbs-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const mainGrad = `${baseId}-m`;
  const lobeGrad = `${baseId}-l`;
  const bounceColor = isWhite ? '#FFFFFF' : tint;
  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        {
          borderRadius: radius,
          overflow: 'hidden',
        },
      ]}
    >
      <Svg width="100%" height="100%" viewBox="0 0 120 60" preserveAspectRatio="none" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={mainGrad} x1="6%" y1="0%" x2="94%" y2="100%">
            <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.40" />
            <Stop offset="26%" stopColor="#FFFFFF" stopOpacity="0.14" />
            <Stop offset="55%" stopColor="#FFFFFF" stopOpacity="0.02" />
            <Stop offset="100%" stopColor={bounceColor} stopOpacity="0.18" />
          </LinearGradient>
          <LinearGradient id={lobeGrad} x1="0%" y1="0%" x2="88%" y2="100%">
            <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.46" />
            <Stop offset="55%" stopColor="#FFFFFF" stopOpacity="0.10" />
            <Stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="120" height="60" fill={`url(#${mainGrad})`} />
        <Ellipse cx="44" cy="11" rx="56" ry="16" transform="rotate(-14 44 11)" fill={`url(#${lobeGrad})`} />
        <Ellipse cx="96" cy="52" rx="34" ry="10" transform="rotate(-12 96 52)" fill={bounceColor} fillOpacity="0.18" />
      </Svg>
    </View>
  );
}

const OUTER_LAYOUT_KEYS = [
  'flex',
  'flexGrow',
  'flexShrink',
  'flexBasis',
  'width',
  'minWidth',
  'maxWidth',
  'alignSelf',
  'margin',
  'marginTop',
  'marginRight',
  'marginBottom',
  'marginLeft',
  'marginHorizontal',
  'marginVertical',
  'position',
  'top',
  'right',
  'bottom',
  'left',
  'zIndex',
] as const;

export function SpringPressable({
  children,
  style,
  containerStyle,
  onPress,
  disabled,
  hitSlop,
  accessibilityRole,
  accessibilityLabel,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  onPress?: (e: GestureResponderEvent) => void;
  disabled?: boolean;
  hitSlop?: number;
  accessibilityRole?: 'button' | 'tab';
  accessibilityLabel?: string;
}): React.ReactElement {
  const scale = useRef(new Animated.Value(1)).current;

  const flat = StyleSheet.flatten(style) as Record<string, unknown> | undefined;
  const outerLayout: Record<string, unknown> = {};
  const innerStyle: Record<string, unknown> = {};
  if (flat) {
    for (const [k, v] of Object.entries(flat)) {
      if ((OUTER_LAYOUT_KEYS as readonly string[]).includes(k)) {
        outerLayout[k] = v;
      } else {
        innerStyle[k] = v;
      }
    }
  }
  const shouldFillWidth =
    outerLayout.width !== undefined || outerLayout.flex !== undefined || outerLayout.flexGrow !== undefined;

  const pressIn = () => {
    Animated.spring(scale, {
      toValue: 0.955,
      damping: 16,
      stiffness: 320,
      useNativeDriver: true,
    }).start();
  };
  const pressOut = () => {
    Animated.spring(scale, {
      toValue: 1,
      damping: 13,
      stiffness: 280,
      useNativeDriver: true,
    }).start();
  };

  return (
    <Animated.View style={[outerLayout as ViewStyle, containerStyle, { transform: [{ scale }] }]}>
      <Pressable
        onPress={onPress}
        onPressIn={pressIn}
        onPressOut={pressOut}
        disabled={disabled}
        hitSlop={hitSlop}
        accessibilityRole={accessibilityRole}
        accessibilityLabel={accessibilityLabel}
        style={[shouldFillWidth ? { width: '100%' } : undefined, innerStyle as ViewStyle]}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

export type LiquidTabItem = {
  id: number;
  label: string;
  icon: IconName;
  color?: string;
};

export function LiquidTabBar({
  tabs,
  activeId,
  onSelect,
}: {
  tabs: readonly LiquidTabItem[];
  activeId: number;
  onSelect: (id: number) => void;
}): React.ReactElement {
  const { theme } = useApp();
  const blurTarget = useBlurTarget();
  const [barWidth, setBarWidth] = useState(0);
  const [slots, setSlots] = useState<Record<number, { x: number; width: number }>>({});

  const glass = theme.useBlur;
  const count = Math.max(1, tabs.length);
  const rawIdx = tabs.findIndex((t) => t.id === activeId);
  const activeIdx = rawIdx >= 0 ? rawIdx : 0;
  const activeItem = tabs[activeIdx];
  const pad = glass ? 6 : 4;
  const innerWidth = Math.max(0, barWidth - pad * 2);
  const fallbackSlotW = innerWidth / count;
  const measuredSlot = activeItem ? slots[activeItem.id] : undefined;
  const targetSlotX = measuredSlot ? measuredSlot.x + 2 : pad + activeIdx * fallbackSlotW + 2;
  const bubbleW = measuredSlot
    ? Math.max(0, measuredSlot.width - 4)
    : Math.max(0, fallbackSlotW - 4);
  const tabKeySig = tabs.map((t) => t.id).join(',');

  const tx = useRef(new Animated.Value(0)).current;
  const stretchX = useRef(new Animated.Value(1)).current;
  const stretchY = useRef(new Animated.Value(1)).current;
  const iconBounce = useRef(new Animated.Value(1)).current;
  const initializedRef = useRef(false);
  const lastShapeRef = useRef('');
  const animRef = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => {
    if (bubbleW <= 0) return;
    const shapeKey = `${tabKeySig}|${glass ? 1 : 0}|${Math.round(barWidth)}`;
    const shapeChanged = lastShapeRef.current !== shapeKey;
    lastShapeRef.current = shapeKey;

    if (!initializedRef.current || shapeChanged) {
      animRef.current?.stop();
      tx.setValue(targetSlotX);
      stretchX.setValue(1);
      stretchY.setValue(1);
      initializedRef.current = true;
      return;
    }

    animRef.current?.stop();
    const anim = Animated.parallel([
      Animated.spring(tx, {
        toValue: targetSlotX,
        damping: 16,
        stiffness: 205,
        mass: 0.85,
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.parallel([
          Animated.timing(stretchX, { toValue: 1.15, duration: 85, useNativeDriver: true }),
          Animated.timing(stretchY, { toValue: 0.91, duration: 85, useNativeDriver: true }),
        ]),
        Animated.parallel([
          Animated.spring(stretchX, { toValue: 1, damping: 12, stiffness: 260, useNativeDriver: true }),
          Animated.spring(stretchY, { toValue: 1, damping: 12, stiffness: 260, useNativeDriver: true }),
        ]),
      ]),
      Animated.sequence([
        Animated.timing(iconBounce, { toValue: 1.13, duration: 95, useNativeDriver: true }),
        Animated.spring(iconBounce, { toValue: 1, damping: 12, stiffness: 260, useNativeDriver: true }),
      ]),
    ]);
    animRef.current = anim;
    anim.start();
  }, [activeId, bubbleW, targetSlotX, tabKeySig, glass, barWidth, tx, stretchX, stretchY, iconBounce]);

  const onLayout = (ev: LayoutChangeEvent) => {
    const w = ev.nativeEvent.layout.width;
    if (Math.abs(w - barWidth) > 0.5) {
      setBarWidth(w);
    }
  };

  const onTabLayout = (id: number, ev: LayoutChangeEvent) => {
    const { x, width } = ev.nativeEvent.layout;
    setSlots((prev) => {
      const cur = prev[id];
      if (cur && Math.abs(cur.x - x) < 0.5 && Math.abs(cur.width - width) < 0.5) {
        return prev;
      }
      return { ...prev, [id]: { x, width } };
    });
  };

  const pillColor = activeItem?.color ?? theme.accent;
  const isWhitePill = pillColor.toUpperCase() === '#FFFFFF';
  const bubbleBg = glass
    ? isWhitePill
      ? 'rgba(255,255,255,0.19)'
      : hexToRgba(pillColor, 0.25)
    : theme.accentSoft;
  const bubbleBorderTop = glass
    ? isWhitePill
      ? 'rgba(255,255,255,0.74)'
      : 'rgba(255,255,255,0.68)'
    : theme.accentBorder;
  const bubbleBorderLeft = glass
    ? isWhitePill
      ? 'rgba(255,255,255,0.44)'
      : hexToRgba(pillColor, 0.68)
    : theme.accentBorder;
  const bubbleBorderRight = glass
    ? isWhitePill
      ? 'rgba(255,255,255,0.22)'
      : hexToRgba(pillColor, 0.40)
    : theme.accentBorder;
  const bubbleBorderBottom = glass
    ? isWhitePill
      ? 'rgba(255,255,255,0.34)'
      : hexToRgba(pillColor, 0.56)
    : theme.accentBorder;

  const tabRow = (
    <View
      style={{
        flexDirection: 'row',
        paddingHorizontal: pad,
        paddingVertical: glass ? 6 : 5,
        position: 'relative',
        minHeight: glass ? 62 : 60,
        alignItems: 'center',
        zIndex: 5,
      }}
    >
      {bubbleW > 0 && (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            top: 5,
            bottom: 5,
            width: bubbleW,
            borderRadius: glass ? 24 : 15,
            backgroundColor: bubbleBg,
            borderTopWidth: glass ? 1.45 : 1,
            borderLeftWidth: glass ? 1.15 : 1,
            borderRightWidth: glass ? 0.75 : 1,
            borderBottomWidth: glass ? 0.95 : 1,
            borderTopColor: bubbleBorderTop,
            borderLeftColor: bubbleBorderLeft,
            borderRightColor: bubbleBorderRight,
            borderBottomColor: bubbleBorderBottom,
            overflow: 'hidden',
            transform: [{ translateX: tx }, { scaleX: stretchX }, { scaleY: stretchY }],
            zIndex: 1,
          }}
        >
          {glass && (
            <LiquidBubbleSheen radius={24} tint={pillColor} isWhite={isWhitePill} />
          )}
        </Animated.View>
      )}

      {tabs.map((item) => {
        const active = item.id === activeId;
        const color = active ? (glass ? '#FFFFFF' : theme.accent) : theme.textMuted;
        return (
          <Pressable
            key={item.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onLayout={(ev) => onTabLayout(item.id, ev)}
            onPress={() => onSelect(item.id)}
            style={{
              flex: 1,
              alignItems: 'center',
              justifyContent: 'center',
              gap: 2,
              minHeight: 48,
              zIndex: 3,
            }}
          >
            <Animated.View style={active ? { transform: [{ scale: iconBounce }] } : undefined}>
              <AppIcon
                name={item.icon}
                size={20}
                color={color}
                strokeWidth={active ? 2.3 : 1.85}
              />
            </Animated.View>
            <Text
              numberOfLines={1}
              style={{
                color,
                fontSize: 10.5,
                fontWeight: active ? '800' : '600',
                letterSpacing: 0.1,
              }}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  if (!glass) {
    return (
      <View
        onLayout={onLayout}
        style={{
          backgroundColor: theme.navBg,
          borderTopColor: theme.border,
          borderTopWidth: 1,
        }}
      >
        {tabRow}
      </View>
    );
  }

  // Outer shadow wrapper WITHOUT overflow:hidden or BlurView so Android RenderNode
  // never occludes the tab icons/labels inside the clipped inner glass dock.
  return (
    <View
      style={{
        marginHorizontal: 12,
        marginBottom: 6,
        marginTop: 2,
        borderRadius: 30,
        shadowColor: '#000',
        shadowOpacity: 0.44,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: 6 },
        elevation: 8,
      }}
    >
      <View
        onLayout={onLayout}
        style={{
          borderRadius: 30,
          borderWidth: 1.1,
          borderColor: theme.border,
          overflow: 'hidden',
          backgroundColor: blurTarget ? 'rgba(14,18,26,0.46)' : 'rgba(14,18,26,0.90)',
          elevation: 0,
        }}
      >
        {blurTarget ? (
          <BlurView
            blurTarget={blurTarget}
            blurMethod="dimezisBlurViewSdk31Plus"
            intensity={64}
            blurReductionFactor={3}
            tint="dark"
            style={{ width: '100%' }}
          >
            <LiquidGlassSheen
              radius={30}
              tint={pillColor}
              rimTop={theme.glassRimTop}
              rimSide={theme.glassRimSide}
              strength={1.05}
            />
            {tabRow}
          </BlurView>
        ) : (
          <>
            <LiquidGlassSheen
              radius={30}
              tint={pillColor}
              rimTop={theme.glassRimTop}
              rimSide={theme.glassRimSide}
              strength={1.05}
            />
            {tabRow}
          </>
        )}
      </View>
    </View>
  );
}

export type LiquidSegmentItem<T extends string> = {
  key: T;
  label: string;
  icon?: IconName;
  color?: string;
};

export function LiquidSegmentControl<T extends string>({
  items,
  activeKey,
  onChange,
  compact = false,
  inModal = false,
  style,
}: {
  items: readonly LiquidSegmentItem<T>[];
  activeKey: T;
  onChange: (key: T) => void;
  compact?: boolean;
  inModal?: boolean;
  style?: StyleProp<ViewStyle>;
}): React.ReactElement {
  const { theme } = useApp();
  const ctxTarget = useBlurTarget();
  const blurTarget = inModal ? undefined : ctxTarget;
  const [width, setWidth] = useState(0);
  const [slots, setSlots] = useState<Record<string, { x: number; width: number }>>({});

  const glass = theme.useBlur;
  const count = Math.max(1, items.length);
  const rawIdx = items.findIndex((i) => i.key === activeKey);
  const activeIdx = rawIdx >= 0 ? rawIdx : 0;
  const activeItem = items[activeIdx];
  const pad = compact ? 3 : 4;
  const innerWidth = Math.max(0, width - pad * 2);
  const fallbackSlotW = innerWidth / count;
  const measuredSlot = activeItem ? slots[activeItem.key] : undefined;
  const targetSlotX = measuredSlot ? measuredSlot.x : pad + activeIdx * fallbackSlotW;
  const bubbleW = measuredSlot ? measuredSlot.width : fallbackSlotW;
  const itemKeySig = items.map((i) => i.key).join(',');

  const tx = useRef(new Animated.Value(0)).current;
  const stretchX = useRef(new Animated.Value(1)).current;
  const initializedRef = useRef(false);
  const lastShapeRef = useRef('');
  const animRef = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => {
    if (bubbleW <= 0) return;
    const shapeKey = `${itemKeySig}|${glass ? 1 : 0}|${Math.round(width)}`;
    const shapeChanged = lastShapeRef.current !== shapeKey;
    lastShapeRef.current = shapeKey;

    if (!initializedRef.current || shapeChanged) {
      animRef.current?.stop();
      tx.setValue(targetSlotX);
      stretchX.setValue(1);
      initializedRef.current = true;
      return;
    }

    animRef.current?.stop();
    const anim = Animated.parallel([
      Animated.spring(tx, {
        toValue: targetSlotX,
        damping: 17,
        stiffness: 230,
        mass: 0.8,
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.timing(stretchX, { toValue: 1.1, duration: 75, useNativeDriver: true }),
        Animated.spring(stretchX, { toValue: 1, damping: 13, stiffness: 270, useNativeDriver: true }),
      ]),
    ]);
    animRef.current = anim;
    anim.start();
  }, [activeKey, bubbleW, targetSlotX, itemKeySig, glass, width, tx, stretchX]);

  const onLayout = (ev: LayoutChangeEvent) => {
    const w = ev.nativeEvent.layout.width;
    if (Math.abs(w - width) > 0.5) setWidth(w);
  };

  const onSegLayout = (key: string, ev: LayoutChangeEvent) => {
    const { x, width: sw } = ev.nativeEvent.layout;
    setSlots((prev) => {
      const cur = prev[key];
      if (cur && Math.abs(cur.x - x) < 0.5 && Math.abs(cur.width - sw) < 0.5) return prev;
      return { ...prev, [key]: { x, width: sw } };
    });
  };

  const pillColor = activeItem?.color ?? theme.accent;
  const isWhitePill = pillColor.toUpperCase() === '#FFFFFF';
  const radius = glass ? 999 : theme.pillRadius > 20 ? 999 : 13;
  const innerRadius = glass ? 999 : Math.max(8, radius - 3);
  const pillBg = glass
    ? isWhitePill
      ? 'rgba(255,255,255,0.19)'
      : hexToRgba(pillColor, 0.25)
    : pillColor;
  const pillBorderTop = glass ? 'rgba(255,255,255,0.72)' : 'rgba(255,255,255,0.35)';
  const pillBorderLeft = glass
    ? isWhitePill
      ? 'rgba(255,255,255,0.44)'
      : hexToRgba(pillColor, 0.68)
    : 'rgba(255,255,255,0.30)';
  const pillBorderRight = glass
    ? isWhitePill
      ? 'rgba(255,255,255,0.22)'
      : hexToRgba(pillColor, 0.40)
    : 'rgba(255,255,255,0.24)';
  const pillBorderBottom = glass
    ? isWhitePill
      ? 'rgba(255,255,255,0.32)'
      : hexToRgba(pillColor, 0.56)
    : 'rgba(255,255,255,0.28)';
  const textOnPill = glass
    ? '#FFFFFF'
    : activeItem?.color && activeItem.color !== theme.accent
      ? '#090D12'
      : theme.onAccent;

  const row = (
    <View
      style={{
        flexDirection: 'row',
        padding: pad,
        position: 'relative',
        minHeight: compact ? 38 : 42,
        alignItems: 'center',
        zIndex: 5,
      }}
    >
      {bubbleW > 0 && (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            top: pad,
            bottom: pad,
            width: bubbleW,
            borderRadius: innerRadius,
            backgroundColor: pillBg,
            borderTopWidth: glass ? 1.35 : 0,
            borderLeftWidth: glass ? 1.1 : 0,
            borderRightWidth: glass ? 0.7 : 0,
            borderBottomWidth: glass ? 0.9 : 0,
            borderTopColor: pillBorderTop,
            borderLeftColor: pillBorderLeft,
            borderRightColor: pillBorderRight,
            borderBottomColor: pillBorderBottom,
            overflow: 'hidden',
            transform: [{ translateX: tx }, { scaleX: stretchX }],
            zIndex: 1,
          }}
        >
          {glass && (
            <LiquidBubbleSheen
              radius={innerRadius === 999 ? 22 : innerRadius}
              tint={pillColor}
              isWhite={isWhitePill}
            />
          )}
        </Animated.View>
      )}
      {items.map((item) => {
        const on = item.key === activeKey;
        const fg = on ? textOnPill : theme.textMuted;
        return (
          <Pressable
            key={item.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onLayout={(ev) => onSegLayout(item.key, ev)}
            onPress={() => onChange(item.key)}
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 5,
              paddingHorizontal: 6,
              minHeight: compact ? 32 : 34,
              zIndex: 3,
            }}
          >
            {item.icon ? (
              <AppIcon name={item.icon} size={compact ? 13 : 14} color={fg} strokeWidth={on ? 2.3 : 1.9} />
            ) : null}
            <Text
              numberOfLines={1}
              style={{
                color: fg,
                fontSize: compact ? 12 : 12.5,
                fontWeight: on ? '900' : '700',
              }}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <View
      onLayout={onLayout}
      accessibilityRole="tablist"
      style={[
        {
          borderRadius: radius,
          borderWidth: 1,
          borderColor: theme.border,
          backgroundColor: inModal
            ? glass
              ? hexToRgba(theme.modalCardBg, 0.9)
              : theme.modalCardBg
            : glass
              ? blurTarget
                ? 'rgba(255,255,255,0.08)'
                : 'rgba(20,25,35,0.85)'
              : theme.card,
          overflow: 'hidden',
        },
        style,
      ]}
    >
      {glass && blurTarget ? (
        <BlurView
          blurTarget={blurTarget}
          blurMethod="dimezisBlurViewSdk31Plus"
          intensity={44}
          blurReductionFactor={3}
          tint="dark"
          style={{ width: '100%' }}
        >
          <LiquidGlassSheen radius={radius === 999 ? 22 : radius} tint={pillColor} strength={0.8} />
          {row}
        </BlurView>
      ) : (
        <>
          {glass && (
            <LiquidGlassSheen radius={radius === 999 ? 22 : radius} tint={pillColor} strength={0.75} />
          )}
          {row}
        </>
      )}
    </View>
  );
}
