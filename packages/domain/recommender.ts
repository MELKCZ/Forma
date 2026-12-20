import type { DietId } from './diets';
import type { ExclusionFlag } from './onboarding';
import type {
  FoodCategory,
  IngId,
  PriceCfg,
  Recipe,
  RecipeRating,
  SwipeRecord,
  calcPantryMatch,
  calcRecipeMetrics,
  recipeDietFitScore,
  recipeMatchesExclusions,
} from './recipes';

export type TasteProfile = {
  ingWeights: Partial<Record<IngId, number>>;
  categoryWeights: Partial<Record<FoodCategory, number>>;
  tagWeights: Record<string, number>;
  speedBias: number;
  budgetBias: number;
  ratedCount: number;
  likedCount: number;
};

function clamp(v: number, min = -4, max = 4): number {
  return Math.max(min, Math.min(max, v));
}

function addWeight(map: Record<string, number>, key: string, delta: number) {
  map[key] = clamp((map[key] ?? 0) + delta);
}

export function buildTasteProfile(
  ratings: readonly RecipeRating[],
  swipes: readonly SwipeRecord[],
  favs: readonly IngId[],
  recipes: readonly Recipe[],
): TasteProfile {
  const byId = new Map(recipes.map((r) => [r.id, r]));
  const ingWeights: Partial<Record<IngId, number>> = {};
  const categoryWeights: Partial<Record<FoodCategory, number>> = {};
  const tagWeights: Record<string, number> = {};
  let speedBias = 0;
  let budgetBias = 0;
  let likedCount = 0;

  for (const id of favs) {
    ingWeights[id] = clamp((ingWeights[id] ?? 0) + 1.4);
  }

  for (const s of swipes) {
    const r = byId.get(s.recipeId);
    if (!r) continue;
    const delta = s.decision === 'like' ? 0.5 : -0.45;
    if (s.decision === 'like') likedCount++;
    categoryWeights[r.category] = clamp((categoryWeights[r.category] ?? 0) + delta * 0.8);
    for (const [ingId] of r.items) {
      ingWeights[ingId] = clamp((ingWeights[ingId] ?? 0) + delta);
    }
    for (const tag of r.tags) addWeight(tagWeights, tag, delta * 0.6);
  }

  const latestByRecipe = new Map<string, RecipeRating>();
  for (const rating of ratings) {
    const prev = latestByRecipe.get(rating.recipeId);
    if (!prev || rating.at >= prev.at) latestByRecipe.set(rating.recipeId, rating);
  }

  for (const rating of latestByRecipe.values()) {
    const r = byId.get(rating.recipeId);
    if (!r) continue;
    const starDelta = (rating.stars - 3) * 0.85;
    const repeatBoost = rating.tags.includes('repeat') ? 0.6 : 0;
    const tastyBoost = rating.tags.includes('tasty') ? 0.45 : 0;
    const heavyPenalty = rating.tags.includes('too_heavy') ? -0.5 : 0;
    const totalDelta = starDelta + repeatBoost + tastyBoost + heavyPenalty;

    categoryWeights[r.category] = clamp((categoryWeights[r.category] ?? 0) + totalDelta * 0.9);
    for (const [ingId] of r.items) {
      ingWeights[ingId] = clamp((ingWeights[ingId] ?? 0) + totalDelta);
    }
    for (const tag of r.tags) addWeight(tagWeights, tag, totalDelta * 0.7);
    if (rating.tags.includes('quick')) speedBias = clamp(speedBias + 0.8, -2, 2);
    if (rating.tags.includes('expensive')) budgetBias = clamp(budgetBias + 0.9, 0, 2);
  }

  return {
    ingWeights,
    categoryWeights,
    tagWeights,
    speedBias,
    budgetBias,
    ratedCount: latestByRecipe.size,
    likedCount,
  };
}

export type RankedRecipe = {
  recipe: Recipe;
  mult: number;
  calc: ReturnType<typeof calcRecipeMetrics>;
  pantry: ReturnType<typeof calcPantryMatch>;
  score: number;
  reasons: string[];
  lastRating?: RecipeRating;
  overBudget: boolean;
};

