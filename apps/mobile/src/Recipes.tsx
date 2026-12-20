import { appAlert } from './DialogContext';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Linking,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ScreenProps } from '@forma/domain';
import {
  calcPantryMatch,
  calcRecipeMetrics,
  calcShoppingTotals,
  ING_LIST,
  INGS,
  MULTS,
  RECIPES,
  recipeDietFitScore,
  recipeMatchesExclusions,
  type IngId,
  type PlannerState,
  type PriceCfg,
  type RatingTag,
  type Recipe,
  type RecipeRating,
  type SwipeRecord,
} from '@forma/domain/recipes';
import { rankRecipesForDeck, buildTasteProfile, type RankedRecipe } from '@forma/domain/recommender';
import {
  energyUnitLabel,
  formatDecimal,
  formatEnergyValue,
  formatMoney,
} from '@forma/domain/preferences';
import { useApp } from './AppContext';
import { FoodThumb } from './FoodIllustration';
import { guide } from './guide';
import { AppIcon } from './icons';
import {
  MacroBadgeRow,
  MacroPieChart,
  NutrientTileGrid,
  type MacroBadgeItem,
  type NutrientTileItem,
} from './NutritionWidgets';
import type { AppTheme } from './theme';

type ViewMode = 'deck' | 'all' | 'shop';

const EMPTY_STATE: PlannerState = {
  remKcal: '',
  remProt: '',
  budget: '',
  favs: [],
  selected: {},
  prices: {},
  ratings: [],
  swipes: [],
  pantryOnly: false,
};

const RATING_TAGS: readonly { id: RatingTag; label: string }[] = [
  { id: 'tasty', label: 'Skvělá chuť' },
  { id: 'quick', label: 'Rychlé' },
  { id: 'filling', label: 'Zasytí' },
  { id: 'repeat', label: 'Opakovat' },
  { id: 'too_heavy', label: 'Moc těžké' },
  { id: 'expensive', label: 'Drahé' },
];

const VALID_RATING_TAGS = new Set<RatingTag>(RATING_TAGS.map((t) => t.id));

