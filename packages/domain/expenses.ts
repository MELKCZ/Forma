import type { Entry } from './index';

export type ExpenseCategory = 'meat' | 'dairy' | 'fruit' | 'other';

export type PurchaseRecord = {
  id: string;
  day: string;
  ingId?: string;
  name: string;
  amountG?: number;
  unit?: 'g' | 'ml';
  costH: number;
  category: ExpenseCategory;
  source: 'pantry' | 'shop' | 'manual';
};

export type ExpenseCategoryBreakdown = {
  category: ExpenseCategory;
  label: string;
  costH: number;
  sharePct: number;
};

export type ExpenseTip = {
  title: string;
  detail: string;
  estSaveH?: number;
};

export type ExpenseSummary = {
  total7dH: number;
  total30dH: number;
  diaryConsumed7dH: number | null;
  diaryKnownCount7d: number;
  weeklyBudgetH: number | null;
  budgetDeltaH: number | null;
  dailyBars: { day: string; costH: number }[];
  byCategory: ExpenseCategoryBreakdown[];
  topCostItems: PurchaseRecord[];
  tips: ExpenseTip[];
};

export const EXPENSE_CATEGORY_LABEL: Record<ExpenseCategory, string> = {
  meat: 'Maso & ryby',
  dairy: 'Mléčné & vejce',
  fruit: 'Ovoce & med',
  other: 'Ostatní',
};

export function mapFoodCategoryToExpense(cat?: string): ExpenseCategory {
  if (cat === 'beef' || cat === 'poultry' || cat === 'fish' || cat === 'meat') return 'meat';
  if (cat === 'dairy' || cat === 'eggs') return 'dairy';
  if (cat === 'fruit' || cat === 'honey') return 'fruit';
  return 'other';
}

function addDaysIso(iso: string, offset: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + offset));
  return dt.toISOString().slice(0, 10);
}

export function sanitizePurchaseRecord(raw: unknown): PurchaseRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === 'string' && o.id.trim() ? o.id.trim().slice(0, 64) : '';
  const day = typeof o.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.day) ? o.day : '';
  const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 96) : '';
  const costH =
    typeof o.costH === 'number' && Number.isFinite(o.costH) && o.costH >= 0 && o.costH <= 50000000
      ? Math.round(o.costH)
      : -1;
  if (!id || !day || !name || costH < 0) return null;
  const category: ExpenseCategory =
    o.category === 'meat' || o.category === 'dairy' || o.category === 'fruit' || o.category === 'other'
      ? o.category
      : 'other';
  const source: PurchaseRecord['source'] =
    o.source === 'pantry' || o.source === 'shop' || o.source === 'manual' ? o.source : 'manual';
  const unit = o.unit === 'g' || o.unit === 'ml' ? o.unit : undefined;
  const amountG =
    typeof o.amountG === 'number' && Number.isFinite(o.amountG) && o.amountG > 0
      ? Math.round(o.amountG)
      : undefined;
  const ingId = typeof o.ingId === 'string' && o.ingId.trim() ? o.ingId.trim().slice(0, 40) : undefined;
  return { id, day, ingId, name, amountG, unit, costH, category, source };
}

