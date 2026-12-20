import type { ColorSchemeId, Locale, ThemeId, UiStyleId } from '@forma/domain/preferences';

export type BackdropPattern = 'dots' | 'mesh' | 'arcs' | 'glass' | 'waves' | 'none';

export type AppTheme = {
  id: ThemeId;
  uiStyle: UiStyleId;
  colorScheme: ColorSchemeId;
  name: Record<Locale, string>;
  subtitle: Record<Locale, string>;
  statusBar: 'light' | 'dark';
  isDark: boolean;
  useBlur: boolean;
  cardRadius: number;
  pillRadius: number;
  borderWidth: number;
  pattern: BackdropPattern;
  patternColor: string;
  glowColor: string;
  blobColors: readonly [string, string, string];
  bg: string;
  card: string;
  cardElevated: string;
  modalSurface: string;
  modalCardBg: string;
  glassRimTop: string;
  glassRimSide: string;
  surface: string;
  surfaceSubtle: string;
  navBg: string;
  border: string;
  borderSubtle: string;
  text: string;
  textMuted: string;
  textDim: string;
  accent: string;
  accentSoft: string;
  accentBorder: string;
  onAccent: string;
  foodAccent: string;
  recipeAccent: string;
  pantryAccent: string;
  gymAccent: string;
  growthAccent: string;
  recoveryFresh: string;
  recoveryMid: string;
  recoveryHigh: string;
  rarity: {
    common: string;
    rare: string;
    epic: string;
    legendary: string;
    mythic: string;
  };
  protein: string;
  carbs: string;
  fat: string;
  calcium: string;
  info: string;
  warn: string;
  warnBg: string;
  danger: string;
  dangerBg: string;
  dangerBorder: string;
  overlay: string;
  previewSwatches: readonly [string, string, string];
};

export const UI_STYLES: Record<
  UiStyleId,
  {
    id: UiStyleId;
    name: string;
    subtitle: string;
    cardRadius: number;
    pillRadius: number;
    borderWidth: number;
    useBlur: boolean;
    pattern: BackdropPattern;
  }
> = {
  liquid_glass: {
    id: 'liquid_glass',
    name: 'Apple Liquid Glass',
    subtitle: 'Skleněný blur · iOS 26',
    cardRadius: 26,
    pillRadius: 999,
    borderWidth: 1.2,
    useBlur: true,
    pattern: 'glass',
  },
  spotify: {
    id: 'spotify',
    name: 'Spotify',
    subtitle: 'Měkké karty · ambient',
    cardRadius: 18,
    pillRadius: 999,
    borderWidth: 1,
    useBlur: false,
    pattern: 'waves',
  },
  tiktok: {
    id: 'tiktok',
    name: 'TikTok',
    subtitle: 'Čistý kontrast · ostrý',
    cardRadius: 16,
    pillRadius: 12,
    borderWidth: 1,
    useBlur: false,
    pattern: 'dots',
  },
  youtube: {
    id: 'youtube',
    name: 'YouTube',
    subtitle: 'Moderní karty · linky',
    cardRadius: 14,
    pillRadius: 999,
    borderWidth: 1,
    useBlur: false,
    pattern: 'arcs',
  },
};

export const COLOR_SCHEMES: Record<
  ColorSchemeId,
  {
    id: ColorSchemeId;
    name: string;
    bg: string;
    cardBase: string;
    elevatedBase: string;
    modalSurface: string;
    modalCardBg: string;
    accent: string;
    accentSoft: string;
    accentBorder: string;
    onAccent: string;
    blobs: readonly [string, string, string];
    food: string;
    recipe: string;
    pantry: string;
    growth: string;
  }
> = {
  graphite: {
    id: 'graphite',
    name: 'Graphite',
    bg: '#06070A',
    cardBase: '#12141A',
    elevatedBase: '#1A1D25',
    modalSurface: '#151820',
    modalCardBg: '#20242E',
    accent: '#FFFFFF',
    accentSoft: 'rgba(255, 255, 255, 0.14)',
    accentBorder: 'rgba(255, 255, 255, 0.36)',
    onAccent: '#090B0E',
    blobs: ['#334155', '#1E293B', '#475569'],
    food: '#34D399',
    recipe: '#FB923C',
    pantry: '#60A5FA',
    growth: '#2DD4BF',
  },
  boreal: {
    id: 'boreal',
    name: 'Boreal',
    bg: '#050C0A',
    cardBase: '#0F1A17',
    elevatedBase: '#152520',
    modalSurface: '#101C18',
    modalCardBg: '#192B26',
    accent: '#34D399',
    accentSoft: 'rgba(52, 211, 153, 0.18)',
    accentBorder: 'rgba(52, 211, 153, 0.45)',
    onAccent: '#031912',
    blobs: ['#059669', '#0D9488', '#1D4ED8'],
    food: '#4ADE80',
    recipe: '#FBBF24',
    pantry: '#38BDF8',
    growth: '#2DD4BF',
  },
  aqua: {
    id: 'aqua',
    name: 'Aqua',
    bg: '#050A14',
    cardBase: '#0E1726',
    elevatedBase: '#162238',
    modalSurface: '#101A2B',
    modalCardBg: '#1A283F',
    accent: '#38BDF8',
    accentSoft: 'rgba(56, 189, 248, 0.18)',
    accentBorder: 'rgba(56, 189, 248, 0.48)',
    onAccent: '#03131E',
    blobs: ['#2563EB', '#06B6D4', '#4F46E5'],
    food: '#34D399',
    recipe: '#FB923C',
    pantry: '#38BDF8',
    growth: '#22D3EE',
  },
  aether: {
    id: 'aether',
    name: 'Aether',
    bg: '#090612',
    cardBase: '#161124',
    elevatedBase: '#201836',
    modalSurface: '#171128',
    modalCardBg: '#241B3B',
    accent: '#C084FC',
    accentSoft: 'rgba(192, 132, 252, 0.18)',
    accentBorder: 'rgba(192, 132, 252, 0.46)',
    onAccent: '#130521',
    blobs: ['#7C3AED', '#DB2777', '#2563EB'],
    food: '#34D399',
    recipe: '#F472B6',
    pantry: '#818CF8',
    growth: '#38BDF8',
  },
  liminal: {
    id: 'liminal',
    name: 'Liminal',
    bg: '#0C0906',
    cardBase: '#1A140F',
    elevatedBase: '#241C14',
    modalSurface: '#1B150F',
    modalCardBg: '#2A2118',
    accent: '#FBBF24',
    accentSoft: 'rgba(251, 191, 36, 0.18)',
    accentBorder: 'rgba(251, 191, 36, 0.46)',
    onAccent: '#1C1102',
    blobs: ['#D97706', '#EA580C', '#0284C7'],
    food: '#4ADE80',
    recipe: '#FB923C',
    pantry: '#FBBF24',
    growth: '#2DD4BF',
  },
};

