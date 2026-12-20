import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_MODELS,
  DEFAULT_AI_CONFIG,
  extractApiKey,
  isLegacyGeminiModel,
} from '../packages/domain/aiAssistant.ts';
import { extractAiActions, extractFallbackMealPlanAction } from '../packages/domain/aiActions.ts';
import { parseChatBlocks } from '../packages/domain/aiFormat.ts';
import { getDietProfile } from '../packages/domain/diets.ts';
import { answerLocally } from '../packages/domain/localCoach.ts';
import { computeDailyTargets, DEFAULT_USER_PROFILE } from '../packages/domain/onboarding.ts';
import { INGS, RECIPES } from '../packages/domain/recipes.ts';
import { calcMuscleRecovery } from '../packages/domain/recovery.ts';

const SAMPLE_EXERCISES = [
  { name: 'Bench Press', primary: ['chest'], secondary: ['delts', 'triceps'], equipment: 'Velká činka', mode: 'strength' },
  { name: 'Pull-Up', primary: ['lats'], secondary: ['biceps', 'upperBack'], equipment: 'Hrazda', mode: 'strength' },
  { name: 'Barbell Back Squat', primary: ['quads', 'glutes'], secondary: ['hamstrings'], equipment: 'Velká činka', mode: 'strength' },
  { name: 'Dead Hang', primary: ['forearms', 'lats'], secondary: ['upperBack'], equipment: 'Hrazda', mode: 'timed' },
];

const LABELS = {
  chest: 'Prsa',
  lats: 'Široký zádový',
  quads: 'Přední stehna',
  glutes: 'Hýždě',
  hamstrings: 'Zadní stehna',
  forearms: 'Předloktí',
};

function makeInput(question, overrides = {}) {
  const profile = { ...DEFAULT_USER_PROFILE, ...(overrides.profile ?? {}) };
  const diet = getDietProfile(profile.dietId);
  const targets = computeDailyTargets(profile);
  const entries = overrides.entries ?? [];
  const all = overrides.all ?? entries;
  const recovery = calcMuscleRecovery(all, Date.parse('2026-12-20T12:00:00Z'), SAMPLE_EXERCISES);
  return {
    question,
    entries,
    all,
    day: '2026-12-20',
    profile,
    diet,
    targets,
    recovery,
    recipes: RECIPES,
    stock: overrides.stock ?? { eggs: 600, tvaroh: 500, milk: 1000, banana: 400 },
    ingredients: INGS,
    exercises: SAMPLE_EXERCISES,
    muscleLabels: LABELS,
  };
}

test('DEFAULT_AI_CONFIG starts free offline and Gemini supports 4 Hydrogen & 3.8 Flash', () => {
  assert.equal(DEFAULT_AI_CONFIG.provider, 'local');
  assert.equal(DEFAULT_AI_CONFIG.model, 'forma-coach-v1');
  assert.ok(AI_MODELS.gemini.some((m) => m.id === 'gemini-4-hydrogen'));
  assert.ok(AI_MODELS.gemini.some((m) => m.id === 'gemini-3.8-flash'));
  assert.equal(AI_MODELS.groq[0].free, true);
  assert.equal(AI_MODELS.openrouter[0].id, 'openrouter/free');
  assert.equal(isLegacyGeminiModel('gemini-1.5-pro'), true);
  assert.equal(isLegacyGeminiModel('gemini-2.0-flash'), true);
  assert.equal(isLegacyGeminiModel('gemini-2.5-flash'), false);
  assert.equal(isLegacyGeminiModel('gemini-3.8-flash'), false);
  assert.equal(isLegacyGeminiModel('gemini-4-hydrogen'), false);
});

test('extractApiKey cleans pasted curl commands, newlines, Bearer headers and detects Gemini 4', () => {
  const curlSnippet = `curl "https://generativelanguage.googleapis.com/v1beta/interactions" \\\n  -H 'Content-Type: application/json' \\\n  -H 'x-goog-api-key: AQ.FakeSyntheticTestKey_0123456789' \\\n  -X POST \\\n  -d '{"model": "gemini-4-hydrogen", "input": "hi"}'`;
  const extracted = extractApiKey(curlSnippet);
  assert.equal(extracted.key, 'AQ.FakeSyntheticTestKey_0123456789');
  assert.equal(extracted.key.includes('\n'), false);
  assert.equal(extracted.detectedModel, 'gemini-4-hydrogen');
  assert.equal(extracted.detectedEndpoint, 'interactions');
  assert.equal(extracted.cleanedFromSnippet, true);

  const bearer = extractApiKey('Authorization: Bearer gsk_synthetic_key_1234567890');
  assert.equal(bearer.key, 'gsk_synthetic_key_1234567890');
  assert.equal(bearer.cleanedFromSnippet, true);

  const plain = extractApiKey('AIzaSySyntheticKeyValue_0123456789');
  assert.equal(plain.key, 'AIzaSySyntheticKeyValue_0123456789');
  assert.equal(plain.cleanedFromSnippet, false);
});

