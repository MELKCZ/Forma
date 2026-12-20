import type { Entry } from './index';
import type { DietProfile } from './diets';
import type { DailyNutritionTargets, UserProfileConfig } from './onboarding';
import type { Ing, IngId, Recipe } from './recipes';
import type { MuscleRecovery, RecoveryReport } from './recovery';

export type LocalCoachExercise = {
  name: string;
  primary: readonly string[];
  secondary: readonly string[];
  equipment: string;
  mode: 'strength' | 'cardio' | 'timed';
};

export type LocalCoachInput = {
  question: string;
  entries: readonly Entry[];
  all: readonly Entry[];
  day: string;
  profile: UserProfileConfig;
  diet: DietProfile;
  targets: DailyNutritionTargets;
  recovery: RecoveryReport;
  recipes: readonly Recipe[];
  stock: Partial<Record<IngId, number>>;
  ingredients: Record<IngId, Ing>;
  exercises: readonly LocalCoachExercise[];
  muscleLabels: Record<string, string>;
};

const norm = (s: string): string =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const isMinorOrUnknownAge = (profile: UserProfileConfig): boolean =>
  profile.ageYears === undefined ||
  profile.ageYears < 18 ||
  profile.ageGroup !== 'adult_18_plus';

const fmtKc = (halere: number): string => {
  const major = Math.floor(halere / 100);
  const rem = Math.abs(Math.round(halere) % 100);
  return rem === 0 ? `${major} Kč` : `${major},${String(rem).padStart(2, '0')} Kč`;
};

function computeTodayIntake(entries: readonly Entry[]) {
  let kcal = 0;
  let protein = 0;
  let carbs = 0;
  let fat = 0;
  let calcium = 0;
  let costH = 0;
  let foods = 0;
  let missingKcal = 0;
  let knownCalcium = 0;
  let knownCost = 0;

  for (const e of entries) {
    if (e.kind !== 'food') continue;
    foods += 1;
    const qty = typeof e.qty === 'number' && Number.isFinite(e.qty) && e.qty > 0 ? e.qty : undefined;
    if (qty !== undefined && typeof e.kcal === 'number') kcal += (e.kcal * qty) / 100;
    else missingKcal += 1;
    if (qty !== undefined && typeof e.protein === 'number') protein += (e.protein * qty) / 100;
    if (qty !== undefined && typeof e.carbs === 'number') carbs += (e.carbs * qty) / 100;
    if (qty !== undefined && typeof e.fat === 'number') fat += (e.fat * qty) / 100;
    if (qty !== undefined && typeof e.calcium === 'number') {
      calcium += (e.calcium * qty) / 100;
      knownCalcium += 1;
    }
    if (typeof e.cost === 'number' && Number.isFinite(e.cost)) {
      costH += e.cost;
      knownCost += 1;
    }
  }
  return { foods, missingKcal, kcal, protein, carbs, fat, calcium, knownCalcium, costH, knownCost };
}

function scoreRecipeSimple(
  r: Recipe,
  ings: Record<IngId, Ing>,
  stock: Partial<Record<IngId, number>>,
  profile: UserProfileConfig,
): { kcal: number; protein: number; costH: number; havePct: number; excluded: boolean } {
  let kcal = 0;
  let protein = 0;
  let costH = 0;
  let have = 0;
  let total = 0;
  let excluded = false;

  for (const [id, g] of r.items) {
    const ing = ings[id];
    if (!ing) continue;
    const factor = g / 100;
    kcal += ing.kcal * factor;
    protein += ing.p * factor;
    costH += (g / Math.max(1, ing.defG)) * ing.defKc * 100;
    total += 1;
    if ((stock[id] ?? 0) >= g * 0.5) have += 1;

    if (profile.exclusions.includes('no_dairy') && ing.category === 'dairy') excluded = true;
    if (profile.exclusions.includes('no_fish') && ing.category === 'fish') excluded = true;
    if (profile.exclusions.includes('no_organ') && id.includes('liver')) excluded = true;
    if (profile.exclusions.includes('no_pork') && id === 'pork_loin') excluded = true;
  }

  return {
    kcal: Math.round(kcal),
    protein: Math.round(protein),
    costH: Math.round(costH),
    havePct: total ? Math.round((have / total) * 100) : 0,
    excluded,
  };
}

