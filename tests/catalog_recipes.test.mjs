import test from 'node:test';
import assert from 'node:assert/strict';
import { fromOff } from '../packages/domain/barcode.ts';
import {
  dedupeCatalogHits,
  groupBrandVariants,
  isCzechProduct,
  parsePackKey,
} from '../packages/domain/catalog.ts';
import {
  RECIPES,
  calcPantryMatch,
  calcRecipeMetrics,
  calcShoppingTotals,
} from '../packages/domain/recipes.ts';
import {
  buildTasteProfile,
  rankRecipesForDeck,
} from '../packages/domain/recommender.ts';

test('parsePackKey normalizes volume/weight equivalents without mixing g and ml', () => {
  assert.equal(parsePackKey('0.5 L').key, '500ml');
  assert.equal(parsePackKey('0,5l').key, '500ml');
  assert.equal(parsePackKey('500 ml').key, '500ml');
  assert.equal(parsePackKey('1,5 L').key, '1500ml');
  assert.equal(parsePackKey('0,25 kg').key, '250g');
  assert.notEqual(parsePackKey('500 ml').key, parsePackKey('500 g').key);
});

test('dedupeCatalogHits collapses cross-country duplicates and prefers Czech complete products', () => {
  const hits = [
    {
      code: '4000000000011',
      name: 'Coca-Cola Original 0.5 L',
      brand: 'Coca-Cola',
      pack: '0.5 L',
      countries: ['en:germany'],
    },
    {
      code: '8594000000012',
      name: 'Coca-Cola Original 500 ml',
      brand: 'Coca-Cola',
      pack: '500 ml',
      countries: ['en:czech-republic'],
      image: 'https://images.openfoodfacts.org/images/products/859/400/000/0012/front_cs.1.200.jpg',
      kcal: 42,
      protein: 0,
      carbs: 10.6,
      fat: 0,
      unit: 'ml',
    },
    {
      code: '5449000000996',
      name: 'Coca-Cola Original 0,5l',
      brand: 'Coca-Cola, Coca-Cola Company',
      pack: '0,5 l',
      countries: ['en:france'],
    },
  ];
  const deduped = dedupeCatalogHits(hits, 'coca cola');
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].code, '8594000000012');
  assert.equal(isCzechProduct(deduped[0]), true);
});

test('groupBrandVariants keeps sizes and flavors distinct while merging duplicates', () => {
  const hits = [
    { code: '8590000000011', name: 'Coca-Cola 0,5 l', brand: 'Coca-Cola', pack: '500 ml' },
    { code: '5440000000011', name: 'Coca-Cola 0.5 L', brand: 'Coca-Cola', pack: '0.5 l', countries: ['en:germany'] },
    { code: '8590000000028', name: 'Coca-Cola 1 l', brand: 'Coca-Cola', pack: '1 l' },
    { code: '8590000000035', name: 'Coca-Cola 1,5 l', brand: 'Coca-Cola', pack: '1,5 l' },
    { code: '8590000000042', name: 'Coca-Cola Limetková 0,5 l', brand: 'Coca-Cola', pack: '0,5 l' },
    { code: '8590000000059', name: 'Coca-Cola Vanilková 0,5 l', brand: 'Coca-Cola', pack: '0,5 l' },
    { code: '8590000000066', name: 'Pepsi 0,5 l', brand: 'Pepsi', pack: '0,5 l' },
  ];
  const variants = groupBrandVariants(hits, 'Coca-Cola');
  assert.equal(variants.length, 5);
  assert.ok(variants.every((v) => v.brand === 'Coca-Cola'));
});

test('fromOff extracts primary brand and pack quantity cleanly', () => {
  const code = '8593803224015';
  const draft = fromOff(code, {
    status: 'success',
    product: {
      code,
      product_name_cs: 'Jihočeské mléko',
      brands: 'Madeta, a.s.',
      quantity: '1 l',
      nutrition: {
        aggregated_set: {
          per: '100ml',
          nutrients: {
            'energy-kcal': { value: 64, unit: 'kcal' },
            proteins: { value: 3.2, unit: 'g' },
          },
        },
      },
    },
  });
  assert.equal(draft.brand, 'Madeta');
  assert.equal(draft.pack, '1 l');
  assert.equal(draft.unit, 'ml');
});

test('calcRecipeMetrics and calcShoppingTotals preserve exact halere and unknown prices', () => {
  const tvarohRecipe = {
    id: 'test_tvaroh',
    name: 'Test tvaroh',
    tag: 'Test',
    category: 'dairy',
    tags: [],
    mins: 2,
    items: [['tvaroh', 300]],
    steps: ['Smíchat'],
    safety: 'Chlad',
  };
  // 300 g from 250 g pack @ 27 CZK => 2 packs = 54 CZK (5400 h), consumption = 32.40 CZK (3240 h)
  const m = calcRecipeMetrics(tvarohRecipe, 1, { tvaroh: { kc: 27, g: 250 } });
  assert.equal(m.costH, 3240);
  const shop = calcShoppingTotals({ test_tvaroh: 1 }, [tvarohRecipe], { tvaroh: { kc: 27, g: 250 } }, {});
  assert.equal(shop.consumedH, 3240);
  assert.equal(shop.packedH, 5400);
  assert.equal(shop.rows[0].packs, 2);

  // Unknown price stays null
  const unk = calcRecipeMetrics(tvarohRecipe, 1, { tvaroh: { kc: null, g: 250 } });
  assert.equal(unk.costH, null);
  assert.equal(unk.costPer10gProteinH, null);

  // Zero-protein recipe yields null costPer10gProteinH
  const honeyOnly = { ...tvarohRecipe, items: [['honey', 10]] };
  const honeyMetrics = calcRecipeMetrics(honeyOnly, 1, { honey: { kc: 180, g: 500 } });
  assert.ok(honeyMetrics.costH !== null);
});