export function rankRecipesForDeck(
  recipes: readonly Recipe[],
  opts: {
    mults: Record<string, number>;
    selected: Record<string, number>;
    prices: Partial<Record<IngId, PriceCfg>>;
    stock: Partial<Record<IngId, number>>;
    ratings: readonly RecipeRating[];
    swipes: readonly SwipeRecord[];
    favs: readonly IngId[];
    remKcal: number | null;
    remProt: number | null;
    maxBudgetH: number | null;
    pantryOnly?: boolean;
    locale?: 'cs' | 'en';
    dietId?: DietId;
    exclusions?: readonly ExclusionFlag[];
    maxPrepMins?: number;
    calcMetrics: typeof calcRecipeMetrics;
    calcPantry: typeof calcPantryMatch;
    calcDietFit?: typeof recipeDietFitScore;
    matchesExclusions?: typeof recipeMatchesExclusions;
  },
): RankedRecipe[] {
  const locale = opts.locale ?? 'cs';
  const profile = buildTasteProfile(opts.ratings, opts.swipes, opts.favs, recipes);
  const lastRatings = new Map<string, RecipeRating>();
  for (const r of opts.ratings) {
    const prev = lastRatings.get(r.recipeId);
    if (!prev || r.at >= prev.at) lastRatings.set(r.recipeId, r);
  }

    const topFiveEntry = (() => {
    let best: RecipeRating | undefined;
    for (const r of lastRatings.values()) {
      if (r.stars >= 4 && (!best || r.stars > best.stars || r.at > best.at)) best = r;
    }
    if (!best) return undefined;
    const matched = recipes.find((x) => x.id === best!.recipeId);
    return matched ? { recipe: matched, stars: best.stars } : undefined;
  })();

  const eligibleRecipes =
    opts.exclusions?.length && opts.matchesExclusions
      ? recipes.filter((r) => opts.matchesExclusions!(r, opts.exclusions!))
      : recipes;

  const ranked = (eligibleRecipes.length > 0 ? eligibleRecipes : recipes).map((recipe): RankedRecipe => {
    const mult = opts.selected[recipe.id] ?? opts.mults[recipe.id] ?? 1;
    const calc = opts.calcMetrics(recipe, mult, opts.prices);
    const pantry = opts.calcPantry(recipe, mult, opts.stock);
    const lastRating = lastRatings.get(recipe.id);
    const reasons: string[] = [];

    let score = 0;

    if (opts.dietId && opts.calcDietFit) {
      const dietBonus = opts.calcDietFit(recipe, opts.dietId);
      score += dietBonus;
      if (dietBonus >= 20) {
        reasons.push(locale === 'cs' ? 'Skvěle sedí tvému stylu' : 'Great fit for your diet');
      }
    }

    if (opts.maxPrepMins && recipe.mins > opts.maxPrepMins) {
      score -= (recipe.mins - opts.maxPrepMins) * 1.4;
    }

    // Favorite ingredients + learned ingredient weights
    let tasteScore = (profile.categoryWeights[recipe.category] ?? 0) * 14;
    for (const [ingId] of recipe.items) {
      tasteScore += (profile.ingWeights[ingId] ?? 0) * 9;
    }
    for (const tag of recipe.tags) {
      tasteScore += (profile.tagWeights[tag] ?? 0) * 6;
    }
    score += tasteScore;

    if (profile.speedBias > 0 && recipe.mins <= 12) {
      score += profile.speedBias * 8;
    }
    if (profile.budgetBias > 0 && calc.costH !== null && calc.costH <= 5500) {
      score += profile.budgetBias * 8;
    }

    // Macro targets
    if (opts.remKcal !== null) {
      score -= (Math.abs(calc.totKcal - opts.remKcal) / Math.max(opts.remKcal, 200)) * 50;
    }
    if (opts.remProt !== null) {
      score -= (Math.abs(calc.totP - opts.remProt) / Math.max(opts.remProt, 20)) * 60;
    }
    if (opts.remKcal === null && opts.remProt === null) {
      score += calc.totP * 0.45;
    }

    // Pantry bonus
    if (opts.pantryOnly) {
      score += pantry.canCookNow ? 85 : pantry.coveragePct * 0.65;
    } else if (pantry.coveragePct > 0) {
      score += pantry.coveragePct * 0.16;
    }

    // Explanations
    if (pantry.canCookNow) {
      reasons.push(locale === 'cs' ? 'Máš 100 % surovin doma' : '100% ingredients at home');
    } else if (pantry.coveragePct >= 50) {
      reasons.push(
        locale === 'cs'
          ? `Ze spíže pokryto ${pantry.coveragePct} %`
          : `${pantry.coveragePct}% from pantry`,
      );
    }

    if (
      topFiveEntry &&
      topFiveEntry.recipe.id !== recipe.id &&
      (topFiveEntry.recipe.category === recipe.category ||
        topFiveEntry.recipe.items.some(([id]) => recipe.items.some(([rid]) => rid === id)))
    ) {
      if (tasteScore > 6) {
        reasons.push(
          locale === 'cs'
            ? `Podobné tvému ${topFiveEntry.stars}/5 receptu`
            : `Similar to your ${topFiveEntry.stars}/5 meal`,
        );
      }
    }

    if (lastRating && lastRating.stars >= 4) {
      reasons.push(
        locale === 'cs' ? `Ohodnoceno ${lastRating.stars}/5` : `Rated ${lastRating.stars}/5`,
      );
    }

    const favHits = recipe.items.filter(([id]) => opts.favs.includes(id)).length;
    if (favHits > 0 && reasons.length < 2) {
      reasons.push(
        locale === 'cs'
          ? `Obsahuje oblíbené (${favHits})`
          : `Favorite ingredients (${favHits})`,
      );
    }

    if (recipe.mins <= 10 && reasons.length < 2) {
      reasons.push(locale === 'cs' ? `Hotovo do ${recipe.mins} min` : `Ready in ${recipe.mins} min`);
    }

    const overBudget =
      opts.maxBudgetH !== null && calc.costH !== null && calc.costH > opts.maxBudgetH;

    return { recipe, mult, calc, pantry, score, reasons: reasons.slice(0, 2), lastRating, overBudget };
  });

  return ranked
    .filter((x) => !x.overBudget)
    .sort((a, b) => b.score - a.score || a.recipe.name.localeCompare(b.recipe.name, 'cs'));
}