function topRecipes(input: LocalCoachInput, sortBy: 'pantry' | 'protein' | 'cheap' = 'pantry') {
  const scored = input.recipes
    .map((r) => ({ r, m: scoreRecipeSimple(r, input.ingredients, input.stock, input.profile) }))
    .filter((x) => !x.m.excluded);
  scored.sort((a, b) => {
    if (sortBy === 'protein') return b.m.protein - a.m.protein || b.m.havePct - a.m.havePct;
    if (sortBy === 'cheap') return a.m.costH - b.m.costH || b.m.protein - a.m.protein;
    return b.m.havePct - a.m.havePct || b.m.protein - a.m.protein;
  });
  return scored.slice(0, 3);
}

function freshMuscleSuggestions(
  recovery: readonly MuscleRecovery[],
  exercises: readonly LocalCoachExercise[],
  muscleLabels: Record<string, string>,
) {
  const fresh = [...recovery]
    .sort((a, b) => b.pct - a.pct)
    .filter((m) => m.pct >= 80);
  const fatigued = [...recovery]
    .sort((a, b) => a.pct - b.pct)
    .filter((m) => m.pct < 65);
  const freshIds = new Set(fresh.slice(0, 6).map((m) => m.id));
  const picks = exercises
    .filter((ex) => ex.primary.some((id) => freshIds.has(id)))
    .slice(0, 4);
  const freshLabels = fresh.slice(0, 4).map((m) => `${muscleLabels[m.id] ?? m.id} (${m.pct} %)`);
  const fatiguedLabels = fatigued.slice(0, 3).map((m) => `${muscleLabels[m.id] ?? m.id} (${m.pct} %)`);
  return { freshLabels, fatiguedLabels, picks };
}

function pickWorkoutForFocus(
  q: string,
  input: LocalCoachInput,
): { title: string; moves: string[]; note: string } {
  let targetMuscles: string[] | null = null;
  let title = 'Plán na dnešek';

  if (/(prsa|hrudn|push|tlak)/.test(q)) {
    title = 'Push · Prsa & Ramena';
    targetMuscles = ['chest', 'delts', 'triceps'];
  } else if (/(zada|pull|tah|bicep)/.test(q)) {
    title = 'Pull · Záda & Biceps';
    targetMuscles = ['lats', 'upperBack', 'biceps', 'forearms'];
  } else if (/(noh|leg|drep|stehn|hyzd)/.test(q)) {
    title = 'Nohy · Dolní tělo';
    targetMuscles = ['quads', 'hamstrings', 'glutes', 'calves'];
  } else if (/(horn|upper)/.test(q)) {
    title = 'Horní tělo (Upper)';
    targetMuscles = ['chest', 'lats', 'delts', 'upperBack', 'biceps'];
  } else if (/(cele|full)/.test(q)) {
    title = 'Celé tělo (Full Body)';
    targetMuscles = ['quads', 'chest', 'lats', 'delts', 'hamstrings', 'abs'];
  }

  let pool = input.exercises;
  if (targetMuscles) {
    const wanted = new Set(targetMuscles);
    const filtered = input.exercises.filter((ex) => ex.primary.some((m) => wanted.has(m)));
    if (filtered.length >= 2) pool = filtered;
  } else {
    const freshIds = new Set(
      [...input.recovery.muscles]
        .sort((a, b) => b.pct - a.pct)
        .slice(0, 6)
        .map((m) => m.id),
    );
    const filtered = input.exercises.filter((ex) => ex.primary.some((m) => freshIds.has(m)));
    if (filtered.length >= 2) pool = filtered;
    title = 'Doporučený trénink (dle regenerace)';
  }

  const chosen: string[] = [];
  const usedPrimary = new Set<string>();
  // First pass: diversify primary muscle groups
  for (const ex of pool) {
    if (chosen.length >= 5) break;
    const p = ex.primary[0] ?? '';
    if (!usedPrimary.has(p)) {
      usedPrimary.add(p);
      chosen.push(ex.name);
    }
  }
  // Second pass: fill up to 5 exercises
  for (const ex of pool) {
    if (chosen.length >= 5) break;
    if (!chosen.includes(ex.name)) chosen.push(ex.name);
  }

  return {
    title,
    moves: chosen,
    note: `Zaměřeno na ${title.toLowerCase()} · můžeš upravit nebo rovnou uložit jako šablonu.`,
  };
}