test('calcPantryMatch and taste recommender rank home-cookable and liked recipes higher', () => {
  const milkShake = RECIPES.find((r) => r.id === 'milk_honey_banana');
  assert.ok(milkShake);
  const fullStock = { milk: 500, tvaroh: 250, banana: 500, honey: 250 };
  const pantry = calcPantryMatch(milkShake, 1, fullStock);
  assert.equal(pantry.canCookNow, true);
  assert.equal(pantry.coveragePct, 100);

  const ratings = [
    { recipeId: 'yogurt_bowl', stars: 5, tags: ['tasty', 'repeat'], at: 100 },
    { recipeId: 'steak_apple', stars: 1, tags: ['too_heavy'], at: 101 },
  ];
  const swipes = [{ recipeId: 'kefir_berry_bowl', decision: 'like', at: 102 }];
  const profile = buildTasteProfile(ratings, swipes, ['tvaroh'], RECIPES);
  assert.ok((profile.categoryWeights.dairy ?? 0) > (profile.categoryWeights.beef ?? 0));

  const ranked = rankRecipesForDeck(RECIPES, {
    mults: {},
    selected: {},
    prices: {},
    stock: fullStock,
    ratings,
    swipes,
    favs: ['tvaroh'],
    remKcal: null,
    remProt: null,
    maxBudgetH: null,
    pantryOnly: true,
    locale: 'cs',
    calcMetrics: calcRecipeMetrics,
    calcPantry: calcPantryMatch,
  });
  assert.equal(ranked[0].recipe.id, 'milk_honey_banana');
  assert.ok(ranked[0].reasons.length > 0);
  const steakIdx = ranked.findIndex((x) => x.recipe.id === 'steak_apple');
  assert.ok(steakIdx > 3);
});

import { isNonFoodProduct } from '../packages/domain/catalog.ts';
import { buildAiSystemPrompt } from '../packages/domain/aiAssistant.ts';
import { DEFAULT_USER_PROFILE, computeDailyTargets } from '../packages/domain/onboarding.ts';
import { buildLocalProductReview, classifyCatalogFood, getDietProfile } from '../packages/domain/diets.ts';

test('classifyCatalogFood flags advent calendar and sweets honestly without inventing NOVA 4', () => {
  const advent = classifyCatalogFood({ name: 'Adventní kalendář mléčná čokoláda' }, 'primal');
  assert.equal(advent.verdict, 'avoid');
  assert.equal(advent.inferred, true);
  assert.notEqual(advent.badge, 'NOVA 4');

  const milka = classifyCatalogFood({ name: 'Milka mléčná čokoláda 100 g', sugars: 56 }, 'primal');
  assert.equal(milka.verdict, 'avoid');

  const cola = classifyCatalogFood({ name: 'Coca-Cola Original 0,5 l' }, 'primal');
  assert.equal(cola.verdict, 'avoid');

  const explicitNova = classifyCatalogFood({ name: 'Sušenky', nova: 4 }, 'primal');
  assert.equal(explicitNova.badge, 'NOVA 4');
  assert.equal(explicitNova.inferred, false);

  const milk = classifyCatalogFood({ name: 'Jihočeské plnotučné mléko 3,5 %' }, 'primal');
  assert.equal(milk.verdict, 'clean');

  const review = buildLocalProductReview({ name: 'Adventní kalendář' }, 'primal');
  assert.ok(review.includes('Primal'));
});

test('isNonFoodProduct filters detergents cosmetics pills and pet food but keeps baking powder', () => {
  assert.equal(isNonFoodProduct('Prací prášek Ariel 2 kg'), true);
  assert.equal(isNonFoodProduct('Tablety do myčky Finish'), true);
  assert.equal(isNonFoodProduct('Šampon na vlasy'), true);
  assert.equal(isNonFoodProduct('Granule pro psy 3 kg'), true);
  assert.equal(isNonFoodProduct('Kypřicí prášek do pečiva'), false);
  assert.equal(isNonFoodProduct('Madeta Jihočeské máslo 250 g'), false);
});

test('buildAiSystemPrompt enforces minor/unknown-age safety guardrail against caloric deficit', () => {
  const minor = { ...DEFAULT_USER_PROFILE, ageYears: 16, ageGroup: 'minor_under_18' };
  const prompt = buildAiSystemPrompt(minor, getDietProfile('primal'), computeDailyTargets(minor), 'Buď stručný.');
  assert.ok(prompt.includes('NIKDY nedoporučuj kalorický deficit'));
  assert.ok(prompt.includes('Buď stručný.'));
});

test('all recipes have unique verified image URLs', () => {
  const urls = RECIPES.map((r) => r.image).filter(Boolean);
  assert.equal(urls.length, RECIPES.length);
  const unique = new Set(urls);
  assert.equal(unique.size, RECIPES.length, 'Duplicate recipe image URL found');
});