function parseNum(raw: string): number | null {
  const s = raw.trim().replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function getPrice(id: IngId, prices: PlannerState['prices']): PriceCfg {
  const custom = prices[id];
  return custom ? custom : { kc: INGS[id].defKc, g: INGS[id].defG };
}

function parseState(raw?: string): PlannerState {
  if (!raw) return EMPTY_STATE;
  try {
    const obj: unknown = JSON.parse(raw);
    if (!obj || typeof obj !== 'object') return EMPTY_STATE;
    const o = obj as Record<string, unknown>;
    const favs = Array.isArray(o.favs)
      ? o.favs.filter((x): x is IngId => typeof x === 'string' && x in INGS)
      : [];
    const selected: Record<string, number> = {};
    if (o.selected && typeof o.selected === 'object') {
      for (const [k, v] of Object.entries(o.selected as Record<string, unknown>)) {
        if (typeof v === 'number' && Number.isFinite(v) && v > 0) selected[k] = v;
      }
    }
    const prices: Partial<Record<IngId, PriceCfg>> = {};
    if (o.prices && typeof o.prices === 'object') {
      for (const [k, v] of Object.entries(o.prices as Record<string, unknown>)) {
        if (k in INGS && v && typeof v === 'object') {
          const pv = v as Record<string, unknown>;
          prices[k as IngId] = {
            kc: typeof pv.kc === 'number' && pv.kc > 0 ? pv.kc : null,
            g: typeof pv.g === 'number' && pv.g > 0 ? pv.g : null,
          };
        }
      }
    }
    const ratings: RecipeRating[] = Array.isArray(o.ratings)
      ? o.ratings
          .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
          .map((r) => {
            const stars = Number(r.stars);
            const validStars = ([1, 2, 3, 4, 5].includes(stars) ? stars : 3) as 1 | 2 | 3 | 4 | 5;
            const tags = Array.isArray(r.tags)
              ? r.tags.filter((t): t is RatingTag => typeof t === 'string' && VALID_RATING_TAGS.has(t as RatingTag))
              : [];
            return {
              recipeId: typeof r.recipeId === 'string' ? r.recipeId : '',
              stars: validStars,
              tags,
              at: typeof r.at === 'number' && Number.isFinite(r.at) ? r.at : 0,
            };
          })
          .filter((r) => r.recipeId.length > 0)
      : [];
    const swipes: SwipeRecord[] = Array.isArray(o.swipes)
      ? o.swipes
          .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
          .map((sw) => ({
            recipeId: typeof sw.recipeId === 'string' ? sw.recipeId : '',
            decision: sw.decision === 'like' ? ('like' as const) : ('pass' as const),
            at: typeof sw.at === 'number' && Number.isFinite(sw.at) ? sw.at : 0,
          }))
          .filter((sw) => sw.recipeId.length > 0)
          .slice(-200)
      : [];

    return {
      remKcal: typeof o.remKcal === 'string' ? o.remKcal : '',
      remProt: typeof o.remProt === 'string' ? o.remProt : '',
      budget: typeof o.budget === 'string' ? o.budget : '',
      favs,
      selected,
      prices,
      ratings,
      swipes,
      pantryOnly: Boolean(o.pantryOnly),
    };
  } catch {
    return EMPTY_STATE;
  }
}

function parsePantryStock(raw?: string): Partial<Record<IngId, number>> {
  if (!raw) return {};
  try {
    const obj = JSON.parse(raw) as { stock?: Record<string, unknown> };
    const out: Partial<Record<IngId, number>> = {};
    if (obj?.stock && typeof obj.stock === 'object') {
      for (const [k, v] of Object.entries(obj.stock)) {
        if (k in INGS && typeof v === 'number' && Number.isFinite(v) && v > 0) {
          out[k as IngId] = Math.round(v);
        }
      }
    }
    return out;
  } catch {
    return {};
  }
}

export default function Recipes(props: ScreenProps) {
  const { prefs, theme, profile, diet } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);

  const planner = useMemo(
    () => props.all.find((e) => e.kind === 'planner' && e.name === 'Plán'),
    [props.all],
  );
  const pantryPlanner = useMemo(
    () => props.all.find((e) => e.kind === 'planner' && e.name === 'Spíž v1'),
    [props.all],
  );
  const stock = useMemo(() => parsePantryStock(pantryPlanner?.settings), [pantryPlanner?.settings]);

  const [state, setState] = useState<PlannerState>(() => parseState(planner?.settings));
  const stateRef = useRef(state);
  stateRef.current = state;
  const [mode, setMode] = useState<ViewMode>('deck');
  const [targetSlot, setTargetSlot] = useState<'none' | 'b' | 'l' | 'd'>('l');
  const [mults, setMults] = useState<Record<string, number>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [deckHidden, setDeckHidden] = useState<string[]>([]);
  const [pinnedTopId, setPinnedTopId] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<
    { id: string; prevSelected: number | undefined; prevSwipes: SwipeRecord[] }[]
  >([]);
  const [feedback, setFeedback] = useState<{ type: 'like' | 'pass' | 'undo'; text: string } | null>(null);
  const [ratingTarget, setRatingTarget] = useState<Recipe | null>(null);
  const [ratingStars, setRatingStars] = useState<1 | 2 | 3 | 4 | 5>(5);
  const [ratingTags, setRatingTags] = useState<RatingTag[]>([]);
  const [webOpen, setWebOpen] = useState(false);
  const [webQuery, setWebQuery] = useState('steak');
  const [webBusy, setWebBusy] = useState(false);
  const [webError, setWebError] = useState('');
  const [webHits, setWebHits] = useState<
    { id: string; name: string; category: string; area: string; thumb: string; instructions: string; ingredients: string[] }[]
  >([]);

  const searchWebRecipes = async (qOverride?: string) => {
    const q = (qOverride ?? webQuery).trim();
    if (!q) return;
    setWebQuery(q);
    setWebBusy(true);
    setWebError('');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 10000);
    try {
      const res = await fetch(
        'https://www.themealdb.com/api/json/v1/1/search.php?s=' + encodeURIComponent(q),
        { signal: ctl.signal },
      );
      if (!res.ok) throw Error('Web error');
      const json = (await res.json()) as { meals?: Record<string, unknown>[] | null };
      const meals = Array.isArray(json?.meals) ? json.meals : [];
      const mapped = meals.slice(0, 12).map((m) => {
        const ings: string[] = [];
        for (let i = 1; i <= 12; i++) {
          const ing = typeof m[`strIngredient${i}`] === 'string' ? (m[`strIngredient${i}`] as string).trim() : '';
          const meas = typeof m[`strMeasure${i}`] === 'string' ? (m[`strMeasure${i}`] as string).trim() : '';
          if (ing) ings.push(meas ? `${ing} (${meas})` : ing);
        }
        const rawThumb = typeof m.strMealThumb === 'string' ? m.strMealThumb : '';
        return {
          id: String(m.idMeal ?? Math.random()),
          name: String(m.strMeal ?? 'Recept'),
          category: String(m.strCategory ?? ''),
          area: String(m.strArea ?? ''),
          thumb: rawThumb ? `${rawThumb}/preview` : '',
          instructions: String(m.strInstructions ?? '').slice(0, 520),
          ingredients: ings,
        };
      });
      setWebHits(mapped);
      if (mapped.length === 0) setWebError('Nic nenalezeno. Zkus anglické slovo (např. steak, salmon, eggs).');
    } catch {
      setWebError('Online vyhledávání receptů je nedostupné. Zobrazuji lokální recepty v aplikaci.');
      setWebHits([]);
    } finally {
      clearTimeout(timer);
      setWebBusy(false);
    }
  };

  const lastSavedRef = useRef<string | undefined>(planner?.settings);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<null | (() => void)>(null);
  const pan = useRef(new Animated.ValueXY()).current;

  useEffect(() => {
    if (planner?.settings && planner.settings !== lastSavedRef.current) {
      lastSavedRef.current = planner.settings;
      setState(parseState(planner.settings));
    }
  }, [planner?.settings]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      pending.current?.();
    };
  }, []);

  const commit = (next: PlannerState, immediate = false) => {
    stateRef.current = next;
    setState(next);
    const serialized = JSON.stringify(next);
    const run = () => {
      pending.current = null;
      lastSavedRef.current = serialized;
      void props
        .save({ kind: 'planner', name: 'Plán', settings: serialized, id: planner?.id })
        .catch(() => appAlert('Nepodařilo se uložit jídelníček.'));
    };
    pending.current = run;
    if (timerRef.current) clearTimeout(timerRef.current);
    if (immediate) run();
    else timerRef.current = setTimeout(run, 350);
  };

  const todayIntake = useMemo(() => {
    let kcal = 0;
    let prot = 0;
    let missing = 0;
    for (const e of props.entries) {
      if (e.kind !== 'food') continue;
      if (typeof e.qty === 'number' && typeof e.kcal === 'number') kcal += (e.kcal * e.qty) / 100;
      else missing++;
      if (typeof e.qty === 'number' && typeof e.protein === 'number') prot += (e.protein * e.qty) / 100;
    }
    return { kcal: Math.round(kcal), prot: Math.round(prot), missing };
  }, [props.entries]);

  const remKcal = parseNum(state.remKcal);
  const remProt = parseNum(state.remProt);
  const maxBudgetH = (() => {
    const b = parseNum(state.budget);
    return b !== null ? Math.round(b * 100) : null;
  })();

  const learnedProfile = useMemo(
    () => buildTasteProfile(state.ratings ?? [], state.swipes ?? [], [], RECIPES),
    [state.ratings, state.swipes],
  );

  const learnedIngredients = useMemo(() => {
    if (learnedProfile.ratedCount === 0 && learnedProfile.likedCount < 3) return [];
    return (Object.entries(learnedProfile.ingWeights) as [IngId, number][])
      .filter(([, w]) => w > 0.4)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([id]) => INGS[id]?.name)
      .filter((x): x is string => Boolean(x));
  }, [learnedProfile]);

  const ranked = useMemo(
    () =>
      rankRecipesForDeck(RECIPES, {
        mults,
        selected: state.selected,
        prices: state.prices,
        stock,
        ratings: state.ratings ?? [],
        swipes: state.swipes ?? [],
        favs: profile.favoriteIngIds,
        remKcal,
        remProt,
        maxBudgetH,
        pantryOnly: state.pantryOnly,
        locale: prefs.locale,
        dietId: profile.dietId,
        exclusions: profile.exclusions,
        maxPrepMins: profile.maxPrepMins,
        calcMetrics: calcRecipeMetrics,
        calcPantry: calcPantryMatch,
        calcDietFit: recipeDietFitScore,
        matchesExclusions: recipeMatchesExclusions,
      }),
    [mults, state, stock, remKcal, remProt, maxBudgetH, prefs.locale, profile],
  );

  const deck = useMemo(() => {
    const visible = ranked.filter((item) => !deckHidden.includes(item.recipe.id));
    if (pinnedTopId) {
      const idx = visible.findIndex((item) => item.recipe.id === pinnedTopId);
      if (idx > 0) {
        const pinned = visible[idx];
        return [pinned, ...visible.slice(0, idx), ...visible.slice(idx + 1)];
      }
    }
    return visible;
  }, [ranked, deckHidden, pinnedTopId]);
  const topCard = deck[0];

  const shopping = useMemo(
    () => calcShoppingTotals(state.selected, RECIPES, state.prices, stock),
    [state.selected, state.prices, stock],
  );

  const swipeDecision = (item: RankedRecipe, decision: 'like' | 'pass') => {
    const dir = decision === 'like' ? 1 : -1;
    Animated.timing(pan, {
      toValue: { x: dir * 420, y: 12 },
      duration: 210,
      useNativeDriver: true,
    }).start(() => {
      pan.setValue({ x: 0, y: 0 });
      const cur = stateRef.current;
      const prevSelected = cur.selected[item.recipe.id];
      const prevSwipes = [...(cur.swipes ?? [])];
      const nextSelected = { ...cur.selected };
      if (decision === 'like') nextSelected[item.recipe.id] = item.mult;
      const nextSwipes: SwipeRecord[] = [
        ...prevSwipes.slice(-199),
        { recipeId: item.recipe.id, decision, at: Date.now() },
      ];
      setPinnedTopId(null);
      setUndoStack((prev) => [...prev, { id: item.recipe.id, prevSelected, prevSwipes }]);
      setDeckHidden((prev) => (prev.includes(item.recipe.id) ? prev : [...prev, item.recipe.id]));
      const slotLabel = targetSlot === 'b' ? 'Snídaně' : targetSlot === 'l' ? 'Oběd' : targetSlot === 'd' ? 'Večeře' : '';
      if (decision === 'like' && targetSlot !== 'none') {
        const slotKey = `${props.day}:${targetSlot}`;
        let prevSpiz: { stock?: Record<string, number>; cooked?: Record<string, string>; choices?: Record<string, { recipeId?: string; mult?: number }> } = {};
        if (pantryPlanner?.settings) {
          try { prevSpiz = JSON.parse(pantryPlanner.settings); } catch { prevSpiz = {}; }
        }
        const nextSpiz = {
          stock: prevSpiz.stock ?? {},
          cooked: prevSpiz.cooked ?? {},
          choices: { ...(prevSpiz.choices ?? {}), [slotKey]: { recipeId: item.recipe.id, mult: item.mult } },
        };
        void props.save({ id: pantryPlanner?.id, kind: 'planner', name: 'Spíž v1', settings: JSON.stringify(nextSpiz) }).catch(() => {});
      }
      setFeedback(
        decision === 'like'
          ? {
              type: 'like',
              text: slotLabel
                ? `Přijato: ${item.recipe.name} → zapsáno do týdne (${slotLabel})`
                : `Přijato: ${item.recipe.name} → přidáno do Mého výběru`,
            }
          : { type: 'pass', text: `Přeskočeno: ${item.recipe.name}` },
      );
      commit({ ...cur, selected: nextSelected, swipes: nextSwipes }, true);
    });
  };

  const handleUndo = () => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    pan.setValue({ x: 0, y: 0 });
    const cur = stateRef.current;
    setUndoStack((prev) => prev.slice(0, -1));
    setDeckHidden((prev) => prev.filter((id) => id !== last.id));
    setPinnedTopId(last.id);
    const restored = RECIPES.find((r) => r.id === last.id);
    const keptInSelection = Boolean(cur.selected[last.id]);
    setFeedback({
      type: 'undo',
      text: restored
        ? keptInSelection
          ? `Znovu zobrazeno: ${restored.name} (zůstává v Mém výběru)`
          : `Znovu zobrazeno: ${restored.name}`
        : 'Předchozí karta vrácena k prohlédnutí',
    });
    commit({ ...cur, swipes: last.prevSwipes }, true);
  };

  const topCardRef = useRef<RankedRecipe | undefined>(topCard);
  topCardRef.current = topCard;
  const swipeRef = useRef(swipeDecision);
  swipeRef.current = swipeDecision;

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderMove: Animated.event([null, { dx: pan.x, dy: pan.y }], {
          useNativeDriver: false,
        }),
        onPanResponderRelease: (_, g) => {
          const current = topCardRef.current;
          if (!current) {
            Animated.spring(pan, { toValue: { x: 0, y: 0 }, useNativeDriver: true }).start();
            return;
          }
          if (g.dx > 95) {
            swipeRef.current(current, 'like');
          } else if (g.dx < -95) {
            swipeRef.current(current, 'pass');
          } else {
            Animated.spring(pan, { toValue: { x: 0, y: 0 }, useNativeDriver: true }).start();
          }
        },
      }),
    [pan],
  );

  const rotate = pan.x.interpolate({
    inputRange: [-220, 0, 220],
    outputRange: ['-9deg', '0deg', '9deg'],
    extrapolate: 'clamp',
  });
  const likeOpacity = pan.x.interpolate({
    inputRange: [25, 110],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const passOpacity = pan.x.interpolate({
    inputRange: [-110, -25],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  const openRating = (recipe: Recipe, existing?: RecipeRating) => {
    setRatingTarget(recipe);
    setRatingStars(existing?.stars ?? 5);
    setRatingTags(existing?.tags ?? []);
  };

  const saveRating = () => {
    if (!ratingTarget) return;
    const entry: RecipeRating = {
      recipeId: ratingTarget.id,
      stars: ratingStars,
      tags: ratingTags,
      at: Date.now(),
    };
    const nextRatings = [...(state.ratings ?? []).filter((r) => r.recipeId !== ratingTarget.id), entry];
    commit({ ...state, ratings: nextRatings }, true);
    setRatingTarget(null);
  };

  const toggleSelect = (id: string, mult: number) => {
    const selected = { ...state.selected };
    if (selected[id]) delete selected[id];
    else selected[id] = mult;
    commit({ ...state, selected }, true);
  };

  const setMult = (id: string, mult: number) => {
    setMults((prev) => ({ ...prev, [id]: mult }));
    if (state.selected[id]) {
      commit({ ...state, selected: { ...state.selected, [id]: mult } }, true);
    }
  };

  const updatePrice = (id: IngId, field: 'kc' | 'g', text: string) => {
    const prev = getPrice(id, state.prices);
    const nextCfg: PriceCfg = { ...prev, [field]: parseNum(text) };
    commit({ ...state, prices: { ...state.prices, [id]: nextCfg } }, false);
  };

  const logRecipe = (item: RankedRecipe) => {
    const { recipe, mult, calc } = item;
    props.add('food', {
      name: mult === 1 ? recipe.name : `${recipe.name} (${mult}×)`,
      qty: calc.grams,
      unit: 'g',
      kcal: calc.per100.kcal,
      protein: calc.per100.p,
      carbs: calc.per100.c,
      fat: calc.per100.f,
      calcium: calc.per100.ca,
      cost: calc.costH ?? undefined,
      recipeId: recipe.id,
      source: 'Odhad receptu',
    });
  };

  const togglePantryOnly = () => {
    const next = !state.pantryOnly;
    setDeckHidden([]);
    commit({ ...state, pantryOnly: next }, true);
  };

  const stockCount = Object.values(stock).filter((v) => (v ?? 0) > 0).length;
  const ratedCount = (state.ratings ?? []).length;
  const selectedCount = Object.keys(state.selected).length;
  const selectedItems = useMemo(
    () => ranked.filter((item) => Boolean(state.selected[item.recipe.id])),
    [ranked, state.selected],
  );

  return (
    <ScrollView style={s.root} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <View style={s.modeRow}>
        {(
          [
            ['deck', 'Výběr', 'heart'],
            ['all', `Všechny (${ranked.length})`, 'utensils'],
            ['shop', `Můj výběr (${selectedCount})`, 'bookmark'],
          ] as const
        ).map(([id, label, icon]) => {
          const active = mode === id;
          return (
            <Pressable
              key={id}
              onPress={() => setMode(id)}
              style={[s.modeBtn, active && { backgroundColor: theme.recipeAccent, borderColor: theme.recipeAccent }]}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <AppIcon name={icon} size={14} color={active ? theme.onAccent : theme.textMuted} />
              <Text style={[s.modeTxt, { color: active ? theme.onAccent : theme.textMuted }]}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={[s.card, { borderColor: diet.accent + '44' }]}>
        <View style={s.rowBetween}>
          <Text style={[s.h2, { color: diet.accent }]} numberOfLines={1}>
            Chytrý výběr · {diet.shortName[prefs.locale]}
          </Text>
          <Text style={s.muted}>{ratedCount} hodnoceno</Text>
        </View>
        <Text style={s.muted}>
          Dnes: {todayIntake.kcal} kcal · {todayIntake.prot} g bílkovin
        </Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable
            onPress={() => {
              setWebOpen(true);
              if (webHits.length === 0) void searchWebRecipes('steak');
            }}
            style={[
              s.pantryToggle,
              {
                flex: 1,
                justifyContent: 'center',
                minHeight: 40,
                borderColor: theme.recipeAccent + '66',
                backgroundColor: theme.recipeAccent + '1A',
              },
            ]}
          >
            <AppIcon name="search" size={14} color={theme.recipeAccent} />
            <Text style={{ fontSize: 12.5, fontWeight: '800', color: theme.recipeAccent }}>Hledat na webu</Text>
          </Pressable>
          <Pressable
            onPress={togglePantryOnly}
            style={[
              s.pantryToggle,
              { flex: 1, justifyContent: 'center', minHeight: 40 },
              state.pantryOnly && { backgroundColor: theme.recipeAccent, borderColor: theme.recipeAccent },
            ]}
          >
            <AppIcon name="box" size={14} color={state.pantryOnly ? theme.onAccent : theme.accent} />
            <Text
              style={{
                fontSize: 12.5,
                fontWeight: '800',
                color: state.pantryOnly ? theme.onAccent : theme.accent,
              }}
            >
              {state.pantryOnly ? 'Jen ze spíže' : `Ze spíže (${stockCount})`}
            </Text>
          </Pressable>
        </View>
        <View style={s.inputRow}>
          <View style={s.inputBox}>
            <Text style={s.lbl}>Zbývá kcal</Text>
            <TextInput
              style={s.input}
              value={state.remKcal}
              onChangeText={(v) => commit({ ...state, remKcal: v })}
              keyboardType="decimal-pad"
              placeholder="např. 650"
              placeholderTextColor={theme.textDim}
            />
          </View>
          <View style={s.inputBox}>
            <Text style={s.lbl}>Zbývá bílkovin</Text>
            <TextInput
              style={s.input}
              value={state.remProt}
              onChangeText={(v) => commit({ ...state, remProt: v })}
              keyboardType="decimal-pad"
              placeholder="např. 45 g"
              placeholderTextColor={theme.textDim}
            />
          </View>
          {prefs.visibility.prices && (
            <View style={s.inputBox}>
              <Text style={s.lbl}>Max Kč/porci</Text>
              <TextInput
                style={s.input}
                value={state.budget}
                onChangeText={(v) => commit({ ...state, budget: v })}
                keyboardType="decimal-pad"
                placeholder="bez limitu"
                placeholderTextColor={theme.textDim}
              />
            </View>
          )}
        </View>
      </View>

      {mode === 'deck' && (
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {([
              ['b', 'Snídaně'],
              ['l', 'Oběd'],
              ['d', 'Večeře'],
              ['none', 'Jen výběr'],
            ] as const).map(([key, label]) => {
              const on = targetSlot === key;
              return (
                <Pressable
                  key={key}
                  onPress={() => setTargetSlot(key)}
                  style={[
                    s.modeBtn,
                    { minHeight: 36 },
                    on && { backgroundColor: theme.foodAccent, borderColor: theme.foodAccent },
                  ]}
                >
                  <Text style={{ fontSize: 12, fontWeight: '800', color: on ? '#09110D' : theme.textMuted }}>
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {(feedback || selectedCount > 0) && (
            <Pressable
              onPress={() => setMode('shop')}
              style={[
                s.feedbackBar,
                feedback?.type === 'like' && { borderColor: theme.accentBorder, backgroundColor: theme.accentSoft },
                feedback?.type === 'pass' && { borderColor: theme.dangerBorder, backgroundColor: theme.dangerBg },
              ]}
              accessibilityRole="button"
            >
              <AppIcon
                name={feedback?.type === 'pass' ? 'close' : feedback?.type === 'undo' ? 'undo' : 'bookmark'}
                size={14}
                color={feedback?.type === 'pass' ? theme.danger : theme.accent}
              />
              <Text
                style={[
                  s.feedbackTxt,
                  { color: feedback?.type === 'pass' ? theme.danger : theme.text },
                ]}
                numberOfLines={2}
              >
                {feedback
                  ? feedback.text
                  : `Vybráno do jídelníčku: ${selectedCount} ${selectedCount === 1 ? 'recept' : selectedCount < 5 ? 'recepty' : 'receptů'}`}
              </Text>
              <Text style={s.feedbackLink}>Můj výběr ({selectedCount})</Text>
              <AppIcon name="chevronRight" size={14} color={theme.accent} />
            </Pressable>
          )}
          {topCard ? (
            <>
              <Animated.View
                {...panResponder.panHandlers}
                style={[
                  s.deckCard,
                  { transform: [{ translateX: pan.x }, { translateY: pan.y }, { rotate }] },
                ]}
              >
                <Animated.View style={[s.swipeStamp, s.likeStamp, { opacity: likeOpacity }]}>
                  <Text style={[s.stampTxt, { color: theme.accent }]}>PŘIJMOUT</Text>
                </Animated.View>
                <Animated.View style={[s.swipeStamp, s.passStamp, { opacity: passOpacity }]}>
                  <Text style={[s.stampTxt, { color: theme.danger }]}>PŘESKOČIT</Text>
                </Animated.View>

                <View style={s.deckHero}>
                  <FoodThumb image={topCard.recipe.image} category={topCard.recipe.category} size={90} />
                  <View style={{ flex: 1, gap: 5 }}>
                    <View style={s.pillRow}>
                      <View style={s.tagPill}>
                        <Text style={s.tagTxt}>{topCard.recipe.tag}</Text>
                      </View>
                      <View style={s.tagPill}>
                        <AppIcon name="timer" size={11} color={theme.textMuted} />
                        <Text style={s.tagTxt}>{topCard.recipe.mins} min</Text>
                      </View>
                      <View
                        style={[
                          s.tagPill,
                          topCard.pantry.canCookNow && {
                            backgroundColor: theme.accentSoft,
                            borderColor: theme.accentBorder,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            s.tagTxt,
                            topCard.pantry.canCookNow && { color: theme.accent },
                          ]}
                        >
                          Spíž {topCard.pantry.coveragePct} %
                        </Text>
                      </View>
                    </View>
                    <Text style={s.deckTitle}>{topCard.recipe.name}</Text>
                    {topCard.reasons.length > 0 && (
                      <View style={s.reasonRow}>
                        {topCard.reasons.map((reason) => (
                          <View key={reason} style={s.reasonChip}>
                            <AppIcon name="star" size={10} color={theme.accent} filled />
                            <Text style={s.reasonTxt}>{reason}</Text>
                          </View>
                        ))}
                      </View>
                    )}
                  </View>
                </View>

                <View style={s.pieRow}>
                  <MacroPieChart
                    size="md"
                    proteinG={topCard.calc.totP}
                    carbsG={topCard.calc.totC}
                    fatG={topCard.calc.totF}
                    centerValue={formatEnergyValue(topCard.calc.totKcal, prefs.units, prefs.locale)}
                    centerLabel={energyUnitLabel(prefs.units)}
                  />
                  <View style={{ flex: 1 }}>
                    <NutrientTileGrid
                      items={[
                        {
                          key: 'p',
                          icon: 'protein',
                          label: 'Bílkoviny',
                          value: `${formatDecimal(topCard.calc.totP, prefs.locale, 1)}\u00A0g`,
                          color: theme.protein,
                        },
                        {
                          key: 'c',
                          icon: 'carbs',
                          label: 'Sacharidy',
                          value: `${formatDecimal(topCard.calc.totC, prefs.locale, 1)}\u00A0g`,
                          color: theme.carbs,
                        },
                        {
                          key: 'f',
                          icon: 'fat',
                          label: 'Tuky',
                          value: `${formatDecimal(topCard.calc.totF, prefs.locale, 1)}\u00A0g`,
                          color: theme.fat,
                        },
                        ...(prefs.visibility.prices
                          ? [
                              {
                                key: 'cost',
                                icon: 'coin' as const,
                                label: 'Cena porce',
                                value:
                                  topCard.calc.costH !== null
                                    ? formatMoney(topCard.calc.costH, prefs.units, prefs.locale)
                                    : 'Neznámá',
                                color: theme.accent,
                                missing: topCard.calc.costH === null,
                              } satisfies NutrientTileItem,
                            ]
                          : prefs.visibility.micros
                            ? [
                                {
                                  key: 'ca',
                                  icon: 'calcium' as const,
                                  label: 'Vápník',
                                  value:
                                    topCard.calc.totCa !== null
                                      ? `${topCard.calc.totCa}\u00A0mg`
                                      : '—',
                                  color: theme.calcium,
                                  missing: topCard.calc.totCa === null,
                                } satisfies NutrientTileItem,
                              ]
                            : []),
                      ]}
                    />
                  </View>
                </View>

                <View style={s.multRow}>
                  {MULTS.map((m) => (
                    <Pressable
                      key={m}
                      onPress={() => setMult(topCard.recipe.id, m)}
                      style={[s.multBtn, topCard.mult === m && s.multOn]}
                    >
                      <Text style={[s.multTxt, topCard.mult === m && s.chipTxtOn]}>{m}×</Text>
                    </Pressable>
                  ))}
                  <Text style={[s.muted, { marginLeft: 'auto' }]}>{topCard.calc.grams} g</Text>
                </View>

                <View style={s.btnRow}>
                  <Pressable style={s.logBtn} onPress={() => logRecipe(topCard)}>
                    <Text style={s.logTxt}>Zapsat do deníku</Text>
                  </Pressable>
                  <Pressable
                    style={s.secBtn}
                    onPress={() => openRating(topCard.recipe, topCard.lastRating)}
                  >
                    <AppIcon name="star" size={14} color={theme.accent} filled={Boolean(topCard.lastRating)} />
                    <Text style={s.secTxt}>
                      {topCard.lastRating ? `${topCard.lastRating.stars}/5` : 'Hodnotit'}
                    </Text>
                  </Pressable>
                </View>

                <Pressable
                  style={s.expandBtn}
                  onPress={() =>
                    setExpanded((p) => ({
                      ...p,
                      [topCard.recipe.id]: !p[topCard.recipe.id],
                    }))
                  }
                >
                  <Text style={s.secTxt}>
                    {expanded[topCard.recipe.id] ? 'Skrýt suroviny a postup' : 'Suroviny a postup'}
                  </Text>
                </Pressable>

                {expanded[topCard.recipe.id] && (
                  <View style={s.detail}>
                    {topCard.recipe.items.map(([id, baseG]) => (
                      <View key={id} style={s.ingRow}>
                        <Text style={s.ingName}>
                          {INGS[id].name} · {Math.round(baseG * topCard.mult)} {INGS[id].unit}
                        </Text>
                        <Text style={s.ingVal}>
                          spíž {stock[id] ?? 0} {INGS[id].unit}
                        </Text>
                      </View>
                    ))}
                    <View style={s.safetyBox}>
                      <Text style={s.safetyTxt}>{topCard.recipe.safety}</Text>
                    </View>
                  </View>
                )}
              </Animated.View>

              <View style={s.actionDeck}>
                <Pressable
                  disabled={!undoStack.length}
                  onPress={handleUndo}
                  style={[s.circleBtn, !undoStack.length && { opacity: 0.35 }]}
                  accessibilityLabel="Vrátit předchozí kartu"
                >
                  <AppIcon name="undo" size={22} color={theme.text} />
                  <Text style={s.actionLbl}>Zpět</Text>
                </Pressable>
                <Pressable
                  onPress={() => swipeDecision(topCard, 'pass')}
                  style={[s.circleBtn, { borderColor: theme.dangerBorder, backgroundColor: theme.dangerBg }]}
                  accessibilityLabel="Odmítnout recept"
                >
                  <AppIcon name="close" size={24} color={theme.danger} strokeWidth={2.4} />
                  <Text style={[s.actionLbl, { color: theme.danger }]}>Odmítnout</Text>
                </Pressable>
                <Pressable
                  onPress={() => swipeDecision(topCard, 'like')}
                  style={[s.circleBtn, { borderColor: theme.accentBorder, backgroundColor: theme.accentSoft }]}
                  accessibilityLabel="Přijmout recept"
                >
                  <AppIcon name="check" size={24} color={theme.accent} strokeWidth={2.6} />
                  <Text style={[s.actionLbl, { color: theme.accent }]}>Přijmout</Text>
                </Pressable>
              </View>
              <Text style={[s.muted, { textAlign: 'center' }]}>
                Zbývá {deck.length} z {ranked.length} receptů · táhni kartou vlevo / vpravo
              </Text>
            </>
          ) : (
            <View style={s.card}>
              <Text style={s.h2}>Prošel jsi všechny recepty</Text>
              <Text style={s.muted}>
                Můžeš deck znovu projít se zapracovanými preferencemi, zobrazit všechny karty nebo hledat podle spíže.
              </Text>
              <View style={s.btnRow}>
                {undoStack.length > 0 && (
                  <Pressable style={s.secBtn} onPress={handleUndo}>
                    <AppIcon name="undo" size={15} color={theme.text} />
                    <Text style={s.secTxt}>Vrátit poslední</Text>
                  </Pressable>
                )}
                <Pressable style={s.logBtn} onPress={() => { setPinnedTopId(null); setDeckHidden([]); }}>
                  <Text style={s.logTxt}>Projít znovu</Text>
                </Pressable>
                <Pressable style={s.secBtn} onPress={() => setMode('shop')}>
                  <Text style={s.secTxt}>Můj výběr ({selectedCount})</Text>
                </Pressable>
              </View>
            </View>
          )}
        </View>
      )}

      {mode === 'all' && (
        <View style={{ gap: 10 }}>
          {learnedIngredients.length > 0 && (
            <View style={s.learnedBox}>
              <View style={s.rowBetween}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <AppIcon name="sparkles" size={14} color={theme.accent} />
                  <Text style={s.learnedTitle}>Naučeno z tvých výběrů</Text>
                </View>
                <Text style={s.muted}>{ratedCount} hodnoceno</Text>
              </View>
              <View style={s.pillRow}>
                {learnedIngredients.map((ingName) => (
                  <View key={ingName} style={s.reasonChip}>
                    <Text style={s.reasonTxt}>{ingName}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          {ranked.map((item) => {
            const { recipe: r, mult, calc, pantry, reasons, lastRating } = item;
            const isSel = Boolean(state.selected[r.id]);
            const isOpen = Boolean(expanded[r.id]);
            const badges: MacroBadgeItem[] = [
              { key: 'p', icon: 'protein', label: 'Bílkoviny', value: `${formatDecimal(calc.totP, prefs.locale, 1)} g`, color: theme.protein },
              { key: 'c', icon: 'carbs', label: 'Sacharidy', value: `${formatDecimal(calc.totC, prefs.locale, 1)} g`, color: theme.carbs },
              { key: 'f', icon: 'fat', label: 'Tuky', value: `${formatDecimal(calc.totF, prefs.locale, 1)} g`, color: theme.fat },
              { key: 'e', icon: 'flame', label: 'Energie', value: `${formatEnergyValue(calc.totKcal, prefs.units, prefs.locale)} ${energyUnitLabel(prefs.units)}`, color: theme.accent },
            ];
            return (
              <View key={r.id} style={[s.card, isSel && s.cardSel]}>
                <View style={s.deckHero}>
                  <FoodThumb image={r.image} category={r.category} size={64} />
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={s.title}>{r.name}</Text>
                    <View style={s.pillRow}>
                      <Text style={s.muted}>{r.tag} · {r.mins} min · spíž {pantry.coveragePct} %</Text>
                      {prefs.visibility.prices && (
                        <Text style={s.accentTxt}>
                          {calc.costH !== null ? formatMoney(calc.costH, prefs.units, prefs.locale) : 'Cena —'}
                        </Text>
                      )}
                    </View>
                    {reasons.length > 0 && (
                      <Text style={s.reasonInline}>{reasons.join(' · ')}</Text>
                    )}
                  </View>
                </View>

                <MacroBadgeRow
                  proteinG={calc.totP}
                  carbsG={calc.totC}
                  fatG={calc.totF}
                  items={badges}
                />

                <View style={s.multRow}>
                  {MULTS.map((m) => (
                    <Pressable key={m} onPress={() => setMult(r.id, m)} style={[s.multBtn, mult === m && s.multOn]}>
                      <Text style={[s.multTxt, mult === m && s.chipTxtOn]}>{m}×</Text>
                    </Pressable>
                  ))}
                  <Pressable onPress={() => toggleSelect(r.id, mult)} style={[s.actBtn, isSel && s.actOn]}>
                    <AppIcon name={isSel ? 'check' : 'cart'} size={13} color={isSel ? theme.onAccent : theme.text} />
                    <Text style={[s.actTxt, isSel && s.chipTxtOn]}>{isSel ? 'V plánu' : 'Do plánu'}</Text>
                  </Pressable>
                </View>

                <View style={s.btnRow}>
                  <Pressable style={s.logBtn} onPress={() => logRecipe(item)}>
                    <Text style={s.logTxt}>Zapsat</Text>
                  </Pressable>
                  <Pressable style={s.secBtn} onPress={() => openRating(r, lastRating)}>
                    <AppIcon name="star" size={13} color={theme.accent} filled={Boolean(lastRating)} />
                    <Text style={s.secTxt}>{lastRating ? `${lastRating.stars}/5` : 'Hodnotit'}</Text>
                  </Pressable>
                  <Pressable style={s.secBtn} onPress={() => setExpanded((p) => ({ ...p, [r.id]: !p[r.id] }))}>
                    <Text style={s.secTxt}>{isOpen ? 'Skrýt' : 'Postup'}</Text>
                  </Pressable>
                </View>

                {isOpen && (
                  <View style={s.detail}>
                    {r.items.map(([id, baseG]) => (
                      <View key={id} style={s.ingRow}>
                        <Text style={s.ingName}>
                          {INGS[id].name} · {Math.round(baseG * mult)} {INGS[id].unit}
                        </Text>
                        <Text style={s.ingVal}>~{INGS[id].kcal} kcal/100 {INGS[id].unit}</Text>
                      </View>
                    ))}
                    <Pressable style={[s.logBtn, { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 6 }]} onPress={() => guide(r.id, r.name)}>
                      <Text style={s.logTxt}>Podobný postup na webu</Text>
                      <AppIcon name="externalLink" size={13} color={theme.onAccent} />
                    </Pressable>
                    {r.steps.map((st, idx) => (
                      <Text key={idx} style={s.step}>{idx + 1}. {st}</Text>
                    ))}
                    <View style={s.safetyBox}>
                      <Text style={s.safetyTxt}>Bezpečnost potravin: {r.safety}</Text>
                    </View>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}

      {mode === 'shop' && (
        <View style={{ gap: 12 }}>
          <View style={s.card}>
            <View style={s.rowBetween}>
              <Text style={s.h2}>Vybraná jídla ({selectedCount})</Text>
              {selectedCount > 0 && (
                <Pressable onPress={() => commit({ ...state, selected: {} }, true)}>
                  <Text style={s.muted}>Vyčistit vše</Text>
                </Pressable>
              )}
            </View>
            <Text style={s.muted}>
              Sem se ukládají všechny recepty, které přijmeš ve Výběru nebo tlačítkem „Do plánu“.
            </Text>
            {selectedItems.length === 0 ? (
              <View style={s.emptySelection}>
                <Text style={s.muted}>Zatím žádné vybrané recepty. V záložce Výběr táhni kartou doprava.</Text>
                <Pressable style={[s.secBtn, { alignSelf: 'flex-start' }]} onPress={() => setMode('deck')}>
                  <Text style={s.secTxt}>Otevřít výběr receptů</Text>
                </Pressable>
              </View>
            ) : (
              selectedItems.map((item) => {
                const { recipe: r, mult, calc, lastRating } = item;
                return (
                  <View key={r.id} style={s.selectedCard}>
                    <View style={s.deckHero}>
                      <FoodThumb image={r.image} category={r.category} size={52} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={s.ingName}>{r.name}</Text>
                        <Text style={s.muted}>
                          {mult}× · {formatEnergyValue(calc.totKcal, prefs.units, prefs.locale)} {energyUnitLabel(prefs.units)} · {calc.totP} g bílkovin
                          {prefs.visibility.prices && calc.costH !== null
                            ? ` · ${formatMoney(calc.costH, prefs.units, prefs.locale)}`
                            : ''}
                        </Text>
                      </View>
                      <Pressable onPress={() => toggleSelect(r.id, mult)} hitSlop={8}>
                        <AppIcon name="close" size={16} color={theme.textMuted} />
                      </Pressable>
                    </View>
                    <View style={s.btnRow}>
                      <Pressable style={s.logBtn} onPress={() => logRecipe(item)}>
                        <Text style={s.logTxt}>Zapsat do deníku</Text>
                      </Pressable>
                      <Pressable style={s.secBtn} onPress={() => openRating(r, lastRating)}>
                        <AppIcon name="star" size={13} color={theme.accent} filled={Boolean(lastRating)} />
                        <Text style={s.secTxt}>{lastRating ? `${lastRating.stars}/5` : 'Hodnotit'}</Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })
            )}
          </View>

          <View style={s.card}>
            <View style={s.rowBetween}>
              <Text style={s.h2}>Nákupní seznam ({selectedCount})</Text>
            </View>
            {shopping.rows.length === 0 ? (
              <Text style={s.muted}>
                Přijmi recepty ve Výběru nebo je přidej tlačítkem „Do plánu“.
              </Text>
            ) : (
              <>
                {shopping.rows.map((row) => (
                  <View key={row.id} style={s.shopRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.ingName}>
                        {INGS[row.id].name} · potřeba {row.needG} {INGS[row.id].unit}
                      </Text>
                      <Text style={s.muted}>
                        {row.buyG === 0
                          ? `Pokryto ze spíže (${row.haveG} ${INGS[row.id].unit})`
                          : row.packs !== null && row.packG !== null
                            ? `Dokoupit ${row.packs}× balení (${row.packG} ${INGS[row.id].unit})`
                            : 'Balení nebo cena neuvedena'}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={s.accentTxt}>
                        {row.packedH !== null ? formatMoney(row.packedH, prefs.units, prefs.locale) : 'Neznámá'}
                      </Text>
                      <Text style={s.muted}>
                        spotřeba {row.consumedH !== null ? formatMoney(row.consumedH, prefs.units, prefs.locale) : '—'}
                      </Text>
                    </View>
                  </View>
                ))}
                <View style={s.sumBox}>
                  <View style={s.rowBetween}>
                    <Text style={s.muted}>Spotřebovaná část (plán)</Text>
                    <Text style={s.ingName}>{formatMoney(shopping.consumedH, prefs.units, prefs.locale)}</Text>
                  </View>
                  <View style={s.rowBetween}>
                    <Text style={s.muted}>K zaplacení (celá balení)</Text>
                    <Text style={s.accentTxt}>{formatMoney(shopping.packedH, prefs.units, prefs.locale)}</Text>
                  </View>
                  {shopping.unknownCount > 0 && (
                    <Text style={s.warn}>
                      Neúplný součet: {shopping.unknownCount} surovin bez ceny nebo velikosti balení.
                    </Text>
                  )}
                </View>
              </>
            )}
          </View>

          <View style={s.card}>
            <View style={s.rowBetween}>
              <Text style={s.h2}>Ceny surovin</Text>
              <Pressable onPress={() => commit({ ...state, prices: {} }, true)}>
                <Text style={s.accentTxt}>Obnovit</Text>
              </Pressable>
            </View>
            <Text style={s.muted}>
              Výchozí ceny jsou orientační odhad z běžných českých obchodů.
            </Text>
            {ING_LIST.map((ing) => {
              const p = getPrice(ing.id, state.prices);
              return (
                <View key={ing.id} style={s.priceRow}>
                  <Text style={[s.ingName, { flex: 1 }]}>{ing.name}</Text>
                  <TextInput
                    style={s.pInput}
                    defaultValue={p.kc !== null ? String(p.kc) : ''}
                    onChangeText={(v) => updatePrice(ing.id, 'kc', v)}
                    keyboardType="decimal-pad"
                    placeholder="Kč"
                    placeholderTextColor={theme.textDim}
                  />
                  <Text style={s.muted}>Kč /</Text>
                  <TextInput
                    style={s.pInput}
                    defaultValue={p.g !== null ? String(p.g) : ''}
                    onChangeText={(v) => updatePrice(ing.id, 'g', v)}
                    keyboardType="decimal-pad"
                    placeholder={ing.unit}
                    placeholderTextColor={theme.textDim}
                  />
                  <Text style={s.muted}>{ing.unit}</Text>
                </View>
              );
            })}
          </View>
        </View>
      )}

      <Modal visible={webOpen} animationType="slide" onRequestClose={() => setWebOpen(false)}>
        <SafeAreaView style={s.root} edges={['top', 'bottom']}>
          <View style={[s.rowBetween, { padding: 14, borderBottomWidth: 1, borderBottomColor: theme.border }]}>
            <Text style={[s.h2, { color: theme.recipeAccent }]}>Recepty z internetu</Text>
            <Pressable onPress={() => setWebOpen(false)} style={s.secBtn}>
              <Text style={s.secTxt}>Zavřít</Text>
            </Pressable>
          </View>
          <View style={{ padding: 14, gap: 10 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput
                value={webQuery}
                onChangeText={setWebQuery}
                onSubmitEditing={() => void searchWebRecipes()}
                placeholder="Např. steak, salmon, eggs..."
                placeholderTextColor={theme.textDim}
                style={[s.input, { flex: 1 }]}
                returnKeyType="search"
              />
              <Pressable
                style={[s.logBtn, { flex: 0, paddingHorizontal: 16, backgroundColor: theme.recipeAccent }]}
                onPress={() => void searchWebRecipes()}
                disabled={webBusy}
              >
                <Text style={s.logTxt}>{webBusy ? 'Hledám…' : 'Hledat'}</Text>
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {['Steak', 'Salmon', 'Eggs', 'Chicken', 'Omelette', 'Pork', 'Beef'].map((tag) => (
                <Pressable
                  key={tag}
                  onPress={() => void searchWebRecipes(tag.toLowerCase())}
                  style={[s.chip, webQuery.toLowerCase() === tag.toLowerCase() && { backgroundColor: theme.recipeAccent, borderColor: theme.recipeAccent }]}
                >
                  <Text style={[s.chipTxt, webQuery.toLowerCase() === tag.toLowerCase() && s.chipTxtOn]}>{tag}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <Pressable
              onPress={() => void Linking.openURL(`https://www.toprecepty.cz/vyhledavani/?q=${encodeURIComponent(webQuery.trim() || 'hovězí')}`)}
              style={[s.expandBtn, { flexDirection: 'row', justifyContent: 'center', gap: 6 }]}
            >
              <AppIcon name="externalLink" size={14} color={theme.recipeAccent} />
              <Text style={[s.secTxt, { color: theme.recipeAccent }]}>Otevřít české recepty na TopRecepty.cz</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 14, gap: 12, paddingBottom: 36 }}>
            {Boolean(webError) && <Text style={s.muted}>{webError}</Text>}
            {webHits.map((m) => (
              <View key={m.id} style={s.card}>
                <View style={s.deckHero}>
                  <FoodThumb image={m.thumb} category="mixed" size={76} />
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={s.title}>{m.name}</Text>
                    <Text style={s.muted}>{[m.category, m.area].filter(Boolean).join(' · ') || 'TheMealDB'}</Text>
                  </View>
                </View>
                {m.ingredients.length > 0 && (
                  <Text style={s.muted} numberOfLines={3}>Suroviny: {m.ingredients.join(', ')}</Text>
                )}
                {m.instructions ? <Text style={s.step} numberOfLines={6}>{m.instructions}</Text> : null}
                <Text style={[s.muted, { fontSize: 10.5 }]}>Zdroj: TheMealDB (veřejná databáze receptů a fotografií)</Text>
              </View>
            ))}
          </ScrollView>
        </SafeAreaView>
      </Modal>

      <Modal visible={Boolean(ratingTarget)} transparent animationType="fade" onRequestClose={() => setRatingTarget(null)}>
        <View style={s.modalOverlay}>
          <SafeAreaView style={s.ratingModal}>
            <Text style={s.h2}>Ohodnotit recept</Text>
            <Text style={s.muted}>{ratingTarget?.name}</Text>
            <View style={s.starRow}>
              {([1, 2, 3, 4, 5] as const).map((star) => (
                <Pressable key={star} onPress={() => setRatingStars(star)} style={s.starBtn}>
                  <AppIcon name="star" size={30} color={star <= ratingStars ? theme.accent : theme.textDim} filled={star <= ratingStars} />
                </Pressable>
              ))}
            </View>
            <View style={s.tagGrid}>
              {RATING_TAGS.map((tag) => {
                const on = ratingTags.includes(tag.id);
                return (
                  <Pressable
                    key={tag.id}
                    onPress={() =>
                      setRatingTags((prev) =>
                        on ? prev.filter((x) => x !== tag.id) : [...prev, tag.id],
                      )
                    }
                    style={[s.chip, on && s.chipOn]}
                  >
                    <Text style={[s.chipTxt, on && s.chipTxtOn]}>{tag.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={s.btnRow}>
              <Pressable style={s.secBtn} onPress={() => setRatingTarget(null)}>
                <Text style={s.secTxt}>Zrušit</Text>
              </Pressable>
              <Pressable style={s.logBtn} onPress={saveRating}>
                <Text style={s.logTxt}>Uložit a naučit</Text>
              </Pressable>
            </View>
          </SafeAreaView>
        </View>
      </Modal>
    </ScrollView>
  );
}

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' },
    content: { padding: 14, paddingBottom: 42, gap: 12 },
    modeRow: { flexDirection: 'row', gap: 7 },
    modeBtn: {
      flex: 1,
      minHeight: 42,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.card,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    modeTxt: { fontSize: 12.5, fontWeight: '800' },
    card: {
      backgroundColor: theme.card,
      borderRadius: 18,
      padding: 14,
      borderWidth: 1,
      borderColor: theme.border,
      gap: 10,
    },
    cardSel: { borderColor: theme.accent },
    deckCard: {
      backgroundColor: theme.card,
      borderRadius: 22,
      padding: 16,
      borderWidth: 1,
      borderColor: theme.border,
      gap: 12,
      overflow: 'hidden',
    },
    swipeStamp: {
      position: 'absolute',
      top: 14,
      zIndex: 10,
      borderWidth: 2,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    likeStamp: { left: 14, borderColor: theme.accent, backgroundColor: theme.accentSoft },
    passStamp: { right: 14, borderColor: theme.danger, backgroundColor: theme.dangerBg },
    stampTxt: { fontSize: 12, fontWeight: '900', letterSpacing: 1 },
    deckHero: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
    deckTitle: { color: theme.text, fontSize: 18, fontWeight: '800', lineHeight: 22 },
    pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
    tagPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
      borderRadius: 8,
      paddingHorizontal: 7,
      paddingVertical: 3,
    },
    tagTxt: { color: theme.textMuted, fontSize: 11, fontWeight: '700' },
    reasonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
    reasonChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: theme.accentSoft,
      borderRadius: 8,
      paddingHorizontal: 7,
      paddingVertical: 3,
    },
    reasonTxt: { color: theme.accent, fontSize: 11, fontWeight: '700' },
    reasonInline: { color: theme.accent, fontSize: 11.5, fontWeight: '700' },
    pieRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    actionDeck: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', gap: 10 },
    circleBtn: {
      flex: 1,
      minHeight: 64,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.card,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 3,
    },
    actionLbl: { color: theme.textMuted, fontSize: 11.5, fontWeight: '700' },
    pantryToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: theme.accentSoft,
      borderWidth: 1,
      borderColor: theme.accentBorder,
      borderRadius: 99,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    h2: { color: theme.text, fontSize: 16, fontWeight: '800' },
    title: { color: theme.text, fontSize: 15, fontWeight: '700' },
    muted: { color: theme.textMuted, fontSize: 12 },
    accentTxt: { color: theme.accent, fontSize: 12, fontWeight: '700' },
    inputRow: { flexDirection: 'row', gap: 8 },
    inputBox: { flex: 1, gap: 4 },
    lbl: { color: theme.textMuted, fontSize: 11, fontWeight: '600' },
    input: {
      backgroundColor: theme.surfaceSubtle,
      color: theme.text,
      borderRadius: 12,
      paddingHorizontal: 10,
      paddingVertical: 8,
      fontSize: 13,
      borderWidth: 1,
      borderColor: theme.border,
    },
    chips: { gap: 6, paddingVertical: 2 },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: theme.card,
      borderRadius: 99,
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderWidth: 1,
      borderColor: theme.border,
    },
    chipOn: { backgroundColor: theme.accent, borderColor: theme.accent },
    chipTxt: { color: theme.textMuted, fontSize: 12, fontWeight: '600' },
    chipTxtOn: { color: theme.onAccent, fontWeight: '700' },
    multRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    multBtn: {
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 10,
      paddingHorizontal: 9,
      paddingVertical: 6,
      borderWidth: 1,
      borderColor: theme.border,
    },
    multOn: { backgroundColor: theme.accent, borderColor: theme.accent },
    multTxt: { color: theme.textMuted, fontSize: 12, fontWeight: '600' },
    actBtn: {
      marginLeft: 'auto',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: theme.surface,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    actOn: { backgroundColor: theme.accent },
    actTxt: { color: theme.text, fontSize: 12, fontWeight: '600' },
    btnRow: { flexDirection: 'row', gap: 8 },
    logBtn: {
      flex: 1,
      backgroundColor: theme.accent,
      borderRadius: 12,
      minHeight: 42,
      alignItems: 'center',
      justifyContent: 'center',
    },
    logTxt: { color: theme.onAccent, fontSize: 13, fontWeight: '800' },
    secBtn: {
      backgroundColor: theme.surface,
      borderRadius: 12,
      paddingHorizontal: 12,
      minHeight: 42,
      flexDirection: 'row',
      gap: 5,
      alignItems: 'center',
      justifyContent: 'center',
    },
    secTxt: { color: theme.text, fontSize: 12.5, fontWeight: '700' },
    expandBtn: {
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 11,
      paddingVertical: 9,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.borderSubtle,
    },
    detail: { borderTopWidth: 1, borderTopColor: theme.borderSubtle, paddingTop: 10, gap: 6 },
    ingRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
    ingName: { color: theme.text, fontSize: 12.5, fontWeight: '600' },
    ingVal: { color: theme.textMuted, fontSize: 11.5 },
    step: { color: theme.text, fontSize: 12.5, lineHeight: 18 },
    safetyBox: {
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 10,
      padding: 9,
      marginTop: 4,
      borderLeftWidth: 3,
      borderLeftColor: theme.accent,
    },
    safetyTxt: { color: theme.textMuted, fontSize: 11.5, lineHeight: 16 },
    shopRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: 7,
      borderBottomWidth: 1,
      borderBottomColor: theme.borderSubtle,
    },
    sumBox: { backgroundColor: theme.surfaceSubtle, borderRadius: 12, padding: 11, gap: 5 },
    warn: { color: theme.warn, fontSize: 11.5, fontWeight: '600' },
    priceRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    pInput: {
      width: 58,
      backgroundColor: theme.surfaceSubtle,
      color: theme.text,
      borderRadius: 8,
      paddingHorizontal: 8,
      paddingVertical: 5,
      fontSize: 12,
      textAlign: 'right',
      borderWidth: 1,
      borderColor: theme.border,
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: theme.overlay,
      justifyContent: 'center',
      padding: 20,
    },
    ratingModal: {
      backgroundColor: theme.modalSurface,
      borderRadius: 22,
      borderWidth: 1.2,
      borderColor: theme.glassRimTop,
      padding: 18,
      gap: 14,
    },
    starRow: { flexDirection: 'row', justifyContent: 'center', gap: 10 },
    starBtn: { padding: 4 },
    tagGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    feedbackBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      paddingHorizontal: 11,
      paddingVertical: 9,
    },
    feedbackTxt: { flex: 1, fontSize: 12, fontWeight: '600', color: theme.text },
    feedbackLink: { fontSize: 11.5, fontWeight: '800', color: theme.accent },
    learnedBox: {
      backgroundColor: theme.card,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.accentBorder,
      padding: 12,
      gap: 7,
    },
    learnedTitle: { color: theme.accent, fontSize: 12.5, fontWeight: '800' },
    emptySelection: { gap: 8, backgroundColor: theme.surfaceSubtle, borderRadius: 12, padding: 12 },
    selectedCard: {
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
      padding: 10,
      gap: 8,
    },
  });