test('parseChatBlocks converts Markdown pipe tables, <br> tags, headings, bullets and bold', () => {
  const raw = [
    '**Týdenní plán**',
    '| Den | Jídlo | kcal |',
    '|-----|-------|------|',
    '| **Po** | **Snídaně:** 3 vejce<br>**Oběd:** steak | 2480 |',
    '### Tipy',
    '- **Spánek:** 8 h',
  ].join('\n');
  const blocks = parseChatBlocks(raw);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[0].text, 'Týdenní plán');
  const card = blocks.find((b) => b.type === 'tableCard');
  assert.ok(card);
  assert.equal(card.title, 'Po');
  assert.ok(card.pairs.some((p) => p.key === 'kcal' && p.value === '2480'));
  assert.ok(card.pairs.every((p) => !p.value.includes('<br>')));
  const bullet = blocks.find((b) => b.type === 'bullet');
  assert.ok(bullet);
  assert.equal(bullet.spans[0].bold, true);
});

test('extractAiActions validates all 4 action types and rejects malformed/invalid entries', () => {
  const reply = [
    'Tady máš návrhy:',
    '```forma-action',
    JSON.stringify({ type: 'create_workout_template', title: 'Push', moves: ['bench press', 'Pull-Up'] }),
    '```',
    '```forma-action',
    JSON.stringify({
      type: 'update_meal_plan',
      title: 'Dnes',
      slots: [
        { offset: 0, slot: 'b', recipeId: 'scramble_tvaroh', mult: 1 },
        { offset: 0, slot: 'l', recipeId: 'nonexistent_recipe', mult: 1 },
      ],
    }),
    '```',
    '```forma-action',
    JSON.stringify({ type: 'log_food', name: 'Řecký jogurt', qty: 200, unit: 'g', protein: 0 }),
    '```',
    '```forma-action',
    JSON.stringify({ type: 'set_weekly_budget', weeklyBudgetKc: 1800 }),
    '```',
  ].join('\n');

  const res = extractAiActions(reply, {
    validRecipeIds: RECIPES.map((r) => r.id),
    knownExerciseNames: SAMPLE_EXERCISES.map((e) => e.name),
  });
  assert.equal(res.cleanText.includes('forma-action'), false);
  assert.equal(res.actions.length, 4);
  assert.equal(res.actions[0].type, 'create_workout_template');
  assert.equal(res.actions[0].moves[0], 'Bench Press');
  assert.equal(res.actions[1].type, 'update_meal_plan');
  assert.equal(res.actions[1].slots.length, 1);
  // Without kcal, standalone zero protein is dropped so unknown !== 0
  assert.equal(res.actions[2].type, 'log_food');
  assert.equal(res.actions[2].protein, undefined);
  assert.equal(res.actions[3].type, 'set_weekly_budget');
  assert.equal(res.actions[3].weeklyBudgetKc, 1800);
});