export function analyzeExpenses(opts: {
  purchases: readonly PurchaseRecord[];
  diaryEntries: readonly Entry[];
  weeklyBudgetKc?: number;
  today: string;
}): ExpenseSummary {
  const start7 = addDaysIso(opts.today, -6);
  const start30 = addDaysIso(opts.today, -29);

  const dayTotals = new Map<string, number>();
  const catTotals: Record<ExpenseCategory, number> = {
    meat: 0,
    dairy: 0,
    fruit: 0,
    other: 0,
  };

  let total7dH = 0;
  let total30dH = 0;
  const recent7: PurchaseRecord[] = [];

  for (const p of opts.purchases) {
    if (!Number.isFinite(p.costH) || p.costH < 0) continue;
    const c = Math.round(p.costH);
    if (p.day >= start30 && p.day <= opts.today) {
      total30dH += c;
    }
    if (p.day >= start7 && p.day <= opts.today) {
      total7dH += c;
      dayTotals.set(p.day, (dayTotals.get(p.day) ?? 0) + c);
      catTotals[p.category] = (catTotals[p.category] ?? 0) + c;
      recent7.push(p);
    }
  }

  let diarySum = 0;
  let diaryKnownCount7d = 0;
  for (const e of opts.diaryEntries) {
    if (e.kind !== 'food' || e.day < start7 || e.day > opts.today) continue;
    if (typeof e.cost === 'number' && Number.isFinite(e.cost) && e.cost >= 0) {
      diarySum += Math.round(e.cost);
      diaryKnownCount7d += 1;
    }
  }
  const diaryConsumed7dH = diaryKnownCount7d > 0 ? diarySum : null;

  const dailyBars = Array.from({ length: 7 }, (_, i) => {
    const d = addDaysIso(opts.today, i - 6);
    return { day: d, costH: dayTotals.get(d) ?? 0 };
  });

  const byCategory: ExpenseCategoryBreakdown[] = (['meat', 'dairy', 'fruit', 'other'] as ExpenseCategory[])
    .map((category) => ({
      category,
      label: EXPENSE_CATEGORY_LABEL[category],
      costH: catTotals[category],
      sharePct: total7dH > 0 ? Math.round((catTotals[category] / total7dH) * 100) : 0,
    }))
    .filter((b) => b.costH > 0)
    .sort((a, b) => b.costH - a.costH);

  const topCostItems = [...recent7].sort((a, b) => b.costH - a.costH).slice(0, 5);

  const weeklyBudgetH =
    typeof opts.weeklyBudgetKc === 'number' && Number.isFinite(opts.weeklyBudgetKc) && opts.weeklyBudgetKc > 0
      ? Math.round(opts.weeklyBudgetKc * 100)
      : null;
  const budgetDeltaH = weeklyBudgetH !== null ? weeklyBudgetH - total7dH : null;

  const tips: ExpenseTip[] = [];
  if (budgetDeltaH !== null && budgetDeltaH < 0) {
    const overH = Math.abs(budgetDeltaH);
    tips.push({
      title: 'Překročený týdenní rozpočet',
      detail: `Nákupy jsou o ${Math.round(overH / 100)} Kč nad limitem. Zvaž 2 levnější jídla s tvarohem nebo vejci.`,
      estSaveH: Math.min(overH, 25000),
    });
  }

  if (byCategory[0]?.category === 'meat' && byCategory[0].sharePct >= 45) {
    const estSaveH = Math.round(byCategory[0].costH * 0.18);
    tips.push({
      title: 'Maso & ryby tvoří největší část útraty',
      detail: 'Výměnou části roštěné či lososa za kuřecí stehenní řízky, mleté hovězí nebo vejce ušetříš při stejných bílkovinách.',
      estSaveH,
    });
  }

  if (catTotals.fruit >= 30000) {
    tips.push({
      title: 'Chytrý nákup ovoce a medu',
      detail: 'Banány a jablka z akcí vycházejí za třetinu ceny oproti baleným borůvkám — med kupuj ve větším balení.',
      estSaveH: Math.round(catTotals.fruit * 0.25),
    });
  }

  if (total7dH === 0) {
    tips.push({
      title: 'Začni sledovat reálné nákupy',
      detail: 'Při přidání suroviny do spíže nebo nákupu ji můžeš jedním přepínačem započítat do výdajů.',
    });
  } else if (tips.length < 2) {
    tips.push({
      title: 'Nejlepší poměr bílkovin k ceně',
      detail: 'V Česku dlouhodobě vítězí plnotučný tvaroh (250 g), vejce v platu, kefír a kuřecí stehenní řízky.',
    });
  }

  return {
    total7dH,
    total30dH,
    diaryConsumed7dH,
    diaryKnownCount7d,
    weeklyBudgetH,
    budgetDeltaH,
    dailyBars,
    byCategory,
    topCostItems,
    tips: tips.slice(0, 3),
  };
}