export function answerLocally(input: LocalCoachInput): string {
  const q = norm(input.question.trim());
  const intake = computeTodayIntake(input.entries);
  const minor = isMinorOrUnknownAge(input.profile);

  // 1. Short thanks / acknowledgements
  if (/^(dik|diky|dekuju|dekuji|super|ok|fajn|skvely|skvele|parada|bomba|jasne|rozumim)[\s!.,?]*$/.test(q)) {
    return 'Rádo se stalo! Kdybys chtěl navrhnout trénink, upravit dnešní jídelníček nebo zkontrolovat příjem, stačí napsat.';
  }

  // 2. Interactive workout template creation
  const wantsCreateWorkout =
    /(udelej|vytvor|navrhni|sestav|napis|generuj).*(trenink|plan|split|rutin)/.test(q) ||
    /^plan na (prsa|zada|nohy|upper|lower|push|pull|cele telo)/.test(q);
  if (wantsCreateWorkout) {
    const plan = pickWorkoutForFocus(q, input);
    const action = {
      type: 'create_workout_template',
      title: plan.title,
      moves: plan.moves,
      note: plan.note,
    };
    return [
      `Připravil jsem pro tebe trénink **${plan.title}** (${plan.moves.length} cviků):`,
      plan.moves.map((m, i) => `${i + 1}. ${m}`).join('\n'),
      'Klepni na „Schválit a uložit“ na kartě níže a šablona se přidá přímo do tvého Tréninku.',
      '```forma-action\n' + JSON.stringify(action) + '\n```',
    ].join('\n\n');
  }

  // 3. Interactive meal plan creation
  const wantsCreateMealPlan =
    /(udelej|vytvor|navrhni|sestav|uprav|naplanuj).*(jidelnicek|jidla na dnes|denni jidel|menu)/.test(q);
  if (wantsCreateMealPlan) {
    const recs = topRecipes(input, 'pantry').slice(0, 3);
    if (recs.length === 0) {
      return 'Podle aktuálních filtrů jsem nenašel vhodné recepty. Zkus v Nastavení upravit dietní omezení.';
    }
    const slotDefs: ('b' | 'l' | 'd')[] = ['b', 'l', 'd'];
    const slotLabels = { b: 'Snídaně', l: 'Oběd', d: 'Večeře' };
    const slots = recs.map((x, idx) => ({
      offset: 0,
      slot: slotDefs[idx] ?? 'd',
      recipeId: x.r.id,
      mult: 1,
    }));
    const action = {
      type: 'update_meal_plan',
      title: `Jídelníček na dnes (${input.diet.shortName.cs})`,
      slots,
      note: minor
        ? 'Bez kalorického deficitu · respektuje tvé nastavení surovin.'
        : 'Přizpůsobeno tvému dietnímu stylu a dostupnosti ve spíži.',
    };
    return [
      `Tady je návrh dnešního jídelníčku (${input.diet.shortName.cs}):`,
      recs
        .map(
          (x, idx) =>
            `• ${slotLabels[slotDefs[idx] ?? 'd']}: ${x.r.name} (${x.m.kcal} kcal · ${x.m.protein} g B · ~${fmtKc(x.m.costH)})`,
        )
        .join('\n'),
      'Po schválení se chody rovnou propíší do záložky Strava → Týdenní plán.',
      '```forma-action\n' + JSON.stringify(action) + '\n```',
    ].join('\n\n');
  }

  // 4. Soreness, DOMS, fatigue, pain
  if (/(boli|bolest|namozen|svalovk|unaven|vycerpan|pretrening|zranen|krec)/.test(q)) {
    const lines = [
      'Při únavě nebo namožení svalů dej přednost lehkému pohybu (chůze, mobilita), dostatku spánku a hydrataci s elektrolyty.',
      `Tvoje aktuální průměrná regenerace je **${input.recovery.avgPct} %**.`,
      '• Běžná svalovka (DOMS) obvykle odezní do 2–4 dnů; těžkou sérii raději posuň.',
      '• Ostrá, kloubní nebo přetrvávající bolest vyžaduje klid a konzultaci s lékařem či fyzioterapeutem — nenahrazuji lékařskou diagnózu.',
    ];
    return lines.join('\n\n');
  }

  // 5. Hydration, electrolytes, coffee/caffeine
  if (/(voda|pit\b|piju|tekutin|hydrat|elektrolyt|sul\b|sodu|kofein|kava|kavu)/.test(q)) {
    return [
      'Hydratace & elektrolyty (prakticky):',
      '• Pij průběžně celý den podle žízně a barvy moči (světle slámová = OK).',
      '• Při pocení a silovém tréninku přidej špetku soli do vody nebo jídla — podpoří kontrakci svalů a méně únavy.',
      '• Kofein drž raději 8–10 hodin před spaním, aby nekazil hlubokou regeneraci.',
    ].join('\n\n');
  }

  // 6. Supplements
  if (/(kreatin|vitamin|horcik|magnez|omega|zinek|suplement|doplnk|whey|kolagen|d3|k2)/.test(q)) {
    return [
      'Základ je vždy celistvá strava; doplňky jsou až nadstavba:',
      '• **Kreatin monohydrát**: 3–5 g denně patří k nejlépe prozkoumaným doplňkům pro sílu (nezletilí konzultují s lékařem/rodičem).',
      '• **Vitamin D**: nepleť si celkový vitamin D s jednotlivými složkami D2/D3 — ideálně rozhoduj podle krevního testu u lékaře.',
      '• **Vitamin K**: nezaměňuj K1 se K2 — mají v těle odlišné role.',
      '• **Hořčík**: večer může podpořit uvolnění po tréninku.',
    ].join('\n\n');
  }

  // 7. Bulking / cutting / weight goal
  if (/(hubn|shodit|rysov|nabrat|objem|pribrat|tloust|deficit)/.test(q)) {
    if (minor) {
      return [
        '**Bezpečnostní pravidlo (věk do 18 let nebo neuveden):**',
        'Nikdy nedoporučuji kalorický deficit, hladovění ani omezování jídla. V období vývoje tělo potřebuje plnohodnotnou energii, bílkoviny, vápník a dobrý spánek.',
        'Zaměř se raději na kvalitní jídlo z celistvých surovin, pravidelný pohyb a 8–9 hodin spánku.',
      ].join('\n\n');
    }
    return [
      'Udržitelná změna hmotnosti se opírá o **14denní průměr**, ne o jedno vážení:',
      `• Tvůj aktuální denní cíl (${input.diet.shortName.cs}): **${input.targets.kcal} kcal** · B ${input.targets.proteinG} g.`,
      '• Při nabírání mírný přebytek (+150 až +300 kcal), při redukci mírný deficit bez hladovění a s dostatkem bílkovin.',
      '• Drž pravidelný silový trénink a spánek alespoň 7–8 hodin.',
    ].join('\n\n');
  }

  // 8. Pre / post workout nutrition timing
  if (/(pred trenink|po trenink|kdy jist|timing)/.test(q)) {
    return [
      `Jídlo kolem tréninku (${input.diet.shortName.cs}):`,
      '• **Před tréninkem (1–2 h):** lehce stravitelné bílkoviny + energie (např. řecký jogurt s medem a banánem nebo vejce s ovocem).',
      '• **Po tréninku (do 2 h):** 30–40 g kvalitních bílkovin + doplnění energie (např. maso, vejce nebo tvaroh + mléko).',
    ].join('\n\n');
  }

  // 9. Motivation / missed day
  if (/(nestihl|vynechal|nechce se|motivac|spatny den|selhal|flak|lín)/.test(q)) {
    return [
      'Jeden horší nebo vynechaný den nic nezkazí — rozhoduje dlouhodobý trend.',
      '• Dej si dnes jeden malý vyhraný krok: krátká 15min chůze, 2 série shybů nebo jedno poctivé bílkovinné jídlo.',
      '• Zítra pokračuj normálně bez trestání a bez dohánění vynechaných tréninků najednou.',
    ].join('\n\n');
  }

  // 10. Hunger / cravings
  if (/(chut na sladk|mls|prejid|vecerni hlad)/.test(q)) {
    return [
      'Když přijde chuť na sladké nebo večerní hlad:',
      '• Nejdřív ověř, jestli ti nechybí bílkoviny nebo voda.',
      '• Skvělá rychlá varianta: plnotučný tvaroh/řecký jogurt s ovocem a lžičkou medu nebo kousek tvrdého sýra s jablkem.',
      minor ? 'Pamatuj: u mladších 18 let nebo při neznámém věku nikdy nehladověj.' : 'Zapsání do deníku ti pomůže vidět vzorec bez stresu.',
    ].join('\n\n');
  }

  const wantsNutrition =
    /(prijem|kalor|kcal|bilkovin|protein|makr|sacharid|tuk|vapnik|snedl|zbyva|jis|dieta|strava)/.test(q);
  const wantsTraining =
    /(trenink|cvic|sval|regener|split|plan|posil|serie|push|pull|nohy|leg|zada|prsa)/.test(q);
  const wantsRecipes =
    /(recept|uvar|jidl|snidan|obed|vecer|svac|spiz|doma|hlad)/.test(q);
  const wantsSleepPosture =
    /(span|vysk|drzen|mobilit|pater|rust|kosti|postoj|protaz|dekomp)/.test(q);
  const wantsBudget =
    /(rozpoc|cen|peniz|levn|usetr|korun|kc|nakup)/.test(q);
  const wantsProgress =
    /(pokrok|vah|rekord|trend|pr\b|serie dni|streak|stat)/.test(q);

  if (wantsNutrition) {
    const protLeft = Math.max(0, Math.round(input.targets.proteinG - intake.protein));
    const kcalDiff = Math.round(input.targets.kcal - intake.kcal);
    const lines = [
      `Dnešní příjem (${intake.foods} jídel): ${Math.round(intake.kcal)} / ${input.targets.kcal} kcal · B ${Math.round(intake.protein)} / ${input.targets.proteinG} g · S ${Math.round(intake.carbs)} g · T ${Math.round(intake.fat)} g.`,
    ];
    if (intake.missingKcal > 0) {
      lines.push(
        `Poznámka: u ${intake.missingKcal} položek chybí úplné kcal — nepočítají se jako 0.`,
      );
    }
    if (intake.knownCalcium > 0) {
      lines.push(`Vápník (zapsané položky): ${Math.round(intake.calcium)} / ${input.targets.calciumMg} mg.`);
    } else {
      lines.push(`Vápník: zatím bez úplných údajů (cíl ${input.targets.calciumMg} mg). Neznámá hodnota není 0.`);
    }
    if (minor) {
      lines.push(
        'Věk do 18 let nebo neuveden: držím fokus na plnohodnotnou výživu a energii bez kalorického deficitu.',
      );
    } else if (kcalDiff > 150) {
      lines.push(`Do cíle zbývá cca ${kcalDiff} kcal a ${protLeft} g bílkovin.`);
    } else if (protLeft > 15) {
      lines.push(`Do cíle bílkovin zbývá cca ${protLeft} g.`);
    } else {
      lines.push('Bílkoviny i základní energie vypadají na dnešek pěkně pokryté.');
    }
    const recs = topRecipes(input, 'protein').slice(0, 2);
    if (recs.length) {
      lines.push(
        `Tip na doplnění (${input.diet.shortName.cs}): ${recs
          .map((x) => `${x.r.name} (${x.m.protein} g B, ${x.m.kcal} kcal)`)
          .join(' · ')}.`,
      );
    }
    return lines.join('\n\n');
  }

  if (wantsTraining) {
    const rec = freshMuscleSuggestions(input.recovery.muscles, input.exercises, input.muscleLabels);
    const lines = [
      `Průměrná regenerace svalů: ${input.recovery.avgPct} %.`,
      `Čerstvé partie: ${rec.freshLabels.length ? rec.freshLabels.join(', ') : 'celé tělo potřebuje lehčí tempo'}.`,
    ];
    if (rec.fatiguedLabels.length) {
      lines.push(`Ještě unavené: ${rec.fatiguedLabels.join(', ')} — dnes je raději nech odpočinout.`);
    }
    if (rec.picks.length) {
      lines.push(
        `Doporučené cviky na dnes:\n${rec.picks
          .map((ex) => `• ${ex.name} (${ex.equipment})`)
          .join('\n')}`,
      );
    }
    lines.push('Tip: napiš „Vytvoř mi tréninkový plán“ a přidám ti ho jedním klepnutím do aplikace.');
    return lines.join('\n\n');
  }

  if (wantsRecipes) {
    const recs = topRecipes(input, 'pantry');
    if (!recs.length) {
      return 'Podle aktuálních filtrů jsem nenašel žádný recept. Zkus v Nastavení upravit omezení surovin.';
    }
    return [
      `Top recepty pro ${input.diet.shortName.cs} podle spíže:`,
      recs
        .map(
          (x, i) =>
            `${i + 1}. ${x.r.name} — ${x.m.kcal} kcal · ${x.m.protein} g B · ${x.r.mins} min · ~${fmtKc(x.m.costH)} (${x.m.havePct} % doma)`,
        )
        .join('\n'),
      'Vyber je rovnou v záložce Strava → Týden → Výběr, nebo napiš „Navrhni jídelníček na dnes“.',
    ].join('\n\n');
  }

  if (wantsSleepPosture) {
    const lastSleep = input.all
      .filter((e) => e.kind === 'sleep' && typeof e.value === 'number')
      .sort((a, b) => b.day.localeCompare(a.day))[0];
    const lastHeight = input.all
      .filter((e) => e.kind === 'height' && typeof e.value === 'number')
      .sort((a, b) => b.day.localeCompare(a.day) || b.updated - a.updated)[0];
    const lines = [
      lastSleep && typeof lastSleep.value === 'number'
        ? `Poslední spánek (${lastSleep.day}): ${String(lastSleep.value).replace('.', ',')} h (cíl ${input.profile.sleepHoursGoal} h).`
        : `Spánek: zatím bez záznamu. Tvůj cíl je ${input.profile.sleepHoursGoal} h každou noc.`,
      lastHeight && typeof lastHeight.value === 'number'
        ? `Poslední změřená výška: ${String(lastHeight.value).replace('.', ',')} cm (${lastHeight.period === 'am' ? 'ráno' : lastHeight.period === 'pm' ? 'večer' : 'záznam'}).`
        : 'Výšku je vhodné měřit ráno i večer pro přehled denního kolísání držení těla.',
      'Praktické tipy: pravidelný čas usínání, denní světlo ráno, dostatek vápníku ze stravy a krátká mobilita hrudníku + vis na hrazdě.',
      'Důležité: jde o návyky pro lepší regeneraci a držení těla — bez slibů růstu kostí nebo lékařských diagnóz.',
    ];
    return lines.join('\n\n');
  }

  if (wantsBudget) {
    const cheap = topRecipes(input, 'cheap');
    const lines = [
      intake.knownCost > 0
        ? `Dnes zapsaná útrata: ${fmtKc(intake.costH)}${intake.knownCost < intake.foods ? ' (částečný součet)' : ''}.`
        : 'Dnes zatím bez zapsaných cen porcí.',
      'Nejúspornější recepty s dobrými bílkovinami:',
      cheap
        .map((x) => `• ${x.r.name}: ~${fmtKc(x.m.costH)} (${x.m.protein} g B)`)
        .join('\n'),
      'Týdenní rozpočet můžeš upravit přímo v záložce Strava → Týden → Spíž & Nákup.',
    ];
    return lines.join('\n\n');
  }

  if (wantsProgress) {
    const cutoff = Date.now() - 7 * 86400000;
    const workouts7d = input.all.filter((e) => e.kind === 'workout' && e.ended && e.ended >= cutoff).length;
    const lastMass = input.all
      .filter((e) => e.kind === 'mass' && typeof e.value === 'number')
      .sort((a, b) => b.day.localeCompare(a.day))[0];
    return [
      `Posledních 7 dní: ${workouts7d} dokončených tréninků (plán ${input.profile.trainingDaysPerWeek}× týdně).`,
      lastMass && typeof lastMass.value === 'number'
        ? `Poslední hmotnost (${lastMass.day}): ${String(lastMass.value).replace('.', ',')} kg.`
        : 'Hmotnost zatím bez záznamu — přidej ji v záložce Dnes → Míry.',
      'Tip: drž stejné podmínky měření a sleduj hlavně 14denní trend místo jednodenních výkyvů.',
    ].join('\n\n');
  }

  // Default / greeting brief
  const rec = freshMuscleSuggestions(input.recovery.muscles, input.exercises, input.muscleLabels);
  const topMeal = topRecipes(input, 'pantry')[0];
  const brief = [
    `Ahoj! Jsem tvůj bezplatný Forma Kouč (funguji okamžitě i offline). Tady je rychlý přehled dne ${input.day}:`,
    `• Strava (${input.diet.shortName.cs}): ${Math.round(intake.kcal)} / ${input.targets.kcal} kcal · ${Math.round(intake.protein)} / ${input.targets.proteinG} g bílkovin${intake.missingKcal > 0 ? ` (${intake.missingKcal} bez kcal)` : ''}.`,
    `• Regenerace: ${input.recovery.avgPct} %${rec.freshLabels.length ? ` · čerstvé: ${rec.freshLabels.slice(0, 2).join(', ')}` : ''}.`,
    topMeal ? `• Tip k jídlu: ${topMeal.r.name} (~${fmtKc(topMeal.m.costH)}, ${topMeal.m.protein} g B).` : '• Tip k jídlu: mrkni do záložky Strava → Výběr.',
  ];
  if (minor) {
    brief.push('Bezpečnostní režim (do 18 let / neznámý věk): nedoporučuji kalorický deficit ani omezování jídla.');
  }
  brief.push('Zkus třeba: „Vytvoř mi tréninkový plán“, „Navrhni jídelníček na dnes“ nebo „Bolí mě svaly po tréninku“.');
  return brief.join('\n\n');
}