test('answerLocally handles Czech nutrition, training, recipes, sleep, budget, greeting and expanded intents', () => {
  const nutrition = answerLocally(
    makeInput('Zhodnoť můj dnešní příjem a bílkoviny', {
      profile: { ageYears: 24, ageGroup: 'adult_18_plus' },
      entries: [
        {
          id: 'f1',
          kind: 'food',
          name: 'Hovězí steak',
          qty: 200,
          unit: 'g',
          kcal: 200,
          protein: 26,
          carbs: 0,
          fat: 10,
          day: '2026-12-20',
          created: 1000,
          updated: 1000,
          zone: 'Europe/Prague',
          offset: 60,
        },
        {
          id: 'f2',
          kind: 'food',
          name: 'Neznámá položka',
          qty: 100,
          unit: 'g',
          day: '2026-12-20',
          created: 1100,
          updated: 1100,
          zone: 'Europe/Prague',
          offset: 60,
        },
      ],
    }),
  );
  assert.ok(nutrition.includes('400'));
  assert.ok(nutrition.includes('52'));
  assert.ok(nutrition.includes('nepočítají se jako 0'));

  const training = answerLocally(makeInput('Co mám dnes cvičit podle regenerace?'));
  assert.ok(training.includes('regenerace'));
  assert.ok(training.includes('•'));

  const recipes = answerLocally(makeInput('Co uvařit z toho, co mám doma?'));
  assert.ok(recipes.includes('kcal'));
  assert.ok(recipes.includes('Kč'));

  const sleep = answerLocally(makeInput('Jak zlepšit spánek a držení těla?'));
  assert.ok(sleep.includes('bez slibů růstu'));

  const budget = answerLocally(makeInput('Jak ušetřit rozpočet?'));
  assert.ok(budget.includes('Kč'));

  const greeting = answerLocally(makeInput('Hej'));
  assert.ok(greeting.includes('Forma Kouč'));

  assert.ok(answerLocally(makeInput('Díky!')).includes('Rádo se stalo'));
  assert.ok(answerLocally(makeInput('Bolí mě svaly po tréninku')).includes('DOMS'));
  assert.ok(answerLocally(makeInput('Kolik vody mám pít a co elektrolyty?')).includes('elektrolyty'));
  assert.ok(answerLocally(makeInput('Pomáhá kreatin a vitamin K2?')).includes('K1 se K2'));
  assert.ok(answerLocally(makeInput('Mám chuť na sladké večer')).includes('tvaroh'));
  assert.ok(answerLocally(makeInput('Včera jsem vynechal trénink')).includes('Jeden horší'));

  const workoutPlan = answerLocally(makeInput('Vytvoř mi tréninkový plán na prsa'));
  const wpParsed = extractAiActions(workoutPlan, {
    validRecipeIds: RECIPES.map((r) => r.id),
    knownExerciseNames: SAMPLE_EXERCISES.map((e) => e.name),
  });
  assert.equal(wpParsed.actions.length, 1);
  assert.equal(wpParsed.actions[0].type, 'create_workout_template');

  const mealPlan = answerLocally(makeInput('Navrhni jídelníček na dnes'));
  const mpParsed = extractAiActions(mealPlan, {
    validRecipeIds: RECIPES.map((r) => r.id),
    knownExerciseNames: SAMPLE_EXERCISES.map((e) => e.name),
  });
  assert.equal(mpParsed.actions.length, 1);
  assert.equal(mpParsed.actions[0].type, 'update_meal_plan');
});

test('answerLocally enforces minor and unknown-age no-deficit safety guardrail', () => {
  const minor = answerLocally(
    makeInput('Zhodnoť můj dnešní příjem a bílkoviny', {
      profile: { ageYears: 15, ageGroup: 'minor_under_18', goal: 'recomposition' },
    }),
  );
  assert.ok(minor.includes('bez kalorického deficitu'));

  const minorCut = answerLocally(
    makeInput('Chci zhubnout a dát deficit', {
      profile: { ageYears: 16, ageGroup: 'minor_under_18' },
    }),
  );
  assert.ok(minorCut.includes('Nikdy nedoporučuji kalorický deficit'));

  const unknown = answerLocally(
    makeInput('Ahoj', {
      profile: { ageYears: undefined, ageGroup: 'unknown' },
    }),
  );
  assert.ok(unknown.includes('nedoporučuji kalorický deficit'));
});

test('extractFallbackMealPlanAction parses Czech meal lines, matches recipes, and preserves unknown macros', () => {
  const raw = [
    'Tady je jednoduchý návrh na dnešní den:',
    '- **Snídaně:** Míchaná vejce na másle s tvarohem a borůvkami',
    '- **Svačina:** Řecký jogurt s banánem a medem',
    '- **Oběd:** Grilovaná kachna na pomeranči (cca 650 kcal, 42 g bílkovin)',
    '- **Večeře:** Losos na másle s pomerančovo-medovou glazurou',
  ].join('\n');

  const action = extractFallbackMealPlanAction(raw, RECIPES);
  assert.ok(action);
  assert.equal(action.type, 'import_ai_meal_plan');
  assert.equal(action.courses.length, 4);
  assert.equal(action.courses[0].slot, 'b');
  assert.equal(action.courses[0].recipeId, 'scramble_tvaroh');
  assert.equal(action.courses[1].slot, 's');
  assert.equal(action.courses[1].recipeId, 'yogurt_bowl');
  assert.equal(action.courses[2].slot, 'l');
  assert.equal(action.courses[2].kcal, 650);
  assert.equal(action.courses[2].protein, 42);
  assert.equal(action.courses[2].carbs, undefined);
  assert.equal(action.courses[2].fat, undefined);
  assert.equal(action.courses[3].slot, 'd');
  assert.equal(action.courses[3].recipeId, 'salmon_orange');
  // Never invent 0 for unknown macros
  assert.equal(action.courses[0].kcal, undefined);
  assert.equal(action.courses[0].protein, undefined);

  assert.equal(extractFallbackMealPlanAction('Ahoj, jak se máš?', RECIPES), null);
});
