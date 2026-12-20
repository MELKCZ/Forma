import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Linking,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { ScreenProps } from '@forma/domain';
import { generateWeeklyMealPlan } from '@forma/domain/autoPlanner';
import {
  analyzeExpenses,
  mapFoodCategoryToExpense,
  sanitizePurchaseRecord,
  type PurchaseRecord,
} from '@forma/domain/expenses';
import { shiftDay } from '@forma/domain/journal';
import {
  energyUnitLabel,
  formatDecimal,
  formatEnergyValue,
  formatMoney,
} from '@forma/domain/preferences';
import {
  buildDealLinks,
  calcPantryMatch,
  calcRecipeMetrics,
  calcShoppingCost,
  calcWeeklyMealScore,
  INGS,
  RECIPES,
  recipeDietFitScore,
  recipeMatchesExclusions,
  type Ing,
  type IngId,
  type Recipe,
} from '@forma/domain/recipes';
import { useApp } from './AppContext';
import { appAlert } from './DialogContext';
import ExpensesModal from './ExpensesModal';
import { FoodThumb } from './FoodIllustration';
import { guide } from './guide';
import { AppIcon } from './icons';
import { hexToRgba, LiquidSegmentControl, SpringPressable, SurfaceCard } from './Motion';
import { MacroPieChart } from './NutritionWidgets';
import { consume } from './pantry';
import type { AppTheme } from './theme';

type MainTab = 'tinder' | 'plan' | 'stock';
type StockSubTab = 'shop' | 'pantry';
type SlotKey = 'b' | 's' | 'l' | 'd';
type SlotChoice = { recipeId?: string; mult?: number };
type WeeklyState = {
  stock: Partial<Record<IngId, number>>;
  cooked: Record<string, string>;
  choices: Record<string, SlotChoice>;
  liked: Record<string, number>;
  passed: string[];
  bought: Partial<Record<IngId, boolean>>;
  expenses: PurchaseRecord[];
  weeklyBudgetKc?: number;
};

const PLANNER_NAME = 'Spíž v1';
const SLOTS: readonly { key: SlotKey; label: string }[] = [
  { key: 'b', label: 'Snídaně' },
  { key: 's', label: 'Svačina' },
  { key: 'l', label: 'Oběd' },
  { key: 'd', label: 'Večeře' },
];
const DAYS_CZ = ['Ne', 'Po', 'Út', 'St', 'Čt', 'Pá', 'So'];
const BREAKFAST_IDS = ['scramble_tvaroh', 'yogurt_bowl', 'tvaroh_apple', 'cheese_omelette'];
const SNACK_IDS = ['yogurt_bowl', 'tvaroh_apple', 'cheese_omelette', 'scramble_tvaroh'];
const MAIN_IDS = ['steak_apple', 'ground_eggs', 'salmon_orange', 'chicken_cream', 'turkey_banana', 'beef_yogurt'];
const ING_IDS = Object.keys(INGS) as IngId[];
const EMPTY_STATE: WeeklyState = { stock: {}, cooked: {}, choices: {}, liked: {}, passed: [], bought: {}, expenses: [] };

function buildDays(startDay: string) {
  return Array.from({ length: 7 }, (_, offset) => {
    const iso = shiftDay(startDay, offset);
    const dt = new Date(iso + 'T12:00:00');
    const shortLabel = `${DAYS_CZ[dt.getDay()]} ${dt.getDate()}.`;
    const fullLabel = `${DAYS_CZ[dt.getDay()]} ${dt.getDate()}. ${dt.getMonth() + 1}.`;
    const dayIndex = Math.floor(Date.parse(iso + 'T00:00:00Z') / 86400000);
    return { iso, shortLabel, fullLabel, offset, dayIndex };
  });
}

function defaultRecipe(dayIndex: number, slotIdx: number): Recipe {
  const bPool = BREAKFAST_IDS.map((id) => RECIPES.find((r) => r.id === id)).filter((r): r is Recipe => Boolean(r));
  const sPool = SNACK_IDS.map((id) => RECIPES.find((r) => r.id === id)).filter((r): r is Recipe => Boolean(r));
  const mPool = MAIN_IDS.map((id) => RECIPES.find((r) => r.id === id)).filter((r): r is Recipe => Boolean(r));
  if (slotIdx === 0 && bPool.length > 0) return bPool[((dayIndex % bPool.length) + bPool.length) % bPool.length];
  if (slotIdx === 1 && sPool.length > 0) return sPool[(((dayIndex + 1) % sPool.length) + sPool.length) % sPool.length];
  if (mPool.length > 0) {
    const shift = slotIdx === 3 ? 2 : 0;
    return mPool[(((dayIndex + shift) % mPool.length) + mPool.length) % mPool.length];
  }
  return RECIPES[(((dayIndex * 4 + slotIdx) % RECIPES.length) + RECIPES.length) % RECIPES.length];
}

function parseState(raw?: string): WeeklyState {
  if (!raw) return EMPTY_STATE;
  try {
    const obj: unknown = JSON.parse(raw);
    if (!obj || typeof obj !== 'object') return EMPTY_STATE;
    const o = obj as Record<string, unknown>;
    const stock: Partial<Record<IngId, number>> = {};
    if (o.stock && typeof o.stock === 'object') {
      for (const [k, v] of Object.entries(o.stock as Record<string, unknown>)) {
        if (k in INGS && typeof v === 'number' && Number.isFinite(v) && v > 0) {
          stock[k as IngId] = Math.round(v);
        }
      }
    }
    const cooked: Record<string, string> = {};
    if (o.cooked && typeof o.cooked === 'object') {
      for (const [k, v] of Object.entries(o.cooked as Record<string, unknown>)) {
        if (typeof v === 'string' && v.length > 0) cooked[k] = v;
      }
    }
    const validIds = new Set(RECIPES.map((r) => r.id));
    const choices: Record<string, SlotChoice> = {};
    if (o.choices && typeof o.choices === 'object') {
      for (const [k, v] of Object.entries(o.choices as Record<string, unknown>)) {
        if (!v || typeof v !== 'object') continue;
        const cv = v as Record<string, unknown>;
        const next: SlotChoice = {};
        if (typeof cv.recipeId === 'string' && validIds.has(cv.recipeId)) next.recipeId = cv.recipeId;
        if (typeof cv.mult === 'number' && Number.isFinite(cv.mult) && cv.mult > 0) next.mult = cv.mult;
        if (next.recipeId || next.mult) choices[k] = next;
      }
    }
    const liked: Record<string, number> = {};
    if (o.liked && typeof o.liked === 'object') {
      for (const [k, v] of Object.entries(o.liked as Record<string, unknown>)) {
        if (typeof v === 'number' && Number.isFinite(v)) liked[k] = v;
      }
    }
    const passed = Array.isArray(o.passed)
      ? o.passed.filter((x): x is string => typeof x === 'string')
      : [];
    const weeklyBudgetKc =
      typeof o.weeklyBudgetKc === 'number' && Number.isFinite(o.weeklyBudgetKc) && o.weeklyBudgetKc > 0
        ? Math.round(o.weeklyBudgetKc)
        : undefined;
    const bought: Partial<Record<IngId, boolean>> = {};
    if (o.bought && typeof o.bought === 'object') {
      for (const [k, v] of Object.entries(o.bought as Record<string, unknown>)) {
        if (k in INGS && v === true) bought[k as IngId] = true;
      }
    }
    const expenses: PurchaseRecord[] = [];
    if (Array.isArray(o.expenses)) {
      for (const rawItem of o.expenses.slice(-120)) {
        const clean = sanitizePurchaseRecord(rawItem);
        if (clean) expenses.push(clean);
      }
    }
    return { stock, cooked, choices, liked, passed, bought, expenses, weeklyBudgetKc };
  } catch {
    return EMPTY_STATE;
  }
}

function parsePlannerPrices(raw?: string) {
  if (!raw) return {};
  try {
    const obj = JSON.parse(raw) as { prices?: Record<string, { kc?: unknown; g?: unknown }> };
    const out: Partial<Record<IngId, { kc: number | null; g: number | null }>> = {};
    if (obj?.prices && typeof obj.prices === 'object') {
      for (const [k, v] of Object.entries(obj.prices)) {
        if (k in INGS && v && typeof v === 'object') {
          out[k as IngId] = {
            kc: typeof v.kc === 'number' && v.kc > 0 ? v.kc : null,
            g: typeof v.g === 'number' && v.g > 0 ? v.g : null,
          };
        }
      }
    }
    return out;
  } catch {
    return {};
  }
}

