import type { Entry } from './index';
import type { DietProfile } from './diets';
import type { DailyNutritionTargets, UserProfileConfig } from './onboarding';
import type { RecoveryReport } from './recovery';

export type AiProvider = 'local' | 'gemini' | 'groq' | 'openrouter' | 'openai';

export type AiAssistantConfig = {
  provider: AiProvider;
  model: string;
  customInstructions: string;
  shareContext: {
    diet: boolean;
    intake: boolean;
    workouts: boolean;
    recovery: boolean;
  };
};

export type ExtractedApiKey = {
  key: string;
  detectedModel?: string;
  detectedEndpoint?: 'interactions' | 'generateContent';
  cleanedFromSnippet: boolean;
};

export const AI_MODELS: Record<
  AiProvider,
  readonly { id: string; label: string; free?: boolean }[]
> = {
  local: [
    { id: 'forma-coach-v1', label: 'Forma Kouč (Zdarma · okamžitě · offline)', free: true },
  ],
  gemini: [
    { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Zdarma · Interactions API)', free: true },
    { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (Zdarma · Google AI Studio)', free: true },
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Zdarma · AI Studio GA)', free: true },
  ],
  groq: [
    { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B (Zdarma bez karty · rychlý)', free: true },
  ],
  openrouter: [
    { id: 'openrouter/free', label: 'OpenRouter Free Auto (Zdarma · bez karty)', free: true },
  ],
  openai: [
    { id: 'gpt-4o-mini', label: 'GPT-4o mini (placený API kredit)', free: false },
    { id: 'gpt-4o', label: 'GPT-4o (placený API kredit)', free: false },
  ],
};

export const DEFAULT_AI_CONFIG: AiAssistantConfig = {
  provider: 'local',
  model: 'forma-coach-v1',
  customInstructions:
    'Odpovídej stručně, konkrétně a česky. Upřednostňuj celistvé potraviny a praktické tipy.',
  shareContext: {
    diet: true,
    intake: true,
    workouts: true,
    recovery: true,
  },
};

export function isLegacyGeminiModel(model: string): boolean {
  return /^gemini-(1\.|2\.0)/i.test(model.trim());
}

/**
 * Extracts a clean, HTTP-header-safe API key even when the user pastes an entire
 * Google AI Studio `curl` command, `Authorization: Bearer ...` header, or text with newlines.
 */
export function extractApiKey(raw: string): ExtractedApiKey {
  const original = raw ?? '';
  const hasSnippetHints = /[\r\n]|curl\s|x-goog-api-key|authorization\s*:|bearer\s|"model"/i.test(original);

  let detectedModel: string | undefined;
  const modelMatch = original.match(/"model"\s*:\s*"([a-zA-Z0-9._-]+)"/);
  if (modelMatch?.[1]) {
    detectedModel = modelMatch[1].trim();
  }

  let detectedEndpoint: 'interactions' | 'generateContent' | undefined;
  if (/\/v1beta\/interactions|\/interactions\b/i.test(original)) {
    detectedEndpoint = 'interactions';
  } else if (/:generateContent\b/i.test(original)) {
    detectedEndpoint = 'generateContent';
  }

  const headerMatch =
    original.match(/x-goog-api-key['"\s:=]+([A-Za-z0-9._-]{16,})/i) ??
    original.match(/authorization['"\s:]+bearer\s+([A-Za-z0-9._-]{16,})/i) ??
    original.match(/\bbearer\s+([A-Za-z0-9._-]{16,})/i);

  const tokenMatch =
    headerMatch ??
    original.match(/(AQ\.[A-Za-z0-9._-]{16,})/) ??
    original.match(/(AIza[A-Za-z0-9_-]{20,})/) ??
    original.match(/(gsk_[A-Za-z0-9_-]{16,})/) ??
    original.match(/(sk-or-[A-Za-z0-9_-]{16,})/) ??
    original.match(/(sk-[A-Za-z0-9_-]{16,})/);

  if (tokenMatch?.[1]) {
    const cleanKey = tokenMatch[1].replace(/[\x00-\x1f\x7f\s'"`\\]/g, '');
    return {
      key: cleanKey,
      detectedModel,
      detectedEndpoint,
      cleanedFromSnippet: hasSnippetHints || cleanKey !== original.trim(),
    };
  }

  const sanitized = original.replace(/[\x00-\x1f\x7f\r\n\t"'`]/g, '').trim();
  return {
    key: sanitized,
    detectedModel,
    detectedEndpoint,
    cleanedFromSnippet: sanitized !== original.trim(),
  };
}

export function buildAiSystemPrompt(
  profile: UserProfileConfig,
  diet: DietProfile,
  targets: DailyNutritionTargets,
  customInstructions?: string,
): string {
  const isMinorOrUnknownAge =
    profile.ageYears === undefined ||
    profile.ageYears < 18 ||
    profile.ageGroup !== 'adult_18_plus';

  const lines = [
    'Jsi integrovaný AI kouč uvnitř mobilní aplikace Forma (fitness a výživa). Odpovídej vždy v češtině.',
    `Aktivní dietní styl uživatele: ${diet.name.cs} (cíl ${targets.kcal} kcal, B ${targets.proteinG} g / S ${targets.carbsG} g / T ${targets.fatG} g, vápník ${targets.calciumMg} mg).`,
    `Cíl uživatele: ${profile.goal}. Tréninky: ${profile.trainingDaysPerWeek}× týdně (${profile.sessionMinutes} min), vybavení: ${profile.equipment}.`,
    'Formátování pro mobil (VELMI DŮLEŽITÉ):',
    '- NIKDY nepoužívej Markdown tabulky (znaky | ani |---|) ani HTML tagy (<br>, <b>, <p>).',
    '- Používej krátké nadpisy (###), odrážky (•) a přehledné krátké odstavce.',
    'Bezpečnostní pravidla (nepřekročitelná):',
    '- Nikdy neslibuj růst kostí ani zvýšení konečné výšky po uzavření růstových plotének.',
    '- Nikdy nestanovuj lékařské diagnózy; při bolesti nebo zdravotních obavách doporuč lékaře.',
    '- Nikdy nenavrhuj doplnění neznámé nutriční hodnoty nulou; neznámá hodnota není nula.',
    'Interaktivní návrhy do aplikace (volitelné):',
    '- Pokud tě uživatel požádá o vytvoření tréninkového plánu, úpravu jídelníčku, zapsání jídla nebo změnu rozpočtu, připoj na konec odpovědi jeden blok ```forma-action s validním JSON objektem:',
    '  • Trénink: {"type":"create_workout_template","title":"Horní tělo","moves":["Bench Press","Pull-Up"],"note":"Krátká poznámka"}',
    '  • Jídelníček: {"type":"update_meal_plan","title":"Dnešní plán","slots":[{"offset":0,"slot":"b","recipeId":"scramble_tvaroh","mult":1}]} (slot: b/s/l/d)',
    '  • Zápis jídla: {"type":"log_food","name":"Řecký jogurt","qty":200,"unit":"g","kcal":126,"protein":6,"carbs":4,"fat":10} (hodnoty jsou na 100 g/ml; neznámé vynech, nikdy 0)',
    '  • Rozpočet: {"type":"set_weekly_budget","weeklyBudgetKc":1800,"note":"Týdenní limit"}',
  ];

  if (isMinorOrUnknownAge) {
    lines.push(
      '- POZOR (nezletilý nebo neznámý věk): NIKDY nedoporučuj kalorický deficit, hladovění ani restriktivní omezování jídelníčku.',
    );
  }

  const extra = (customInstructions ?? '').trim();
  if (extra) {
    lines.push('', 'Vlastní instrukce uživatele:', extra.slice(0, 800));
  }

  return lines.join('\n');
}

export function buildAiDailyContext(
  entries: readonly Entry[],
  all: readonly Entry[],
  day: string,
  recovery: RecoveryReport,
  share: AiAssistantConfig['shareContext'],
): string {
  const parts: string[] = [`Datum: ${day}`];

  if (share.intake) {
    let kcal = 0;
    let protein = 0;
    let carbs = 0;
    let fat = 0;
    let foodCount = 0;
    let missing = 0;
    for (const e of entries) {
      if (e.kind !== 'food') continue;
      foodCount += 1;
      if (typeof e.qty === 'number' && typeof e.kcal === 'number') kcal += (e.kcal * e.qty) / 100;
      else missing += 1;
      if (typeof e.qty === 'number' && typeof e.protein === 'number') protein += (e.protein * e.qty) / 100;
      if (typeof e.qty === 'number' && typeof e.carbs === 'number') carbs += (e.carbs * e.qty) / 100;
      if (typeof e.qty === 'number' && typeof e.fat === 'number') fat += (e.fat * e.qty) / 100;
    }
    parts.push(
      `Dnešní příjem (${foodCount} jídel${missing ? `, ${missing} bez úplných kcal` : ''}): ${Math.round(kcal)} kcal, B ${Math.round(protein)} g, S ${Math.round(carbs)} g, T ${Math.round(fat)} g.`,
    );
  }

  if (share.workouts) {
    const recentWorkouts = all
      .filter((e) => e.kind === 'workout' && Boolean(e.ended))
      .sort((a, b) => (b.ended ?? b.created) - (a.ended ?? a.created))
      .slice(0, 3)
      .map((w) => `${w.day}: ${w.name}`);
    parts.push(
      recentWorkouts.length
        ? `Poslední tréninky: ${recentWorkouts.join(' | ')}.`
        : 'Poslední tréninky: zatím žádné dokončené.',
    );
  }

  if (share.recovery) {
    const fresh = recovery.muscles
      .filter((m) => m.status === 'fresh')
      .slice(0, 5)
      .map((m) => `${m.id} (${m.pct}%)`);
    const tired = recovery.muscles
      .filter((m) => m.status === 'fatigued')
      .slice(0, 4)
      .map((m) => `${m.id} (${m.pct}%)`);
    parts.push(
      `Průměrná regenerace: ${recovery.avgPct}%. Čerstvé partie: ${fresh.join(', ') || '—'}. Unavené: ${tired.join(', ') || 'žádné'}.`,
    );
  }

  return parts.join('\n');
}
