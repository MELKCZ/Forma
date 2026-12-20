import * as SecureStore from 'expo-secure-store';
import {
  AI_MODELS,
  DEFAULT_AI_CONFIG,
  extractApiKey,
  isLegacyGeminiModel,
  type AiAssistantConfig,
  type AiProvider,
} from '@forma/domain/aiAssistant';

const CFG_KEY = 'forma_ai_cfg_v1';
const KEY_PREFIX = 'forma_ai_key_v1_';

const VALID_PROVIDERS: readonly AiProvider[] = ['local', 'gemini', 'groq', 'openrouter', 'openai'];

export type ChatTurn = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
};

export type AiSendResult = {
  reply: string;
  resolvedModel?: string;
};

export class AiApiError extends Error {
  code?: 'NO_CREDITS' | 'MODEL_GONE' | 'BAD_KEY' | 'RATE_LIMIT' | 'NETWORK';
  constructor(message: string, code?: AiApiError['code']) {
    super(message);
    this.code = code;
  }
}

export async function loadAiConfig(): Promise<AiAssistantConfig> {
  try {
    const raw = await SecureStore.getItemAsync(CFG_KEY);
    if (!raw) return DEFAULT_AI_CONFIG;
    const obj = JSON.parse(raw) as Partial<AiAssistantConfig>;
    const provider: AiProvider =
      typeof obj.provider === 'string' && VALID_PROVIDERS.includes(obj.provider as AiProvider)
        ? (obj.provider as AiProvider)
        : DEFAULT_AI_CONFIG.provider;
    let model =
      typeof obj.model === 'string' && obj.model.trim()
        ? obj.model.trim()
        : AI_MODELS[provider][0].id;
    // Automatically migrate deprecated Gemini 2.x / 1.x model IDs to current free model
    if (provider === 'gemini' && isLegacyGeminiModel(model)) {
      model = AI_MODELS.gemini[0].id;
    }
    return {
      provider,
      model,
      customInstructions:
        typeof obj.customInstructions === 'string'
          ? obj.customInstructions
          : DEFAULT_AI_CONFIG.customInstructions,
      shareContext: {
        diet: obj.shareContext?.diet ?? true,
        intake: obj.shareContext?.intake ?? true,
        workouts: obj.shareContext?.workouts ?? true,
        recovery: obj.shareContext?.recovery ?? true,
      },
    };
  } catch {
    return DEFAULT_AI_CONFIG;
  }
}

export async function saveAiConfig(cfg: AiAssistantConfig): Promise<void> {
  await SecureStore.setItemAsync(CFG_KEY, JSON.stringify(cfg));
}

export async function loadAiApiKey(provider: AiProvider): Promise<string> {
  if (provider === 'local') return '';
  try {
    const raw = (await SecureStore.getItemAsync(KEY_PREFIX + provider)) ?? '';
    return raw ? extractApiKey(raw).key : '';
  } catch {
    return '';
  }
}

export async function saveAiApiKey(provider: AiProvider, key: string): Promise<void> {
  if (provider === 'local') return;
  const clean = extractApiKey(key).key;
  if (!clean) await SecureStore.deleteItemAsync(KEY_PREFIX + provider);
  else await SecureStore.setItemAsync(KEY_PREFIX + provider, clean);
}

export function buildExternalAiPrompt(
  systemPrompt: string,
  contextBlock: string,
  question: string,
): string {
  return `${systemPrompt}\n\n--- AKTUÁLNÍ KONTEXT ---\n${contextBlock}\n\n--- DOTAZ ---\n${question}`;
}

export function buildFreeChatGptWebUrl(prompt: string): string {
  const safe = prompt.slice(0, 1550);
  return `https://chatgpt.com/?q=${encodeURIComponent(safe)}`;
}

