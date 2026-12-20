export type AiMealSlot = 'b' | 's' | 'l' | 'd';

export type AiMealSlotAction = {
  offset: number;
  slot: AiMealSlot;
  recipeId: string;
  mult: number;
};

export type AiMealPlanCourse = {
  slot: AiMealSlot;
  rawName: string;
  recipeId?: string;
  mult: number;
  kcal?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
};

export type AiAction =
  | {
      type: 'create_workout_template';
      title: string;
      moves: string[];
      note?: string;
    }
  | {
      type: 'update_meal_plan';
      title: string;
      slots: AiMealSlotAction[];
      note?: string;
    }
  | {
      type: 'import_ai_meal_plan';
      title: string;
      courses: AiMealPlanCourse[];
      note?: string;
    }
  | {
      type: 'log_food';
      name: string;
      qty: number;
      unit: 'g' | 'ml';
      kcal?: number;
      protein?: number;
      carbs?: number;
      fat?: number;
      calcium?: number;
      costKc?: number;
    }
  | {
      type: 'set_weekly_budget';
      weeklyBudgetKc: number;
      note?: string;
    };

function posNum(v: unknown, max: number): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > max) return undefined;
  return v;
}

function nonNegKnownNum(v: unknown, max: number): number | undefined {
  // Note: AI should omit unknown nutrients rather than emitting 0.
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > max) return undefined;
  return Math.round(v * 10) / 10;
}

function validateAction(
  raw: unknown,
  validRecipes: Set<string>,
  knownMovesByLow: Map<string, string>,
): AiAction | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;

  if (o.type === 'create_workout_template') {
    const title = typeof o.title === 'string' ? o.title.trim().slice(0, 64) : '';
    const movesRaw = Array.isArray(o.moves) ? o.moves : [];
    const seen = new Set<string>();
    const moves: string[] = [];
    for (const m of movesRaw) {
      if (typeof m !== 'string') continue;
      const trimmed = m.trim().slice(0, 96);
      if (!trimmed) continue;
      const canonical = knownMovesByLow.get(trimmed.toLowerCase()) ?? trimmed;
      const key = canonical.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        moves.push(canonical);
      }
      if (moves.length >= 12) break;
    }
    if (!title || moves.length === 0) return null;
    const note = typeof o.note === 'string' && o.note.trim() ? o.note.trim().slice(0, 160) : undefined;
    return { type: 'create_workout_template', title, moves, note };
  }

  if (o.type === 'update_meal_plan') {
    const title = typeof o.title === 'string' ? o.title.trim().slice(0, 64) : 'Návrh jídelníčku';
    const slotsRaw = Array.isArray(o.slots) ? o.slots : [];
    const slots: AiMealSlotAction[] = [];
    for (const sl of slotsRaw) {
      if (!sl || typeof sl !== 'object') continue;
      const s = sl as Record<string, unknown>;
      const recipeId = typeof s.recipeId === 'string' ? s.recipeId.trim() : '';
      if (!validRecipes.has(recipeId)) continue;
      const slot =
        s.slot === 'b' || s.slot === 's' || s.slot === 'l' || s.slot === 'd' ? s.slot : null;
      if (!slot) continue;
      const offsetRaw = typeof s.offset === 'number' && Number.isFinite(s.offset) ? Math.round(s.offset) : 0;
      const offset = Math.max(0, Math.min(6, offsetRaw));
      const multRaw = typeof s.mult === 'number' && Number.isFinite(s.mult) ? s.mult : 1;
      const mult = Math.max(0.5, Math.min(3, Math.round(multRaw * 2) / 2));
      slots.push({ offset, slot, recipeId, mult });
      if (slots.length >= 28) break;
    }
    if (slots.length === 0) return null;
    const note = typeof o.note === 'string' && o.note.trim() ? o.note.trim().slice(0, 160) : undefined;
    return { type: 'update_meal_plan', title, slots, note };
  }

  if (o.type === 'log_food') {
    const name = typeof o.name === 'string' ? o.name.trim().slice(0, 80) : '';
    const qty = posNum(o.qty, 10000);
    const unit = o.unit === 'ml' ? 'ml' : o.unit === 'g' ? 'g' : null;
    if (!name || !qty || !unit) return null;
    const action: AiAction = {
      type: 'log_food',
      name,
      qty: Math.round(qty),
      unit,
    };
    const kcal = posNum(o.kcal, 1200);
    if (kcal !== undefined) action.kcal = Math.round(kcal);
    const protein = nonNegKnownNum(o.protein, 100);
    if (protein !== undefined && (o.protein !== 0 || kcal !== undefined)) action.protein = protein;
    const carbs = nonNegKnownNum(o.carbs, 100);
    if (carbs !== undefined && (o.carbs !== 0 || kcal !== undefined)) action.carbs = carbs;
    const fat = nonNegKnownNum(o.fat, 100);
    if (fat !== undefined && (o.fat !== 0 || kcal !== undefined)) action.fat = fat;
    const calcium = posNum(o.calcium, 3000);
    if (calcium !== undefined) action.calcium = Math.round(calcium);
    const costKc = posNum(o.costKc, 10000);
    if (costKc !== undefined) action.costKc = Math.round(costKc * 100) / 100;
    return action;
  }

  if (o.type === 'set_weekly_budget') {
    const weeklyBudgetKc = posNum(o.weeklyBudgetKc, 50000);
    if (weeklyBudgetKc === undefined || weeklyBudgetKc < 200) return null;
    const note = typeof o.note === 'string' && o.note.trim() ? o.note.trim().slice(0, 160) : undefined;
    return { type: 'set_weekly_budget', weeklyBudgetKc: Math.round(weeklyBudgetKc), note };
  }

  return null;
}