export function resolveTheme(uiStyle: UiStyleId, colorScheme: ColorSchemeId): AppTheme {
  const st = UI_STYLES[uiStyle] ?? UI_STYLES.tiktok;
  const cs = COLOR_SCHEMES[colorScheme] ?? COLOR_SCHEMES.graphite;
  const glass = st.id === 'liquid_glass';

  return {
    id: glass ? 'apple_glass' : 'forma_balanced',
    uiStyle: st.id,
    colorScheme: cs.id,
    name: { cs: `${st.name} · ${cs.name}`, en: `${st.name} · ${cs.name}` },
    subtitle: { cs: st.subtitle, en: st.subtitle },
    statusBar: 'light',
    isDark: true,
    useBlur: st.useBlur,
    cardRadius: st.cardRadius,
    pillRadius: st.pillRadius,
    borderWidth: st.borderWidth,
    pattern: st.pattern,
    patternColor: glass ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.048)',
    glowColor: cs.blobs[0] + '33',
    blobColors: cs.blobs,
    bg: cs.bg,
    card: glass ? 'rgba(255, 255, 255, 0.10)' : cs.cardBase,
    cardElevated: glass ? 'rgba(255, 255, 255, 0.15)' : cs.elevatedBase,
    // Always 100% opaque surface for bottom sheets, pickers & dialogs so text NEVER bleeds through.
    modalSurface: cs.modalSurface,
    modalCardBg: cs.modalCardBg,
    glassRimTop: 'rgba(255, 255, 255, 0.40)',
    glassRimSide: 'rgba(255, 255, 255, 0.16)',
    surface: glass ? 'rgba(255, 255, 255, 0.14)' : cs.elevatedBase,
    surfaceSubtle: glass ? 'rgba(255, 255, 255, 0.075)' : cs.bg + 'CC',
    navBg: glass ? cs.bg + 'E0' : cs.bg + 'F5',
    border: glass ? 'rgba(255, 255, 255, 0.28)' : 'rgba(255, 255, 255, 0.11)',
    borderSubtle: glass ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.07)',
    text: '#F9FBFF',
    textMuted: glass ? '#D0DCED' : '#9FA9BA',
    textDim: glass ? '#8F9FB8' : '#656F82',
    accent: cs.accent,
    accentSoft: cs.accentSoft,
    accentBorder: cs.accentBorder,
    onAccent: cs.onAccent,
    foodAccent: cs.food,
    recipeAccent: cs.recipe,
    pantryAccent: cs.pantry,
    gymAccent: cs.accent,
    growthAccent: cs.growth,
    recoveryFresh: '#22C55E',
    recoveryMid: '#F59E0B',
    recoveryHigh: '#EF4444',
    rarity: {
      common: '#94A3B8',
      rare: '#38BDF8',
      epic: '#C084FC',
      legendary: '#FBBF24',
      mythic: '#F472B6',
    },
    protein: '#FB7185',
    carbs: '#38BDF8',
    fat: '#FBBF24',
    calcium: '#E2E8F0',
    info: '#60A5FA',
    warn: '#F59E0B',
    warnBg: 'rgba(245, 158, 11, 0.16)',
    danger: '#FB7185',
    dangerBg: 'rgba(244, 63, 94, 0.18)',
    dangerBorder: 'rgba(244, 63, 94, 0.44)',
    overlay: 'rgba(2, 5, 11, 0.82)',
    previewSwatches: [cs.bg, cs.blobs[0], cs.accent],
  };
}

// Backwards-compatible map for legacy callers
export const THEMES: Record<ThemeId, AppTheme> = {
  forma_balanced: resolveTheme('tiktok', 'graphite'),
  apple_glass: resolveTheme('liquid_glass', 'aqua'),
  mono_noir: resolveTheme('tiktok', 'graphite'),
  amoled_lime: resolveTheme('spotify', 'boreal'),
  carbon_ice: resolveTheme('youtube', 'aqua'),
  obsidian_ember: resolveTheme('spotify', 'liminal'),
  slate_emerald: resolveTheme('youtube', 'boreal'),
  clean_light: resolveTheme('liquid_glass', 'aether'),
};

export function getTheme(id: ThemeId): AppTheme {
  return THEMES[id] ?? THEMES.forma_balanced;
}