async function discoverGeminiFlashModel(apiKey: string, signal: AbortSignal): Promise<string | null> {
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
    signal,
    headers: { 'x-goog-api-key': apiKey },
  });
  if (!res.ok) return null;
  const json = (await res.json()) as {
    models?: { name?: string; supportedGenerationMethods?: string[] }[];
  };
  const candidates = (json.models ?? [])
    .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
    .map((m) => (m.name ?? '').replace(/^models\//, ''))
    .filter((name) => /^gemini-/i.test(name) && !/embedding|imagen|tts|veo|audio|live/i.test(name));
  const preferred =
    candidates.find((n) => /gemini-4/i.test(n)) ??
    candidates.find((n) => /gemini-3\..*flash/i.test(n) && !/preview|exp|lite/i.test(n)) ??
    candidates.find((n) => /gemini-3\..*flash/i.test(n)) ??
    candidates.find((n) => /flash/i.test(n) && !/1\.5|2\.0/i.test(n)) ??
    candidates.find((n) => /flash/i.test(n)) ??
    candidates[0];
  return preferred ?? null;
}

async function discoverGroqModel(apiKey: string, signal: AbortSignal): Promise<string | null> {
  const res = await fetch('https://api.groq.com/openai/v1/models', {
    signal,
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { data?: { id?: string }[] };
  const ids = (json.data ?? [])
    .map((m) => m.id ?? '')
    .filter((id) => id && !/whisper|guard|embed|tts|vision/i.test(id));
  return (
    ids.find((id) => /llama-3\.3-70b/i.test(id)) ??
    ids.find((id) => /llama-.*70b/i.test(id)) ??
    ids.find((id) => /llama/i.test(id)) ??
    ids[0] ??
    null
  );
}

function classifyHttpError(status: number, msg: string, provider: AiProvider): AiApiError {
  const low = msg.toLowerCase();
  if (/no credits|insufficient_quota|billing|exceeded your current quota|credit balance/.test(low)) {
    return new AiApiError(
      provider === 'openai'
        ? 'Na OpenAI API účtu došly kredity. Můžeš zdarma přepnout na Forma Kouče nebo otevřít ChatGPT web.'
        : 'Vyčerpán bezplatný kredit/limit API. Zkus Forma Kouče (Zdarma) nebo počkej na obnovení limitu.',
      'NO_CREDITS',
    );
  }
  if (status === 401 || status === 403 || /api key not valid|invalid api key|unauthorized/.test(low)) {
    return new AiApiError('API klíč není platný. Zkontroluj ho v záložce Nastavení AI.', 'BAD_KEY');
  }
  if (status === 429 || /rate limit|quota|too many requests/.test(low)) {
    return new AiApiError('Dočasně vyčerpán limit požadavků. Zkus to za chvíli nebo použij Forma Kouče (Zdarma).', 'RATE_LIMIT');
  }
  if (status === 404 || /no longer available|not found|deprecated|decommissioned/.test(low)) {
    return new AiApiError(msg || 'Zvolený model už není dostupný.', 'MODEL_GONE');
  }
  return new AiApiError(msg || `AI HTTP ${status}`);
}

function isThoughtPart(item: unknown): boolean {
  if (!item || typeof item !== 'object') return false;
  const o = item as Record<string, unknown>;
  if (o.type === 'thought' || o.type === 'reasoning') return true;
  if (o.thought === true) return true;
  return false;
}

function collectNonThoughtTexts(arr: unknown[]): string[] {
  const texts: string[] = [];
  for (const part of arr) {
    if (!part || typeof part !== 'object' || isThoughtPart(part)) continue;
    const t = (part as { text?: unknown }).text;
    if (typeof t === 'string' && t.trim().length > 0) {
      texts.push(t.trim());
    }
  }
  return texts;
}

function extractInteractionsText(json: unknown): string {
  if (!json || typeof json !== 'object') return '';
  const obj = json as Record<string, unknown>;

  // Primary schema: steps array with type === 'model_output' (skip thought steps)
  if (Array.isArray(obj.steps)) {
    for (let i = obj.steps.length - 1; i >= 0; i--) {
      const step = obj.steps[i] as Record<string, unknown> | null;
      if (!step || isThoughtPart(step)) continue;
      if (step.type === 'model_output' || step.role === 'model' || step.content) {
        const content = step.content;
        if (typeof content === 'string' && content.trim()) return content.trim();
        if (Array.isArray(content)) {
          const texts = collectNonThoughtTexts(content);
          if (texts.length) return texts.join('\n').trim();
        }
        if (content && typeof content === 'object' && !isThoughtPart(content)) {
          const parts = (content as { parts?: unknown[] }).parts;
          if (Array.isArray(parts)) {
            const texts = collectNonThoughtTexts(parts);
            if (texts.length) return texts.join('\n').trim();
          }
        }
      }
    }
  }

  // Fallback schema: outputs array (skip thought items)
  if (Array.isArray(obj.outputs)) {
    const texts = collectNonThoughtTexts(obj.outputs);
    if (texts.length) return texts.join('\n').trim();
  }

  // Fallback schema: classic generateContent candidates
  if (Array.isArray(obj.candidates)) {
    const c0 = obj.candidates[0] as { content?: { parts?: unknown[] } } | undefined;
    if (Array.isArray(c0?.content?.parts)) {
      const texts = collectNonThoughtTexts(c0.content.parts);
      if (texts.length) return texts.join('\n').trim();
    }
  }

  if (typeof obj.output_text === 'string' && obj.output_text.trim()) {
    return obj.output_text.trim();
  }
  return '';
}

async function fetchWithFreshTimeout(
  url: string,
  init: Omit<RequestInit, 'signal'>,
  timeoutMs: number,
): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctl.signal });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/abort|cancel/i.test(msg)) {
      throw new AiApiError(
        'Vypršel časový limit odpovědi. Zkus to znovu nebo přepni na Groq / Forma Kouče (Zdarma).',
        'NETWORK',
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function callGeminiInteractionsOnce(
  model: string,
  apiKey: string,
  sys: string,
  messages: ChatTurn[],
  opts: { isTest?: boolean; tier?: 1 | 2 | 3 } = {},
): Promise<string> {
  const cleanModel = model.replace(/^models\//, '');
  const recent = messages.slice(-10);
  const baseInput =
    recent.length === 1
      ? recent[0].text
      : recent
          .map((m) => `${m.role === 'assistant' ? 'Asistent' : 'Uživatel'}: ${m.text}`)
          .join('\n\n');
  const timeoutMs = opts.isTest ? 35000 : 60000;
  const tier = opts.tier ?? 1;

  // NEVER send thinking_level: 'minimal' on gemini-4-hydrogen (causes HTTP 400).
  // Omit tiny max_output_tokens so reasoning tokens never starve the answer.
  const payload: Record<string, unknown> =
    tier === 1
      ? {
          model: cleanModel,
          ...(sys.trim() ? { system_instruction: sys } : {}),
          input: baseInput,
          generation_config: { thinking_level: 'low' },
        }
      : tier === 2
        ? {
            model: cleanModel,
            input: sys.trim() ? `${sys}\n\n${baseInput}` : baseInput,
            generation_config: { thinking_level: 'low' },
          }
        : {
            model: cleanModel,
            input: sys.trim() ? `${sys}\n\n${baseInput}` : baseInput,
          };

  const res = await fetchWithFreshTimeout(
    'https://generativelanguage.googleapis.com/v1beta/interactions',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(payload),
    },
    timeoutMs,
  );
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
  if (!res.ok) {
    if (res.status === 400 && tier < 3) {
      return callGeminiInteractionsOnce(model, apiKey, sys, messages, {
        isTest: opts.isTest,
        tier: (tier + 1) as 2 | 3,
      });
    }
    const errMsg = json?.error?.message || `Gemini Interactions HTTP ${res.status}`;
    throw classifyHttpError(res.status, `[${cleanModel}] HTTP ${res.status}: ${errMsg}`, 'gemini');
  }
  const reply = extractInteractionsText(json);
  if (!reply) throw new AiApiError(`[${cleanModel}] Gemini Interactions API nevrátilo žádný text.`);
  return reply;
}

async function callGeminiOnce(
  model: string,
  apiKey: string,
  sys: string,
  messages: ChatTurn[],
  isTest?: boolean,
): Promise<string> {
  const cleanModel = model.replace(/^models\//, '');
  const encoded = encodeURIComponent(cleanModel);
  const timeoutMs = isTest ? 35000 : 60000;
  const res = await fetchWithFreshTimeout(
    `https://generativelanguage.googleapis.com/v1beta/models/${encoded}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: sys }] },
        contents: messages.slice(-10).map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.text }],
        })),
        generationConfig: { maxOutputTokens: isTest ? 512 : 2048 },
      }),
    },
    timeoutMs,
  );
  const json = (await res.json().catch(() => ({}))) as {
    candidates?: { content?: { parts?: unknown[] } }[];
    error?: { message?: string };
  };
  if (!res.ok) {
    const errMsg = json?.error?.message || `Gemini HTTP ${res.status}`;
    throw classifyHttpError(res.status, `[${cleanModel}] HTTP ${res.status}: ${errMsg}`, 'gemini');
  }
  const parts = json?.candidates?.[0]?.content?.parts;
  const reply = Array.isArray(parts) ? collectNonThoughtTexts(parts).join('\n').trim() : '';
  if (!reply) throw new AiApiError(`[${cleanModel}] Gemini nevrátil žádný text.`);
  return reply;
}

async function callOpenAiCompatOnce(opts: {
  url: string;
  provider: AiProvider;
  model: string;
  apiKey: string;
  sys: string;
  messages: ChatTurn[];
  isTest?: boolean;
  extraHeaders?: Record<string, string>;
}): Promise<string> {
  const timeoutMs = opts.isTest ? 22000 : 45000;
  const res = await fetchWithFreshTimeout(
    opts.url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opts.apiKey}`,
        ...(opts.extraHeaders ?? {}),
      },
      body: JSON.stringify({
        model: opts.model,
        messages: [
          { role: 'system', content: opts.sys },
          ...opts.messages.slice(-10).map((m) => ({ role: m.role, content: m.text })),
        ],
        temperature: 0.65,
        max_tokens: opts.isTest ? 128 : 1100,
      }),
    },
    timeoutMs,
  );
  const json = (await res.json().catch(() => ({}))) as {
    choices?: { message?: { content?: string } }[];
    error?: { message?: string };
  };
  if (!res.ok) {
    throw classifyHttpError(
      res.status,
      json?.error?.message || `${opts.provider} HTTP ${res.status}`,
      opts.provider,
    );
  }
  const reply = json?.choices?.[0]?.message?.content?.trim();
  if (!reply) throw new AiApiError('Model nevrátil žádnou odpověď.');
  return reply;
}

async function sendGeminiSmart(
  requested: string,
  key: string,
  sys: string,
  messages: ChatTurn[],
  isTest?: boolean,
): Promise<AiSendResult> {
  const isAqKey = key.startsWith('AQ.');
  const preferInteractions = isAqKey || /^gemini-4/i.test(requested);

  const attempts: Array<{ fn: 'interactions' | 'generate'; model: string }> = isAqKey
    ? [
        { fn: 'interactions', model: requested },
        { fn: 'interactions', model: 'gemini-4-hydrogen' },
        { fn: 'interactions', model: 'gemini-3.8-flash' },
      ]
    : preferInteractions
      ? [
          { fn: 'interactions', model: requested },
          { fn: 'interactions', model: 'gemini-4-hydrogen' },
          { fn: 'interactions', model: 'gemini-3.8-flash' },
          { fn: 'generate', model: 'gemini-2.5-flash' },
          { fn: 'generate', model: 'gemini-3.8-flash' },
        ]
      : [
          { fn: 'generate', model: requested },
          { fn: 'generate', model: 'gemini-2.5-flash' },
          { fn: 'generate', model: 'gemini-3.8-flash' },
          { fn: 'interactions', model: requested },
          { fn: 'interactions', model: 'gemini-4-hydrogen' },
        ];

  const seen = new Set<string>();
  let primaryErr: unknown;
  let lastErr: unknown;

  for (const att of attempts) {
    const tag = `${att.fn}:${att.model}`;
    if (seen.has(tag)) continue;
    seen.add(tag);
    try {
      const reply =
        att.fn === 'interactions'
          ? await callGeminiInteractionsOnce(att.model, key, sys, messages, { isTest })
          : await callGeminiOnce(att.model, key, sys, messages, isTest);
      return {
        reply,
        resolvedModel: att.model !== requested ? att.model : undefined,
      };
    } catch (err) {
      if (!primaryErr) primaryErr = err;
      lastErr = err;
      if (err instanceof AiApiError && (err.code === 'BAD_KEY' || err.code === 'NO_CREDITS' || err.code === 'RATE_LIMIT')) {
        throw err;
      }
    }
  }

  // Only attempt generateContent model discovery for AIza keys so AQ. errors stay accurate
  if (!isAqKey) {
    const discCtl = new AbortController();
    const discTimer = setTimeout(() => discCtl.abort(), 12000);
    const discovered = await discoverGeminiFlashModel(key, discCtl.signal)
      .catch(() => null)
      .finally(() => clearTimeout(discTimer));
    if (discovered) {
      try {
        const reply = await callGeminiOnce(discovered, key, sys, messages, isTest);
        return { reply, resolvedModel: discovered };
      } catch {
        // preserve primaryErr below
      }
    }
  }

  throw primaryErr ?? lastErr ?? new AiApiError('Gemini model není momentálně dostupný.', 'MODEL_GONE');
}

export async function sendAiMessage(opts: {
  config: AiAssistantConfig;
  apiKey: string;
  systemPrompt: string;
  contextBlock: string;
  messages: ChatTurn[];
  isTest?: boolean;
}): Promise<AiSendResult> {
  const key = extractApiKey(opts.apiKey).key;
  if (!key) {
    throw new AiApiError('Nejprve vlož API klíč v Nastavení AI — nebo přepni na Forma Kouče (Zdarma).', 'BAD_KEY');
  }

  const sys = `${opts.systemPrompt}\n\nAktuální kontext uživatele:\n${opts.contextBlock}`;

  try {
    if (opts.config.provider === 'gemini') {
      const requested = isLegacyGeminiModel(opts.config.model)
        ? AI_MODELS.gemini[0].id
        : opts.config.model || AI_MODELS.gemini[0].id;
      return await sendGeminiSmart(requested, key, sys, opts.messages, opts.isTest);
    }

    if (opts.config.provider === 'groq') {
      const requested = opts.config.model || AI_MODELS.groq[0].id;
      try {
        const reply = await callOpenAiCompatOnce({
          url: 'https://api.groq.com/openai/v1/chat/completions',
          provider: 'groq',
          model: requested,
          apiKey: key,
          sys,
          messages: opts.messages,
          isTest: opts.isTest,
        });
        return { reply };
      } catch (err) {
        if (err instanceof AiApiError && err.code === 'MODEL_GONE') {
          const discCtl = new AbortController();
          const discTimer = setTimeout(() => discCtl.abort(), 12000);
          const discovered = await discoverGroqModel(key, discCtl.signal)
            .catch(() => null)
            .finally(() => clearTimeout(discTimer));
          if (discovered) {
            const reply = await callOpenAiCompatOnce({
              url: 'https://api.groq.com/openai/v1/chat/completions',
              provider: 'groq',
              model: discovered,
              apiKey: key,
              sys,
              messages: opts.messages,
              isTest: opts.isTest,
            });
            return { reply, resolvedModel: discovered };
          }
        }
        throw err;
      }
    }

    if (opts.config.provider === 'openrouter') {
      const model = opts.config.model || 'openrouter/free';
      const reply = await callOpenAiCompatOnce({
        url: 'https://openrouter.ai/api/v1/chat/completions',
        provider: 'openrouter',
        model,
        apiKey: key,
        sys,
        messages: opts.messages,
        isTest: opts.isTest,
        extraHeaders: {
          'HTTP-Referer': 'https://forma.app',
          'X-Title': 'Forma',
        },
      });
      return { reply };
    }

    // OpenAI
    const reply = await callOpenAiCompatOnce({
      url: 'https://api.openai.com/v1/chat/completions',
      provider: 'openai',
      model: opts.config.model || 'gpt-4o-mini',
      apiKey: key,
      sys,
      messages: opts.messages,
      isTest: opts.isTest,
    });
    return { reply };
  } catch (err) {
    if (err instanceof AiApiError) throw err;
    const msg = err instanceof Error ? err.message : '';
    if (/abort|cancel/i.test(msg)) {
      throw new AiApiError(
        'Vypršel časový limit odpovědi. Zkus to znovu nebo přepni na Groq / Forma Kouče (Zdarma).',
        'NETWORK',
      );
    }
    throw new AiApiError(msg || 'Chyba spojení s AI službou.', 'NETWORK');
  }
}

export async function testAiConnection(
  provider: AiProvider,
  model: string,
  apiKey: string,
): Promise<{ ok: boolean; message: string; resolvedModel?: string }> {
  if (provider === 'local') {
    return { ok: true, message: 'Forma Kouč běží lokálně v telefonu — zdarma a okamžitě!' };
  }
  const cleanKey = extractApiKey(apiKey).key;
  if (!cleanKey) {
    return { ok: false, message: 'Nejprve vlož platný API klíč.' };
  }
  try {
    const res = await sendAiMessage({
      config: {
        provider,
        model,
        customInstructions: '',
        shareContext: { diet: false, intake: false, workouts: false, recovery: false },
      },
      apiKey: cleanKey,
      systemPrompt: 'Odpověz jedním slovem: OK',
      contextBlock: 'Test připojení.',
      messages: [{ id: 't', role: 'user', text: 'Test' }],
      isTest: true,
    });
    return {
      ok: true,
      message: res.resolvedModel
        ? `Funguje! Automaticky přepnuto na dostupný model: ${res.resolvedModel}`
        : 'Připojení funguje správně.',
      resolvedModel: res.resolvedModel,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Test se nezdařil.',
    };
  }
}