export function extractAiActions(
  rawReply: string,
  opts: { validRecipeIds: readonly string[]; knownExerciseNames: readonly string[] },
): { cleanText: string; actions: AiAction[] } {
  const validRecipes = new Set(opts.validRecipeIds);
  const knownMovesByLow = new Map(opts.knownExerciseNames.map((n) => [n.toLowerCase(), n]));
  const actions: AiAction[] = [];

  const fenceRegex = /```forma-action\s*([\s\S]*?)```/gi;
  const cleanText = (rawReply ?? '')
    .replace(fenceRegex, (_whole, body: string) => {
      try {
        const parsed = JSON.parse(body.trim()) as unknown;
        const list = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of list) {
          const valid = validateAction(item, validRecipes, knownMovesByLow);
          if (valid) actions.push(valid);
        }
      } catch {
        // Malformed action JSON is silently stripped from bubble without crashing UI
      }
      return '';
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { cleanText, actions };
}

const CS_STOPWORDS = new Set([
  's',
  'se',
  'a',
  'i',
  'na',
  'do',
  'z',
  'ze',
  'v',
  've',
  'po',
  'pro',
  'od',
  'nebo',
  'k',
  'ke',
  'u',
  'gram',
  'gramu',
  'porce',
  'g',
  'ml',
  'ks',
  'kcal',
  'cca',
  'asi',
]);

function foldCz(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function tokenizeFood(text: string): string[] {
  return foldCz(text)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !CS_STOPWORDS.has(w));
}

function parseExplicitNum(text: string, re: RegExp, max: number): number | undefined {
  const m = text.match(re);
  if (!m?.[1]) return undefined;
  const val = Number(m[1].replace(',', '.'));
  if (!Number.isFinite(val) || val <= 0 || val > max) return undefined;
  return Math.round(val * 10) / 10;
}

export function extractFallbackMealPlanAction(
  rawReply: string,
  recipes: readonly { id: string; name: string; ingredients?: readonly string[] }[],
): AiAction | null {
  if (!rawReply || !rawReply.trim()) return null;

  const lines = rawReply
    .replace(/```[\s\S]*?```/g, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const courseRe =
    /^(?:[-*•]\s*)?(?:\d+\.\s*)?(?:\*\*|__)?(?:#+\s*)?(dopoledni\s+svacina|odpoledni\s+svacina|svacina|snidane|obed|vecere)(?:\*\*|__)?\s*(?:\([^)]*\)\s*)?[:–—-]\s*(.+)$/i;

  const found = new Map<AiMealSlot, AiMealPlanCourse>();

  for (const rawLine of lines) {
    const cleanLine = rawLine.replace(/\*+/g, '').replace(/__+/g, '').replace(/`/g, '').trim();
    const folded = foldCz(cleanLine);
    const match = folded.match(courseRe);
    if (!match) continue;

    // Extract the original accented part after the separator
    const sepIdx = cleanLine.search(/[:–—]/);
    const dashIdx = sepIdx >= 0 ? sepIdx : cleanLine.indexOf(' - ');
    const afterSep =
      dashIdx >= 0
        ? cleanLine.slice(dashIdx + (cleanLine[dashIdx] === ' ' ? 3 : 1)).trim()
        : '';
    if (!afterSep || afterSep.length < 3) continue;

    const label = match[1].toLowerCase();
    const slot: AiMealSlot = label.includes('snidane')
      ? 'b'
      : label.includes('svacina')
        ? 's'
        : label.includes('obed')
          ? 'l'
          : 'd';

    if (found.has(slot)) continue;

    // Clean trailing macro annotations for display name
    const displayName = afterSep
      .replace(/\s*\(\s*~?\d[\d\s,.]*\s*(?:kcal|kj|g\s*b|bilkovin)[^)]*\)\s*$/i, '')
      .replace(/\s*[-–—]\s*~?\d[\d\s,.]*\s*kcal.*$/i, '')
      .trim()
      .slice(0, 88);
    if (!displayName) continue;

    const foodTokens = tokenizeFood(displayName);
    const foodFolded = foldCz(displayName);

    let bestId: string | undefined;
    let bestScore = 0;

    for (const r of recipes) {
      const rFolded = foldCz(r.name);
      if (foodFolded.includes(rFolded) || (foodFolded.length >= 6 && rFolded.includes(foodFolded))) {
        bestId = r.id;
        bestScore = 1;
        break;
      }
      const rTokens = tokenizeFood(r.name);
      if (rTokens.length === 0 || foodTokens.length === 0) continue;
      let hits = 0;
      for (const rt of rTokens) {
        if (foodTokens.some((ft) => ft === rt || (ft.length >= 4 && rt.startsWith(ft.slice(0, 4))))) {
          hits += 1;
        }
      }
      const score = hits / Math.min(rTokens.length, Math.max(1, foodTokens.length));
      if (score > bestScore) {
        bestScore = score;
        bestId = r.id;
      }
    }

    const kcal = parseExplicitNum(folded, /~?\s*(\d{2,4}(?:[.,]\d)?)\s*kcal/i, 3000);
    const protein = parseExplicitNum(folded, /(\d{1,3}(?:[.,]\d)?)\s*g\s*(?:bilkovin|protein|b\b)/i, 250);
    const carbs = parseExplicitNum(folded, /(\d{1,3}(?:[.,]\d)?)\s*g\s*(?:sacharid|carbs|s\b)/i, 400);
    const fat = parseExplicitNum(folded, /(\d{1,3}(?:[.,]\d)?)\s*g\s*(?:tuk|fat|t\b)/i, 250);

    const course: AiMealPlanCourse = {
      slot,
      rawName: displayName,
      mult: 1,
    };
    if (bestId && bestScore >= 0.45) course.recipeId = bestId;
    if (kcal !== undefined) course.kcal = Math.round(kcal);
    if (protein !== undefined) course.protein = protein;
    if (carbs !== undefined) course.carbs = carbs;
    if (fat !== undefined) course.fat = fat;

    found.set(slot, course);
  }

  const order: AiMealSlot[] = ['b', 's', 'l', 'd'];
  const courses = order.map((sl) => found.get(sl)).filter((c): c is AiMealPlanCourse => Boolean(c));
  if (courses.length < 2) return null;

  return {
    type: 'import_ai_meal_plan',
    title: 'Jídelníček z AI odpovědi',
    courses,
    note: 'Rozpoznáno automaticky z textu odpovědi. U nespárovaných jídel zůstanou neznámé živiny prázdné.',
  };
}