export default function Weekly(props: ScreenProps) {
  const { prefs, theme, profile, targets } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const planner = useMemo(() => props.all.find((e) => e.kind === 'planner' && e.name === PLANNER_NAME), [props.all]);
  const pricePlanner = useMemo(() => props.all.find((e) => e.kind === 'planner' && e.name === 'Plán'), [props.all]);
  const prices = useMemo(() => parsePlannerPrices(pricePlanner?.settings), [pricePlanner?.settings]);

  const [state, setState] = useState<WeeklyState>(() => parseState(planner?.settings));
  const [tab, setTab] = useState<MainTab>('tinder');
  const [stockTab, setStockTab] = useState<StockSubTab>('shop');
  const [selectedDay, setSelectedDay] = useState<string>(props.day);
  const [tinderSlot, setTinderSlot] = useState<SlotKey>('l');
  const [deckIdx, setDeckIdx] = useState(0);
  const [undoStack, setUndoStack] = useState<{ idx: number; slotKey: string; prevChoice?: SlotChoice }[]>([]);
  const [detailSlot, setDetailSlot] = useState<{ slotKey: string; label: string; recipe: Recipe; mult: number; cookedAt?: string } | null>(null);
  const [dealIng, setDealIng] = useState<Ing | null>(null);
  const [budgetOpen, setBudgetOpen] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState('');
  const [expensesOpen, setExpensesOpen] = useState(false);
  const [addStockTarget, setAddStockTarget] = useState<IngId | null>(null);
  const [addStockQty, setAddStockQty] = useState('');
  const [addStockLogCost, setAddStockLogCost] = useState(true);
  const [addStockPriceKc, setAddStockPriceKc] = useState('');

  const stateRef = useRef(state);
  stateRef.current = state;
  const savedIdRef = useRef<string | undefined>(planner?.id);
  const lastSavedRef = useRef<string | undefined>(planner?.settings);
  const pan = useRef(new Animated.ValueXY()).current;

  const days = useMemo(() => buildDays(props.day), [props.day]);
  useEffect(() => {
    if (!days.some((d) => d.iso === selectedDay)) setSelectedDay(days[0]?.iso ?? props.day);
  }, [days, selectedDay, props.day]);

  useEffect(() => {
    if (planner?.id) savedIdRef.current = planner.id;
    if (planner?.settings && planner.settings !== lastSavedRef.current) {
      lastSavedRef.current = planner.settings;
      const parsed = parseState(planner.settings);
      stateRef.current = parsed;
      setState(parsed);
    }
  }, [planner?.id, planner?.settings]);

  const commit = (next: WeeklyState) => {
    stateRef.current = next;
    setState(next);
    const serialized = JSON.stringify(next);
    lastSavedRef.current = serialized;
    void props
      .save({ kind: 'planner', name: PLANNER_NAME, settings: serialized, id: savedIdRef.current })
      .then((entry) => {
        if (entry?.id) savedIdRef.current = entry.id;
      })
      .catch(() => {
        appAlert('Uložení selhalo', 'Týdenní plán se nepodařilo uložit.');
      });
  };

  // Filtered & ranked recipes for Tinder deck
  const deckRecipes = useMemo(() => {
    const allowed = RECIPES.filter((r) => recipeMatchesExclusions(r, profile.exclusions));
    const pool = allowed.length >= 4 ? allowed : RECIPES;
    return [...pool].sort((a, b) => {
      const aScore =
        recipeDietFitScore(a, profile.dietId) +
        (state.liked[a.id] ?? 0) * 18 -
        (state.passed.includes(a.id) ? 10 : 0) +
        calcPantryMatch(a, 1, state.stock).coveragePct * 0.2;
      const bScore =
        recipeDietFitScore(b, profile.dietId) +
        (state.liked[b.id] ?? 0) * 18 -
        (state.passed.includes(b.id) ? 10 : 0) +
        calcPantryMatch(b, 1, state.stock).coveragePct * 0.2;
      return bScore - aScore;
    });
  }, [profile.exclusions, profile.dietId, state.liked, state.passed, state.stock]);

  const currentCard = deckRecipes.length > 0 ? deckRecipes[deckIdx % deckRecipes.length] : null;
  const currentMetrics = useMemo(
    () => (currentCard ? calcRecipeMetrics(currentCard, 1, prices) : null),
    [currentCard, prices],
  );
  const currentPantry = useMemo(
    () => (currentCard ? calcPantryMatch(currentCard, 1, state.stock) : null),
    [currentCard, state.stock],
  );

  const plan = useMemo(() => {
    const map = new Map<string, { slotKey: string; key: SlotKey; label: string; recipe: Recipe; mult: number; cookedAt?: string }[]>();
    for (const d of days) {
      const list = SLOTS.map((sl, idx) => {
        const slotKey = `${d.iso}:${sl.key}`;
        const choice = state.choices[slotKey];
        const fallback = defaultRecipe(d.dayIndex, idx);
        const recipe = (choice?.recipeId ? RECIPES.find((r) => r.id === choice.recipeId) : undefined) ?? fallback;
        const mult = choice?.mult ?? 1;
        return { slotKey, key: sl.key, label: sl.label, recipe, mult, cookedAt: state.cooked[slotKey] };
      });
      map.set(d.iso, list);
    }
    return map;
  }, [days, state.choices, state.cooked]);

  const weeklyEntries = useMemo(() => {
    const list: { day: string; recipe: Recipe; mult: number; cooked: boolean }[] = [];
    for (const [day, slots] of plan.entries()) {
      for (const item of slots) list.push({ day, recipe: item.recipe, mult: item.mult, cooked: Boolean(item.cookedAt) });
    }
    return list;
  }, [plan]);

  const score = useMemo(() => calcWeeklyMealScore(weeklyEntries, prices, state.stock), [weeklyEntries, prices, state.stock]);

  const { requiredByIng, shopping } = useMemo(() => {
    const req: Partial<Record<IngId, number>> = {};
    for (const list of plan.values()) {
      for (const item of list) {
        if (item.cookedAt) continue;
        for (const [id, baseG] of item.recipe.items) {
          req[id] = (req[id] ?? 0) + Math.round(baseG * item.mult);
        }
      }
    }
    const toBuy: { id: IngId; reqG: number; haveG: number; buyG: number }[] = [];
    const covered: { id: IngId; reqG: number; haveG: number }[] = [];
    for (const id of ING_IDS) {
      const reqG = req[id] ?? 0;
      if (reqG <= 0) continue;
      const haveG = state.stock[id] ?? 0;
      const buyG = Math.max(0, reqG - haveG);
      if (buyG > 0) toBuy.push({ id, reqG, haveG, buyG });
      else covered.push({ id, reqG, haveG });
    }
    return { requiredByIng: req, shopping: { toBuy, covered } };
  }, [plan, state.stock]);

  const shopCost = useMemo(() => calcShoppingCost(shopping.toBuy, prices), [shopping.toBuy, prices]);

  const advanceSlot = () => {
    // Smartly jump to the next slot on selected day (or next day) that does NOT yet have a manual choice!
    const startDayIdx = Math.max(0, days.findIndex((d) => d.iso === selectedDay));
    const order: SlotKey[] = ['b', 's', 'l', 'd'];
    const curSlotIdx = order.indexOf(tinderSlot);
    for (let offset = 1; offset <= days.length * 4; offset++) {
      const total = startDayIdx * 4 + curSlotIdx + offset;
      const dIdx = Math.floor(total / 4) % days.length;
      const sIdx = total % 4;
      const key = `${days[dIdx].iso}:${order[sIdx]}`;
      if (!stateRef.current.choices[key]?.recipeId) {
        setSelectedDay(days[dIdx].iso);
        setTinderSlot(order[sIdx]);
        return;
      }
    }
    // Fallback if all 28 slots are already filled: step linearly
    if (tinderSlot === 'b') setTinderSlot('s');
    else if (tinderSlot === 's') setTinderSlot('l');
    else if (tinderSlot === 'l') setTinderSlot('d');
    else {
      setTinderSlot('b');
      if (startDayIdx < days.length - 1) setSelectedDay(days[startDayIdx + 1].iso);
    }
  };

  const animateSwipe = (dir: 'left' | 'right') => {
    if (!currentCard) return;
    Animated.timing(pan, {
      toValue: { x: dir === 'right' ? 420 : -420, y: 20 },
      duration: 210,
      useNativeDriver: true,
    }).start(() => {
      pan.setValue({ x: 0, y: 0 });
      const slotKey = `${selectedDay}:${tinderSlot}`;
      setUndoStack((st) => [...st.slice(-15), { idx: deckIdx, slotKey, prevChoice: stateRef.current.choices[slotKey] }]);
      if (dir === 'right') {
        const nextLiked = { ...stateRef.current.liked, [currentCard.id]: (stateRef.current.liked[currentCard.id] ?? 0) + 1 };
        commit({
          ...stateRef.current,
          choices: { ...stateRef.current.choices, [slotKey]: { recipeId: currentCard.id, mult: 1 } },
          liked: nextLiked,
          passed: stateRef.current.passed.filter((x) => x !== currentCard.id),
        });
        advanceSlot();
      } else {
        commit({
          ...stateRef.current,
          passed: Array.from(new Set([...stateRef.current.passed, currentCard.id])).slice(-30),
        });
      }
      setDeckIdx((i) => i + 1);
    });
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setUndoStack((st) => st.slice(0, -1));
    const nextChoices = { ...stateRef.current.choices };
    if (last.prevChoice) nextChoices[last.slotKey] = last.prevChoice;
    else delete nextChoices[last.slotKey];
    commit({ ...stateRef.current, choices: nextChoices });
    setDeckIdx(last.idx);
    const [d, sl] = last.slotKey.split(':');
    if (d) setSelectedDay(d);
    if (sl === 'b' || sl === 's' || sl === 'l' || sl === 'd') setTinderSlot(sl);
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderMove: Animated.event([null, { dx: pan.x, dy: pan.y }], { useNativeDriver: false }),
        onPanResponderRelease: (_, g) => {
          if (g.dx > 95) animateSwipe('right');
          else if (g.dx < -95) animateSwipe('left');
          else Animated.spring(pan, { toValue: { x: 0, y: 0 }, useNativeDriver: true }).start();
        },
      }),
    [currentCard, selectedDay, tinderSlot, deckIdx],
  );

  const rotate = pan.x.interpolate({ inputRange: [-220, 0, 220], outputRange: ['-10deg', '0deg', '10deg'], extrapolate: 'clamp' });

  const autoGenerateWeek = () => {
    const budgetKc = stateRef.current.weeklyBudgetKc;
    const generated = generateWeeklyMealPlan(
      profile,
      targets,
      RECIPES,
      stateRef.current.stock,
      props.day,
      prices,
      {
        calcMetrics: calcRecipeMetrics,
        calcPantry: calcPantryMatch,
        calcDietFit: recipeDietFitScore,
        matchesExclusions: recipeMatchesExclusions,
      },
      budgetKc && budgetKc > 0 ? { weeklyBudgetKc: budgetKc } : undefined,
    );
    commit({ ...stateRef.current, choices: { ...stateRef.current.choices, ...generated.choices } });
    if (generated.budgetStatus) {
      const estKc = Math.round(generated.budgetStatus.estimatedWeeklyH / 100);
      const minKc = Math.round(generated.budgetStatus.minFeasibleWeeklyH / 100);
      appAlert(
        generated.budgetStatus.fits ? 'Plán hotový (v rozpočtu)' : 'Rozpočet je pod minimem',
        generated.budgetStatus.fits
          ? `${generated.summary.uniqueRecipes} různých receptů na 7 dní · odhad ~${estKc} Kč / týden.`
          : `Nejlevnější verze plánu pro tvůj styl vychází na ~${minKc} Kč / týden (nastavený limit ${budgetKc} Kč).`,
      );
    } else {
      appAlert('Plán hotový', `${generated.summary.uniqueRecipes} různých receptů na 7 dní.`);
    }
  };

  const applyBudgetAndRegenerate = (raw: string) => {
    const n = Number(raw.replace(/[^0-9]/g, ''));
    if (!Number.isFinite(n) || n <= 0) {
      commit({ ...stateRef.current, weeklyBudgetKc: undefined });
      setBudgetOpen(false);
      return;
    }
    const generated = generateWeeklyMealPlan(
      profile,
      targets,
      RECIPES,
      stateRef.current.stock,
      props.day,
      prices,
      {
        calcMetrics: calcRecipeMetrics,
        calcPantry: calcPantryMatch,
        calcDietFit: recipeDietFitScore,
        matchesExclusions: recipeMatchesExclusions,
      },
      { weeklyBudgetKc: n },
    );
    setBudgetOpen(false);
    const bs = generated.budgetStatus;
    if (bs && !bs.fits) {
      const minKc = Math.round(bs.minFeasibleWeeklyH / 100);
      const estKc = Math.round(bs.estimatedWeeklyH / 100);
      appAlert(
        'Rozpočet je příliš nízký',
        `Pro tvůj dietní styl (${profile.dietId}) a vyloučené suroviny vychází nejlevnější týdenní plán na přibližně ${minKc} Kč (limit ${n} Kč nelze splnit bez výrazného snížení porcí).`,
        [
          {
            text: 'Upravit rozpočet',
            style: 'cancel',
            onPress: () => {
              setBudgetDraft(String(n));
              setBudgetOpen(true);
            },
          },
          {
            text: `Použít nejlevnější (~${estKc} Kč)`,
            onPress: () => {
              commit({
                ...stateRef.current,
                weeklyBudgetKc: n,
                choices: { ...stateRef.current.choices, ...generated.choices },
              });
            },
          },
        ],
      );
      return;
    }
    commit({
      ...stateRef.current,
      weeklyBudgetKc: n,
      choices: { ...stateRef.current.choices, ...generated.choices },
    });
    const estKc = bs ? Math.round(bs.estimatedWeeklyH / 100) : n;
    appAlert(
      'Plán přegenerován do rozpočtu',
      `Týdenní plán (${generated.summary.uniqueRecipes} receptů) odpovídá odhadu ~${estKc} Kč / týden.`,
    );
  };

  const logToDiary = (recipe: Recipe, mult: number) => {
    const calc = calcRecipeMetrics(recipe, mult, prices);
    const g = Math.max(1, calc.grams);
    props.add('food', {
      name: recipe.name,
      qty: g,
      unit: 'g',
      kcal: Math.round((calc.totKcal * 100) / g),
      protein: Math.round((calc.totP * 1000) / g) / 10,
      carbs: Math.round((calc.totC * 1000) / g) / 10,
      fat: Math.round((calc.totF * 1000) / g) / 10,
      calcium: calc.totCa !== null ? Math.round((calc.totCa * 100) / g) : undefined,
      cost: calc.costH !== null ? calc.costH : undefined,
      image: recipe.image,
      source: 'Týdenní plán',
    });
  };

  const setStockGrams = (id: IngId, grams: number) => {
    const clean = Math.max(0, Math.round(grams));
    const nextStock = { ...stateRef.current.stock };
    if (clean > 0) nextStock[id] = clean;
    else delete nextStock[id];
    commit({ ...stateRef.current, stock: nextStock });
  };

  const confirmCook = (slotKey: string, recipe: Recipe, mult: number) => {
    const nextStock = consume(stateRef.current.stock, recipe.items, mult);
    if (!nextStock) {
      appAlert('Chybí suroviny', 'Doplň nejdřív suroviny do spíže.');
      return;
    }
    commit({
      ...stateRef.current,
      stock: nextStock,
      cooked: { ...stateRef.current.cooked, [slotKey]: props.day },
    });
    setDetailSlot(null);
  };

  const buyAllMissing = () => {
    if (shopping.toBuy.length === 0) return;
    const nextStock = { ...stateRef.current.stock };
    for (const row of shopping.toBuy) nextStock[row.id] = row.reqG;
    commit({ ...stateRef.current, stock: nextStock, bought: {} });
  };

  const toggleBought = (id: IngId) => {
    const nextBought = { ...stateRef.current.bought };
    if (nextBought[id]) delete nextBought[id];
    else nextBought[id] = true;
    commit({ ...stateRef.current, bought: nextBought });
  };

  const moveBoughtToPantry = () => {
    const checkedRows = shopping.toBuy.filter((r) => Boolean(stateRef.current.bought[r.id]));
    if (checkedRows.length === 0) return;
    const estCostH = checkedRows.reduce((acc, r) => acc + (shopCost.byId[r.id]?.packCostH ?? 0), 0);
    const estKc = Math.round(estCostH / 100);
    const apply = (recordCost: boolean) => {
      const nextStock = { ...stateRef.current.stock };
      const nextBought = { ...stateRef.current.bought };
      const nextExpenses = [...stateRef.current.expenses];
      for (const row of checkedRows) {
        nextStock[row.id] = (nextStock[row.id] ?? 0) + row.buyG;
        delete nextBought[row.id];
        if (recordCost) {
          const itemCostH = shopCost.byId[row.id]?.packCostH ?? 0;
          if (itemCostH > 0) {
            nextExpenses.push({
              id: `shop_${Date.now()}_${row.id}`,
              day: props.day,
              ingId: row.id,
              name: INGS[row.id].name,
              amountG: row.buyG,
              unit: INGS[row.id].unit,
              costH: itemCostH,
              category: mapFoodCategoryToExpense(INGS[row.id].category),
              source: 'shop',
            });
          }
        }
      }
      commit({
        ...stateRef.current,
        stock: nextStock,
        bought: nextBought,
        expenses: nextExpenses.slice(-120),
      });
    };
    if (estCostH > 0) {
      appAlert(
        'Přesunout do spíže',
        `Přesunout ${checkedRows.length} označených položek do spíže a započítat ~${estKc} Kč do výdajů?`,
        [
          { text: 'Jen do spíže', onPress: () => apply(false) },
          { text: 'Ano, vč. výdajů', onPress: () => apply(true) },
        ],
      );
    } else {
      apply(false);
    }
  };

  const openAddToPantry = (id: IngId) => {
    const ing = INGS[id];
    const step = ing.defG >= 500 ? ing.defG : Math.max(100, ing.defG);
    const unitPrice = prices[id];
    const estKc =
      unitPrice?.kc && unitPrice?.g
        ? Math.round((unitPrice.kc * step) / unitPrice.g)
        : ing.defKc;
    setAddStockTarget(id);
    setAddStockQty(String(step));
    setAddStockLogCost(true);
    setAddStockPriceKc(String(Math.max(1, estKc)));
  };

  const confirmAddToPantry = () => {
    if (!addStockTarget) return;
    const ing = INGS[addStockTarget];
    const qty = Math.round(Number(addStockQty.replace(/[^0-9]/g, '')) || 0);
    if (qty <= 0) {
      appAlert('Neplatné množství', 'Zadej kladné množství v g/ml.');
      return;
    }
    const nextStock = {
      ...stateRef.current.stock,
      [addStockTarget]: (stateRef.current.stock[addStockTarget] ?? 0) + qty,
    };
    const nextExpenses = [...stateRef.current.expenses];
    if (addStockLogCost) {
      const kc = Number(addStockPriceKc.trim().replace(',', '.'));
      if (Number.isFinite(kc) && kc > 0) {
        nextExpenses.push({
          id: `pan_${Date.now()}_${addStockTarget}`,
          day: props.day,
          ingId: addStockTarget,
          name: ing.name,
          amountG: qty,
          unit: ing.unit,
          costH: Math.round(kc * 100),
          category: mapFoodCategoryToExpense(ing.category),
          source: 'pantry',
        });
      }
    }
    commit({ ...stateRef.current, stock: nextStock, expenses: nextExpenses.slice(-120) });
    setAddStockTarget(null);
  };

  const expenseSummary7d = useMemo(
    () =>
      analyzeExpenses({
        purchases: state.expenses,
        diaryEntries: props.all,
        weeklyBudgetKc: state.weeklyBudgetKc,
        today: props.day,
      }),
    [state.expenses, props.all, state.weeklyBudgetKc, props.day],
  );

  const checkedCount = shopping.toBuy.filter((r) => Boolean(state.bought[r.id])).length;

  const daySlots = plan.get(selectedDay) ?? [];
  const selectedDayMeta = days.find((d) => d.iso === selectedDay) ?? days[0];

  const shiftDayIdx = (delta: number) => {
    const idx = days.findIndex((d) => d.iso === selectedDay);
    const nextIdx = Math.max(0, Math.min(days.length - 1, idx + delta));
    setSelectedDay(days[nextIdx].iso);
  };

  return (
    <View style={s.root}>
      {/* Clean 3-tab minimalist header */}
      <View style={{ paddingHorizontal: 14, paddingTop: 6, paddingBottom: 4 }}>
        <LiquidSegmentControl<'tinder' | 'plan' | 'stock'>
          items={[
            { key: 'tinder', label: 'Výběr' },
            { key: 'plan', label: 'Plán' },
            { key: 'stock', label: 'Spíž & Nákup' },
          ]}
          activeKey={tab}
          onChange={setTab}
          compact
        />
      </View>

      {/* TAB 1: MINIMALIST ZERO-SCROLL WEEKLY TINDER */}
      {tab === 'tinder' && (
        <View style={s.tinderWrap}>
          {/* Day + Meal Slot Row */}
          <View style={s.slotBar}>
            <View style={s.dayStepper}>
              <Pressable onPress={() => shiftDayIdx(-1)} hitSlop={8} style={s.dayArrow}>
                <AppIcon name="chevronLeft" size={16} color={theme.text} />
              </Pressable>
              <Text style={s.dayTxt}>{selectedDayMeta?.shortLabel}</Text>
              <Pressable onPress={() => shiftDayIdx(1)} hitSlop={8} style={s.dayArrow}>
                <AppIcon name="chevronRight" size={16} color={theme.text} />
              </Pressable>
            </View>
            <View style={s.slotPills}>
              {SLOTS.map((sl) => {
                const on = tinderSlot === sl.key;
                const chosenHere = Boolean(state.choices[`${selectedDay}:${sl.key}`]?.recipeId);
                return (
                  <Pressable
                    key={sl.key}
                    onPress={() => setTinderSlot(sl.key)}
                    style={[s.slotPill, on && { backgroundColor: theme.accent, borderColor: theme.accent }]}
                  >
                    <Text style={[s.slotPillTxt, on && { color: theme.onAccent }]}>
                      {sl.label}{chosenHere ? ' •' : ''}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {(() => {
            const existingChoice = state.choices[`${selectedDay}:${tinderSlot}`]?.recipeId;
            const existingRecipe = existingChoice ? RECIPES.find((r) => r.id === existingChoice) : undefined;
            const slotLabel = SLOTS.find((x) => x.key === tinderSlot)?.label ?? '';
            return (
              <View style={{ backgroundColor: theme.card, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1, borderColor: existingRecipe ? theme.warn + '55' : theme.borderSubtle }}>
                <Text style={{ color: existingRecipe ? theme.warn : theme.textMuted, fontSize: 11.5, fontWeight: '700' }} numberOfLines={1}>
                  {existingRecipe
                    ? `${slotLabel}: už vybráno „${existingRecipe.name}“ · další výběr ho nahradí`
                    : `${slotLabel} (${selectedDayMeta?.shortLabel}): volný chod · uloží vybraný recept`}
                </Text>
              </View>
            );
          })()}

          {/* Single Clean Swipe Card */}
          {currentCard && currentMetrics && currentPantry && (
            <Animated.View
              {...panResponder.panHandlers}
              style={[
                s.swipeCard,
                { transform: [{ translateX: pan.x }, { translateY: pan.y }, { rotate }] },
              ]}
            >
              <View style={s.cardHero}>
                <FoodThumb image={currentCard.image} category={currentCard.category} size={172} />
                <View style={s.pantryPill}>
                  <Text style={s.pantryPillTxt}>{currentPantry.coveragePct}% doma</Text>
                </View>
              </View>

              <View style={s.cardBody}>
                <Text style={s.cardTitle} numberOfLines={2}>{currentCard.name}</Text>
                <View style={s.metaRow}>
                  <Text style={s.metaChip}>{currentCard.mins} min</Text>
                  <Text style={s.metaChip}>
                    {formatEnergyValue(currentMetrics.totKcal, prefs.units, prefs.locale)} {energyUnitLabel(prefs.units)}
                  </Text>
                  {prefs.visibility.prices && currentMetrics.costH !== null && (
                    <Text style={[s.metaChip, { color: theme.pantryAccent }]}>
                      {formatMoney(currentMetrics.costH, prefs.units, prefs.locale)}
                    </Text>
                  )}
                </View>

                <View style={s.macroRow}>
                  <MacroPieChart
                    size="sm"
                    proteinG={currentMetrics.totP}
                    carbsG={currentMetrics.totC}
                    fatG={currentMetrics.totF}
                  />
                  <View style={{ flex: 1, flexDirection: 'row', gap: 6 }}>
                    <View style={[s.mTile, { borderColor: theme.protein + '55' }]}>
                      <AppIcon name="protein" size={12} color={theme.protein} />
                      <Text style={s.mVal}>{Math.round(currentMetrics.totP)} g</Text>
                    </View>
                    <View style={[s.mTile, { borderColor: theme.carbs + '55' }]}>
                      <AppIcon name="carbs" size={12} color={theme.carbs} />
                      <Text style={s.mVal}>{Math.round(currentMetrics.totC)} g</Text>
                    </View>
                    <View style={[s.mTile, { borderColor: theme.fat + '55' }]}>
                      <AppIcon name="fat" size={12} color={theme.fat} />
                      <Text style={s.mVal}>{Math.round(currentMetrics.totF)} g</Text>
                    </View>
                  </View>
                </View>
              </View>
            </Animated.View>
          )}

          {/* Thumb-friendly Actions */}
          <View style={s.actionBar}>
            <Pressable style={[s.circleBtn, { borderColor: theme.dangerBorder }]} onPress={() => animateSwipe('left')}>
              <AppIcon name="close" size={26} color={theme.danger} strokeWidth={2.5} />
            </Pressable>
            <Pressable
              style={[s.circleBtnSm, { opacity: undoStack.length ? 1 : 0.35 }]}
              disabled={!undoStack.length}
              onPress={handleUndo}
            >
              <AppIcon name="undo" size={20} color={theme.text} />
            </Pressable>
            <Pressable style={[s.circleBtn, { backgroundColor: theme.accent, borderColor: theme.accent }]} onPress={() => animateSwipe('right')}>
              <AppIcon name="check" size={26} color={theme.onAccent} strokeWidth={2.7} />
            </Pressable>
          </View>
        </View>
      )}

      {/* TAB 2: FULL-SCREEN SCALED 4-MEAL PLAN */}
      {tab === 'plan' && (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={s.planContent} showsVerticalScrollIndicator={false}>
          <View style={s.rowBetween}>
            <Text style={s.scoreTxt}>Skóre týdne: {score.overall}/100</Text>
            <Pressable style={s.autoBtn} onPress={autoGenerateWeek}>
              <AppIcon name="sparkles" size={14} color={theme.onAccent} />
              <Text style={s.autoBtnTxt}>Auto plán</Text>
            </Pressable>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6 }}>
            {days.map((d) => {
              const on = d.iso === selectedDay;
              return (
                <Pressable
                  key={d.iso}
                  onPress={() => setSelectedDay(d.iso)}
                  style={[s.dayChip, on && { backgroundColor: theme.accent, borderColor: theme.accent }]}
                >
                  <Text style={[s.dayChipTxt, on && { color: theme.onAccent }]}>{d.shortLabel}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Compact 2-column top row: Snídaně + Svačina */}
          <View style={s.lightMealsRow}>
            {daySlots
              .filter((slot) => slot.key === 'b' || slot.key === 's')
              .map((slot) => {
                const calc = calcRecipeMetrics(slot.recipe, slot.mult, prices);
                return (
                  <SurfaceCard key={slot.slotKey} style={[s.lightMealCard, slot.cookedAt && { borderColor: theme.foodAccent + '88' }]}>
                    <Pressable style={{ gap: 8 }} onPress={() => setDetailSlot(slot)}>
                      <View style={s.rowBetween}>
                        <Text style={s.slotKicker}>{slot.label.toUpperCase()}</Text>
                        {slot.cookedAt && <AppIcon name="check" size={13} color={theme.foodAccent} strokeWidth={2.6} />}
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <FoodThumb image={slot.recipe.image} category={slot.recipe.category} size={48} />
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={[s.mealTitle, { fontSize: 12.5 }]} numberOfLines={2}>{slot.recipe.name}</Text>
                          <Text style={[s.muted, { fontSize: 11 }]}>
                            {formatEnergyValue(calc.totKcal, prefs.units, prefs.locale)} {energyUnitLabel(prefs.units)}
                            {prefs.visibility.prices && calc.costH !== null ? ` · ${formatMoney(calc.costH, prefs.units, prefs.locale)}` : ''}
                          </Text>
                        </View>
                      </View>
                      <View style={{ flexDirection: 'row', gap: 5 }}>
                        <Pressable
                          style={[s.miniBtn, { flex: 1 }]}
                          onPress={(ev) => {
                            ev.stopPropagation();
                            logToDiary(slot.recipe, slot.mult);
                          }}
                        >
                          <Text style={s.miniBtnTxt}>+ Deník</Text>
                        </Pressable>
                        <Pressable
                          style={[s.miniGhost, { flex: 1 }]}
                          onPress={(ev) => {
                            ev.stopPropagation();
                            setTinderSlot(slot.key);
                            setTab('tinder');
                          }}
                        >
                          <Text style={s.miniGhostTxt}>Změnit</Text>
                        </Pressable>
                      </View>
                    </Pressable>
                  </SurfaceCard>
                );
              })}
          </View>

          {/* Featured large main course hero cards: Oběd & Večeře */}
          {daySlots
            .filter((slot) => slot.key === 'l' || slot.key === 'd')
            .map((slot) => {
              const calc = calcRecipeMetrics(slot.recipe, slot.mult, prices);
              return (
                <SurfaceCard key={slot.slotKey} style={[s.heroMealCard, slot.cookedAt && { borderColor: theme.foodAccent + '88' }]}>
                  <Pressable style={{ gap: 11 }} onPress={() => setDetailSlot(slot)}>
                    <View style={s.rowBetween}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <AppIcon name="utensils" size={14} color={theme.accent} />
                        <Text style={[s.slotKicker, { fontSize: 11 }]}>{slot.label.toUpperCase()} · HLAVNÍ CHOD</Text>
                      </View>
                      {slot.cookedAt ? (
                        <Text style={{ color: theme.foodAccent, fontSize: 11, fontWeight: '900' }}>Uvařeno</Text>
                      ) : (
                        <Text style={[s.muted, { fontSize: 11.5, fontWeight: '700' }]}>{slot.recipe.mins} min</Text>
                      )}
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 13 }}>
                      <FoodThumb image={slot.recipe.image} category={slot.recipe.category} size={82} />
                      <View style={{ flex: 1, gap: 7 }}>
                        <Text style={[s.mealTitle, { fontSize: 16.5, lineHeight: 21 }]} numberOfLines={2}>
                          {slot.recipe.name}
                        </Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                          <View style={[s.heroBadge, { borderColor: theme.accent + '55' }]}>
                            <AppIcon name="flame" size={11} color={theme.accent} />
                            <Text style={s.heroBadgeTxt}>
                              {formatEnergyValue(calc.totKcal, prefs.units, prefs.locale)} {energyUnitLabel(prefs.units)}
                            </Text>
                          </View>
                          <View style={[s.heroBadge, { borderColor: theme.protein + '55' }]}>
                            <AppIcon name="protein" size={11} color={theme.protein} />
                            <Text style={s.heroBadgeTxt}>{Math.round(calc.totP)} g</Text>
                          </View>
                          <View style={[s.heroBadge, { borderColor: theme.carbs + '55' }]}>
                            <AppIcon name="carbs" size={11} color={theme.carbs} />
                            <Text style={s.heroBadgeTxt}>{Math.round(calc.totC)} g</Text>
                          </View>
                          <View style={[s.heroBadge, { borderColor: theme.fat + '55' }]}>
                            <AppIcon name="fat" size={11} color={theme.fat} />
                            <Text style={s.heroBadgeTxt}>{Math.round(calc.totF)} g</Text>
                          </View>
                          {prefs.visibility.prices && calc.costH !== null && (
                            <View style={[s.heroBadge, { borderColor: theme.pantryAccent + '66' }]}>
                              <AppIcon name="coin" size={11} color={theme.pantryAccent} />
                              <Text style={[s.heroBadgeTxt, { color: theme.pantryAccent }]}>
                                {formatMoney(calc.costH, prefs.units, prefs.locale)}
                              </Text>
                            </View>
                          )}
                        </View>
                      </View>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <SpringPressable
                        style={[s.miniBtn, { flex: 1.35, paddingVertical: 10, borderRadius: 12 }]}
                        onPress={(ev) => {
                          ev.stopPropagation();
                          logToDiary(slot.recipe, slot.mult);
                        }}
                      >
                        <Text style={[s.miniBtnTxt, { fontSize: 13 }]}>+ Zapsat do deníku</Text>
                      </SpringPressable>
                      <SpringPressable
                        style={[s.miniGhost, { flex: 0.9, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: theme.border }]}
                        onPress={(ev) => {
                          ev.stopPropagation();
                          setTinderSlot(slot.key);
                          setTab('tinder');
                        }}
                      >
                        <Text style={[s.miniGhostTxt, { fontSize: 13 }]}>Změnit</Text>
                      </SpringPressable>
                    </View>
                  </Pressable>
                </SurfaceCard>
              );
            })}
        </ScrollView>
      )}

      {/* TAB 3: PANTRY & SHOPPING */}
      {tab === 'stock' && (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={s.planContent} showsVerticalScrollIndicator={false}>
          <LiquidSegmentControl<'shop' | 'pantry'>
            items={[
              { key: 'shop', label: `Nákup (${shopping.toBuy.length})` },
              { key: 'pantry', label: `Spíž (${ING_IDS.filter((id) => (state.stock[id] ?? 0) > 0).length})` },
            ]}
            activeKey={stockTab}
            onChange={setStockTab}
            compact
          />

          {stockTab === 'shop' ? (
            <>
              {prefs.visibility.prices && (
                <View style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View style={s.costBox}>
                      <Text style={s.costLbl}>CELKEM BALENÍ</Text>
                      <Text style={[s.costVal, { color: theme.pantryAccent }]}>
                        ~{formatMoney(shopCost.totalPacksH, prefs.units, prefs.locale)}
                      </Text>
                    </View>
                    <View style={s.costBox}>
                      <Text style={s.costLbl}>SPOTŘEBA</Text>
                      <Text style={s.costVal}>
                        ~{formatMoney(shopCost.totalConsumedH, prefs.units, prefs.locale)}
                      </Text>
                    </View>
                  </View>
                  <Pressable
                    onPress={() => {
                      setBudgetDraft(state.weeklyBudgetKc ? String(state.weeklyBudgetKc) : '');
                      setBudgetOpen(true);
                    }}
                    style={[s.fillBtn, { justifyContent: 'space-between' }]}
                  >
                    <Text style={s.fillBtnTxt}>
                      {state.weeklyBudgetKc ? `Rozpočet: ${state.weeklyBudgetKc} Kč / týden` : 'Nastavit týdenní rozpočet'}
                    </Text>
                    {state.weeklyBudgetKc ? (
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '800',
                          color:
                            shopCost.totalPacksH <= state.weeklyBudgetKc * 100
                              ? theme.recoveryFresh
                              : theme.danger,
                        }}
                      >
                        {shopCost.totalPacksH <= state.weeklyBudgetKc * 100
                          ? `Zbývá ~${Math.round((state.weeklyBudgetKc * 100 - shopCost.totalPacksH) / 100)} Kč`
                          : `Nad limit +${Math.round((shopCost.totalPacksH - state.weeklyBudgetKc * 100) / 100)} Kč`}
                      </Text>
                    ) : (
                      <AppIcon name="chevronRight" size={14} color={theme.accent} />
                    )}
                  </Pressable>
                </View>
              )}

              {checkedCount > 0 && (
                <Pressable
                  style={[s.fillBtn, { backgroundColor: hexToRgba(theme.recoveryFresh, 0.16), borderColor: theme.recoveryFresh }]}
                  onPress={moveBoughtToPantry}
                >
                  <AppIcon name="check" size={14} color={theme.recoveryFresh} strokeWidth={2.6} />
                  <Text style={[s.fillBtnTxt, { color: theme.recoveryFresh }]}>
                    Přesunout koupené do spíže ({checkedCount})
                  </Text>
                </Pressable>
              )}

              {shopping.toBuy.length > 0 && (
                <Pressable style={s.fillBtn} onPress={buyAllMissing}>
                  <AppIcon name="cart" size={14} color={theme.accent} />
                  <Text style={s.fillBtnTxt}>Označit vše jako nakoupené</Text>
                </Pressable>
              )}

              {shopping.toBuy.length === 0 ? (
                <View style={s.emptyBox}><Text style={s.muted}>Spíž pokrývá celý týden.</Text></View>
              ) : (
                shopping.toBuy.map((row) => {
                  const ing = INGS[row.id];
                  const itemCost = shopCost.byId[row.id];
                  const isChecked = Boolean(state.bought[row.id]);
                  return (
                    <View
                      key={row.id}
                      style={[
                        s.shopRow,
                        isChecked && { borderColor: theme.recoveryFresh, backgroundColor: hexToRgba(theme.recoveryFresh, 0.1) },
                      ]}
                    >
                      <Pressable
                        hitSlop={8}
                        onPress={() => toggleBought(row.id)}
                        style={[
                          s.checkCircle,
                          isChecked && { backgroundColor: theme.recoveryFresh, borderColor: theme.recoveryFresh },
                        ]}
                        accessibilityLabel={isChecked ? 'Odznačit položku' : 'Označit jako koupené'}
                      >
                        {isChecked && <AppIcon name="check" size={13} color="#07130C" strokeWidth={3} />}
                      </Pressable>
                      <FoodThumb image={ing.image} category={ing.category} size={40} />
                      <Pressable style={{ flex: 1, minWidth: 0, gap: 2 }} onPress={() => toggleBought(row.id)}>
                        <Text
                          style={[
                            s.mealTitle,
                            isChecked && { textDecorationLine: 'line-through', color: theme.textMuted },
                          ]}
                          numberOfLines={1}
                        >
                          {ing.name}
                        </Text>
                        <Text style={s.muted} numberOfLines={1}>
                          {row.buyG} {ing.unit} · {itemCost?.packs ?? 1}× bal.
                          {prefs.visibility.prices && itemCost ? ` · ~${formatMoney(itemCost.packCostH, prefs.units, prefs.locale)}` : ''}
                        </Text>
                      </Pressable>
                      <Pressable onPress={() => setDealIng(ing)} style={s.dealChip}>
                        <AppIcon name="tag" size={12} color={theme.pantryAccent} />
                        <Text style={s.dealChipTxt}>Koupit</Text>
                      </Pressable>
                    </View>
                  );
                })
              )}
            </>
          ) : (
            <View style={{ gap: 10 }}>
              <Pressable onPress={() => setExpensesOpen(true)} style={s.expenseBar}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1, minWidth: 0 }}>
                  <AppIcon name="coin" size={18} color={theme.pantryAccent} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.mealTitle} numberOfLines={1}>
                      Výdaje za jídlo · {formatMoney(expenseSummary7d.total7dH, prefs.units, prefs.locale)}
                    </Text>
                    <Text style={s.muted} numberOfLines={1}>
                      Posledních 7 dní · graf, kategorie a AI tipy
                    </Text>
                  </View>
                </View>
                <AppIcon name="chevronRight" size={16} color={theme.pantryAccent} />
              </Pressable>

              <View style={s.pantryGrid}>
                {ING_IDS.map((id) => {
                  const ing = INGS[id];
                  const haveG = state.stock[id] ?? 0;
                  const step = ing.defG >= 500 ? 250 : 100;
                  return (
                    <Pressable
                      key={id}
                      onPress={() => openAddToPantry(id)}
                      style={[s.pantryCard, haveG > 0 && { borderColor: theme.accentBorder }]}
                    >
                      <FoodThumb image={ing.image} category={ing.category} size={56} />
                      <Text style={s.pantryName} numberOfLines={1}>{ing.name}</Text>
                      <Text style={s.muted}>{haveG} {ing.unit}</Text>
                      <View style={s.qtyRow}>
                        <Pressable
                          style={s.qtyBtn}
                          onPress={(ev) => {
                            ev.stopPropagation();
                            setStockGrams(id, Math.max(0, haveG - step));
                          }}
                        >
                          <Text style={s.qtyTxt}>−</Text>
                        </Pressable>
                        <Pressable
                          style={s.qtyBtn}
                          onPress={(ev) => {
                            ev.stopPropagation();
                            openAddToPantry(id);
                          }}
                        >
                          <Text style={s.qtyTxt}>+</Text>
                        </Pressable>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          )}
        </ScrollView>
      )}

      {/* Recipe Detail Modal */}
      <Modal visible={Boolean(detailSlot)} transparent animationType="slide" onRequestClose={() => setDetailSlot(null)}>
        <View style={s.sheetBg}>
          <View style={s.sheet}>
            <View style={s.handle} />
            {detailSlot && (
              <>
                <View style={s.rowBetween}>
                  <Text style={s.sheetTitle} numberOfLines={2}>{detailSlot.recipe.name}</Text>
                  <Pressable onPress={() => setDetailSlot(null)} hitSlop={8}>
                    <AppIcon name="close" size={20} color={theme.textMuted} />
                  </Pressable>
                </View>
                <ScrollView style={{ maxHeight: 300 }} contentContainerStyle={{ gap: 8 }}>
                  {detailSlot.recipe.items.map(([id, baseG]) => (
                    <View key={id} style={s.rowBetween}>
                      <Text style={s.ingTxt}>{INGS[id].name}</Text>
                      <Text style={s.muted}>{Math.round(baseG * detailSlot.mult)} {INGS[id].unit}</Text>
                    </View>
                  ))}
                  {detailSlot.recipe.steps.map((st, i) => (
                    <Text key={i} style={s.stepTxt}>{i + 1}. {st}</Text>
                  ))}
                </ScrollView>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Pressable style={s.fillBtn} onPress={() => void guide(detailSlot.recipe.id, detailSlot.recipe.name)}>
                    <AppIcon name="externalLink" size={13} color={theme.accent} />
                    <Text style={s.fillBtnTxt}>Návod</Text>
                  </Pressable>
                  {!detailSlot.cookedAt && (
                    <Pressable
                      style={[s.autoBtn, { flex: 1, justifyContent: 'center' }]}
                      onPress={() => confirmCook(detailSlot.slotKey, detailSlot.recipe, detailSlot.mult)}
                    >
                      <Text style={s.autoBtnTxt}>Uvařeno (odečíst)</Text>
                    </Pressable>
                  )}
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* Weekly Budget Modal (keyboard-safe centered card + auto-regenerate) */}
      <Modal visible={budgetOpen} transparent animationType="fade" onRequestClose={() => setBudgetOpen(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'padding'}
          style={s.centerModalBg}
        >
          <View style={s.centerModalCard}>
            <View style={s.rowBetween}>
              <Text style={s.sheetTitle}>Týdenní rozpočet (Kč)</Text>
              <Pressable onPress={() => setBudgetOpen(false)} hitSlop={8}>
                <AppIcon name="close" size={20} color={theme.textMuted} />
              </Pressable>
            </View>
            <Text style={s.muted}>
              Po uložení se týdenní plán automaticky přegeneruje tak, aby se do limitu vešel — nebo ti ukáže nejnižší možnou cenu.
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {[1200, 1600, 2200, 3000].map((preset) => (
                <Pressable
                  key={preset}
                  onPress={() => setBudgetDraft(String(preset))}
                  style={[
                    s.dayChip,
                    budgetDraft.replace(/[^0-9]/g, '') === String(preset) && {
                      backgroundColor: theme.accentSoft,
                      borderColor: theme.accent,
                    },
                  ]}
                >
                  <Text style={s.dayChipTxt}>{preset.toLocaleString('cs-CZ')} Kč</Text>
                </Pressable>
              ))}
            </View>
            <TextInput
              value={budgetDraft}
              onChangeText={setBudgetDraft}
              keyboardType="number-pad"
              autoFocus
              placeholder="např. 1800"
              placeholderTextColor={theme.textDim}
              onSubmitEditing={() => applyBudgetAndRegenerate(budgetDraft)}
              style={{
                backgroundColor: theme.modalCardBg,
                borderWidth: 1.5,
                borderColor: theme.accentBorder,
                borderRadius: 14,
                paddingHorizontal: 14,
                paddingVertical: 13,
                color: theme.text,
                fontSize: 22,
                fontWeight: '900',
                fontVariant: ['tabular-nums'],
                textAlign: 'center',
              }}
            />
            <Text style={{ color: theme.accent, fontSize: 12, fontWeight: '800', textAlign: 'center' }}>
              {budgetDraft.replace(/[^0-9]/g, '')
                ? `Zadaný limit: ${Number(budgetDraft.replace(/[^0-9]/g, '')).toLocaleString('cs-CZ')} Kč / týden`
                : 'Zadej částku (nebo nech prázdné pro zrušení limitu)'}
            </Text>
            <Pressable
              style={[s.autoBtn, { justifyContent: 'center', paddingVertical: 13 }]}
              onPress={() => applyBudgetAndRegenerate(budgetDraft)}
            >
              <Text style={s.autoBtnTxt}>Uložit a přegenerovat</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Add to Pantry + Expense Prompt Modal */}
      <Modal visible={Boolean(addStockTarget)} transparent animationType="fade" onRequestClose={() => setAddStockTarget(null)}>
        <KeyboardAvoidingView behavior="padding" style={s.centerModalBg}>
          <View style={s.centerModalCard}>
            {addStockTarget && (() => {
              const ing = INGS[addStockTarget];
              return (
                <>
                  <View style={s.rowBetween}>
                    <Text style={s.sheetTitle} numberOfLines={1}>Přidat: {ing.name}</Text>
                    <Pressable onPress={() => setAddStockTarget(null)} hitSlop={8}>
                      <AppIcon name="close" size={20} color={theme.textMuted} />
                    </Pressable>
                  </View>
                  <Text style={s.muted}>Množství ({ing.unit})</Text>
                  <TextInput
                    value={addStockQty}
                    onChangeText={setAddStockQty}
                    keyboardType="number-pad"
                    style={{
                      backgroundColor: theme.modalCardBg,
                      borderWidth: 1,
                      borderColor: theme.border,
                      borderRadius: 12,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      color: theme.text,
                      fontSize: 16,
                      fontWeight: '800',
                    }}
                  />
                  <View style={s.rowBetween}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.mealTitle}>Započítat do výdajů</Text>
                      <Text style={s.muted}>Přidá nákup do grafu a AI tipů</Text>
                    </View>
                    <Switch
                      value={addStockLogCost}
                      onValueChange={setAddStockLogCost}
                      trackColor={{ false: theme.border, true: theme.accentBorder }}
                      thumbColor={addStockLogCost ? theme.accent : theme.textMuted}
                    />
                  </View>
                  {addStockLogCost && (
                    <TextInput
                      value={addStockPriceKc}
                      onChangeText={setAddStockPriceKc}
                      keyboardType="decimal-pad"
                      placeholder="Cena nákupu v Kč"
                      placeholderTextColor={theme.textDim}
                      style={{
                        backgroundColor: theme.modalCardBg,
                        borderWidth: 1,
                        borderColor: theme.accentBorder,
                        borderRadius: 12,
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                        color: theme.text,
                        fontSize: 16,
                        fontWeight: '800',
                      }}
                    />
                  )}
                  <Pressable
                    style={[s.autoBtn, { justifyContent: 'center', paddingVertical: 12 }]}
                    onPress={confirmAddToPantry}
                  >
                    <Text style={s.autoBtnTxt}>Přidat do spíže</Text>
                  </Pressable>
                </>
              );
            })()}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {expensesOpen && (
        <ExpensesModal
          purchases={state.expenses}
          diaryEntries={props.all}
          weeklyBudgetKc={state.weeklyBudgetKc}
          today={props.day}
          onAddPurchase={(rec) =>
            commit({ ...stateRef.current, expenses: [...stateRef.current.expenses, rec].slice(-120) })
          }
          onRemovePurchase={(id) =>
            commit({ ...stateRef.current, expenses: stateRef.current.expenses.filter((x) => x.id !== id) })
          }
          onClose={() => setExpensesOpen(false)}
        />
      )}

      {/* Deal Links Modal */}
      <Modal visible={Boolean(dealIng)} transparent animationType="slide" onRequestClose={() => setDealIng(null)}>
        <View style={s.sheetBg}>
          <View style={s.sheet}>
            <View style={s.handle} />
            <View style={s.rowBetween}>
              <Text style={s.sheetTitle}>{dealIng?.name}</Text>
              <Pressable onPress={() => setDealIng(null)} hitSlop={8}>
                <AppIcon name="close" size={20} color={theme.textMuted} />
              </Pressable>
            </View>
            {dealIng && buildDealLinks(dealIng.dealQuery).map((link) => (
              <Pressable
                key={link.store}
                style={s.dealRow}
                onPress={() => void Linking.openURL(link.url).catch(() => appAlert('Chyba', 'Odkaz nelze otevřít.'))}
              >
                <AppIcon name="tag" size={15} color={theme.pantryAccent} />
                <Text style={[s.ingTxt, { flex: 1 }]}>{link.store}</Text>
                <AppIcon name="externalLink" size={15} color={theme.pantryAccent} />
              </Pressable>
            ))}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' },
    topTabs: {
      flexDirection: 'row',
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      paddingHorizontal: 14,
      gap: 18,
    },
    topTabBtn: { alignItems: 'center', paddingVertical: 10, gap: 6 },
    topTabTxt: { color: theme.textMuted, fontSize: 13.5, fontWeight: '700' },
    topTabLine: { height: 2.5, width: 28, borderRadius: 2, backgroundColor: 'transparent' },
    checkCircle: {
      width: 24,
      height: 24,
      borderRadius: 12,
      borderWidth: 1.8,
      borderColor: theme.border,
      backgroundColor: theme.surfaceSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    expenseBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      backgroundColor: theme.card,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: theme.pantryAccent + '66',
      paddingHorizontal: 13,
      paddingVertical: 11,
    },
    tinderWrap: { flex: 1, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 16, justifyContent: 'space-between', gap: 10 },
    slotBar: { flexDirection: 'column', alignItems: 'stretch', gap: 7 },
    dayStepper: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      paddingHorizontal: 4,
      height: 36,
    },
    dayArrow: { paddingHorizontal: 4, height: 34, justifyContent: 'center' },
    dayTxt: { color: theme.text, fontSize: 12.5, fontWeight: '800', minWidth: 44, textAlign: 'center' },
    slotPills: { flexDirection: 'row', gap: 5 },
    slotPill: {
      flex: 1,
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      paddingHorizontal: 4,
      height: 36,
      alignItems: 'center',
      justifyContent: 'center',
    },
    slotPillTxt: { color: theme.textMuted, fontSize: 11.5, fontWeight: '800' },
    swipeCard: {
      flex: 1,
      maxHeight: 420,
      backgroundColor: theme.card,
      borderRadius: 26,
      borderWidth: 1,
      borderColor: theme.border,
      overflow: 'hidden',
      justifyContent: 'space-between',
    },
    cardHero: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.surfaceSubtle,
      padding: 16,
    },
    pantryPill: {
      position: 'absolute',
      top: 12,
      right: 12,
      backgroundColor: theme.cardElevated,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 99,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    pantryPillTxt: { color: theme.accent, fontSize: 11, fontWeight: '800' },
    cardBody: { padding: 16, gap: 10 },
    cardTitle: { color: theme.text, fontSize: 19, fontWeight: '900', letterSpacing: -0.3 },
    metaRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
    metaChip: {
      color: theme.textMuted,
      fontSize: 12,
      fontWeight: '700',
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 8,
      paddingHorizontal: 8,
      paddingVertical: 3,
      overflow: 'hidden',
    },
    macroRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    mTile: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderRadius: 12,
      paddingVertical: 8,
    },
    mVal: { color: theme.text, fontSize: 12.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
    actionBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 20, paddingVertical: 4 },
    circleBtn: {
      width: 62,
      height: 62,
      borderRadius: 31,
      borderWidth: 1.5,
      backgroundColor: theme.card,
      alignItems: 'center',
      justifyContent: 'center',
    },
    circleBtnSm: {
      width: 48,
      height: 48,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.card,
      alignItems: 'center',
      justifyContent: 'center',
    },
    planContent: { padding: 14, gap: 10, paddingBottom: 92 },
    rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    scoreTxt: { color: theme.text, fontSize: 15, fontWeight: '900' },
    autoBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: theme.accent,
      paddingHorizontal: 13,
      paddingVertical: 8,
      borderRadius: 99,
    },
    autoBtnTxt: { color: theme.onAccent, fontSize: 12.5, fontWeight: '800' },
    dayChip: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 11,
      paddingHorizontal: 12,
      paddingVertical: 7,
    },
    dayChipTxt: { color: theme.textMuted, fontSize: 12.5, fontWeight: '800' },
    mealCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 11,
      backgroundColor: theme.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 11,
    },
    lightMealsRow: { flexDirection: 'row', gap: 9 },
    lightMealCard: { flex: 1, padding: 11 },
    heroMealCard: { padding: 15 },
    heroBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderRadius: 8,
      paddingHorizontal: 7,
      paddingVertical: 3,
    },
    heroBadgeTxt: { color: theme.text, fontSize: 11, fontWeight: '800', fontVariant: ['tabular-nums'] },
    slotKicker: { color: theme.accent, fontSize: 10, fontWeight: '900', letterSpacing: 0.7 },
    mealTitle: { color: theme.text, fontSize: 14, fontWeight: '800' },
    muted: { color: theme.textMuted, fontSize: 12 },
    miniBtn: { backgroundColor: theme.accentSoft, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 5, alignItems: 'center' },
    miniBtnTxt: { color: theme.accent, fontSize: 11, fontWeight: '800' },
    miniGhost: { backgroundColor: theme.surfaceSubtle, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 5, alignItems: 'center' },
    miniGhostTxt: { color: theme.textMuted, fontSize: 11, fontWeight: '700' },
    seg: { flexDirection: 'row', backgroundColor: theme.card, borderRadius: 12, borderWidth: 1, borderColor: theme.border, padding: 3 },
    segBtn: { flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center' },
    segOn: { backgroundColor: theme.accent },
    segTxt: { color: theme.textMuted, fontSize: 13, fontWeight: '700' },
    segTxtOn: { color: theme.onAccent, fontWeight: '800' },
    costBox: { flex: 1, backgroundColor: theme.card, borderRadius: 14, borderWidth: 1, borderColor: theme.border, padding: 12, gap: 2 },
    costLbl: { color: theme.textMuted, fontSize: 10.5, fontWeight: '800' },
    costVal: { color: theme.text, fontSize: 18, fontWeight: '900', fontVariant: ['tabular-nums'] },
    fillBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: theme.accentSoft,
      borderWidth: 1,
      borderColor: theme.accentBorder,
      borderRadius: 12,
      paddingVertical: 9,
      paddingHorizontal: 12,
    },
    fillBtnTxt: { color: theme.accent, fontSize: 12.5, fontWeight: '800' },
    emptyBox: { backgroundColor: theme.card, borderRadius: 16, padding: 22, alignItems: 'center', borderWidth: 1, borderColor: theme.border },
    shopRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: theme.card, borderRadius: 15, borderWidth: 1, borderColor: theme.border, padding: 10 },
    dealChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: theme.surfaceSubtle, borderWidth: 1, borderColor: theme.border, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7 },
    dealChipTxt: { color: theme.pantryAccent, fontSize: 12, fontWeight: '800' },
    pantryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    pantryCard: { width: '48.6%', backgroundColor: theme.card, borderRadius: 16, borderWidth: 1, borderColor: theme.border, padding: 10, alignItems: 'center', gap: 4 },
    pantryName: { color: theme.text, fontSize: 12.5, fontWeight: '800' },
    qtyRow: { flexDirection: 'row', gap: 8, marginTop: 2 },
    qtyBtn: { width: 38, height: 32, borderRadius: 9, backgroundColor: theme.surfaceSubtle, borderWidth: 1, borderColor: theme.border, alignItems: 'center', justifyContent: 'center' },
    qtyTxt: { color: theme.text, fontSize: 16, fontWeight: '800' },
    sheetBg: { flex: 1, backgroundColor: theme.overlay, justifyContent: 'flex-end' },
    centerModalBg: { flex: 1, backgroundColor: theme.overlay, justifyContent: 'center', paddingHorizontal: 18 },
    centerModalCard: {
      backgroundColor: theme.modalSurface,
      borderRadius: 24,
      padding: 18,
      gap: 12,
      borderWidth: 1.2,
      borderColor: theme.glassRimTop,
    },
    sheet: { backgroundColor: theme.modalSurface, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 18, paddingTop: 10, gap: 12, borderTopWidth: 1.2, borderTopColor: theme.glassRimTop },
    handle: { width: 38, height: 4, borderRadius: 2, backgroundColor: theme.border, alignSelf: 'center', marginBottom: 2 },
    sheetTitle: { flex: 1, color: theme.text, fontSize: 17, fontWeight: '900' },
    ingTxt: { color: theme.text, fontSize: 13.5, fontWeight: '600' },
    stepTxt: { color: theme.textMuted, fontSize: 13, lineHeight: 19 },
    dealRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: theme.modalCardBg, borderRadius: 13, borderWidth: 1, borderColor: theme.border, padding: 13 },
  });
