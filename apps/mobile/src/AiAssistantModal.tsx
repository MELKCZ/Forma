import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { BlurTargetView } from 'expo-blur';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Draft, Entry } from '@forma/domain';
import {
  extractAiActions,
  extractFallbackMealPlanAction,
  type AiAction,
} from '@forma/domain/aiActions';
import {
  AI_MODELS,
  buildAiDailyContext,
  buildAiSystemPrompt,
  DEFAULT_AI_CONFIG,
  extractApiKey,
  type AiAssistantConfig,
  type AiProvider,
} from '@forma/domain/aiAssistant';
import { parseChatBlocks, type TextSpan } from '@forma/domain/aiFormat';
import { shiftDay } from '@forma/domain/journal';
import { answerLocally } from '@forma/domain/localCoach';
import { calcRecipeMetrics, INGS, RECIPES, type IngId } from '@forma/domain/recipes';
import type { RecoveryReport } from '@forma/domain/recovery';
import { useApp } from './AppContext';
import {
  buildExternalAiPrompt,
  buildFreeChatGptWebUrl,
  loadAiApiKey,
  loadAiConfig,
  saveAiApiKey,
  saveAiConfig,
  sendAiMessage,
  testAiConnection,
  type ChatTurn,
} from './aiClient';
import { appAlert } from './DialogContext';
import { exercises, muscles } from './exercises';
import { AppIcon } from './icons';
import { BlurTargetProvider, LiquidSegmentControl, SpringPressable, SurfaceCard } from './Motion';
import ThemeBackdrop from './ThemeBackdrop';
import type { AppTheme } from './theme';

const QUICK_PROMPTS = [
  'Vytvoř mi tréninkový plán',
  'Navrhni jídelníček na dnes',
  'Zhodnoť můj dnešní příjem a bílkoviny',
  'Co mám dnes cvičit podle regenerace?',
] as const;

const PROVIDER_META: Record<
  AiProvider,
  { name: string; badge: string; keyUrl?: string; keyPlaceholder?: string; guide: string }
> = {
  local: {
    name: 'Forma Kouč',
    badge: 'ZDARMA · OKAMŽITĚ',
    guide: 'Funguje hned bez registrace, bez API klíče i bez internetu. Umí i navrhovat tréninky a jídelníčky přímo do aplikace.',
  },
  gemini: {
    name: 'Google Gemini',
    badge: 'ZDARMA · AI STUDIO',
    keyUrl: 'https://aistudio.google.com/apikey',
    keyPlaceholder: 'AQ.… nebo AIza… (klidně vlož celý curl)',
    guide: '1. Otevři Google AI Studio. 2. Zkopíruj API klíč (nebo klidně celý curl příkaz — aplikace ho sama vyčistí!). 3. Funguje s Gemini 4 Hydrogen i 3.8 Flash.',
  },
  groq: {
    name: 'Groq (Llama 3.3)',
    badge: 'ZDARMA BEZ KARTY',
    keyUrl: 'https://console.groq.com/keys',
    keyPlaceholder: 'gsk_…',
    guide: '1. Přihlas se přes Google na console.groq.com. 2. Vytvoř klíč (nevyžaduje kartu). 3. Odpovědi se automaticky formátují do přehledných karet.',
  },
  openrouter: {
    name: 'OpenRouter Free',
    badge: 'ZDARMA BEZ KARTY',
    keyUrl: 'https://openrouter.ai/keys',
    keyPlaceholder: 'sk-or-…',
    guide: '1. Založ účet zdarma bez karty na openrouter.ai. 2. Vytvoř klíč. 3. Model „openrouter/free“ automaticky vybere dostupné free AI.',
  },
  openai: {
    name: 'OpenAI ChatGPT',
    badge: 'PLACENÉ API',
    keyUrl: 'https://platform.openai.com/api-keys',
    keyPlaceholder: 'sk-…',
    guide: 'API klíč OpenAI vyžaduje nabitý kredit na platform.openai.com. Pro bezplatné použití ChatGPT raději klepni na „ChatGPT web“ v chatu.',
  },
};

const VALID_RECIPE_IDS = RECIPES.map((r) => r.id);
const KNOWN_EXERCISE_NAMES = exercises.map((e) => e.name);
const RECIPE_MAP = new Map(RECIPES.map((r) => [r.id, r]));
const SLOT_LABEL = { b: 'Snídaně', s: 'Svačina', l: 'Oběd', d: 'Večeře' } as const;

function parseStock(all: readonly Entry[]): Partial<Record<IngId, number>> {
  const spiz = all.find((e) => e.kind === 'planner' && e.name === 'Spíž v1');
  if (!spiz?.settings) return {};
  try {
    const obj = JSON.parse(spiz.settings) as { stock?: Record<string, unknown> };
    const out: Partial<Record<IngId, number>> = {};
    if (obj?.stock && typeof obj.stock === 'object') {
      for (const [k, v] of Object.entries(obj.stock)) {
        if (k in INGS && typeof v === 'number' && v > 0) out[k as IngId] = Math.round(v);
      }
    }
    return out;
  } catch {
    return {};
  }
}

function RichSpans({
  spans,
  baseStyle,
}: {
  spans: TextSpan[];
  baseStyle: object;
}) {
  return (
    <Text style={baseStyle}>
      {spans.map((sp, i) => (
        <Text key={i} style={sp.bold ? { fontWeight: '900' } : undefined}>
          {sp.text}
        </Text>
      ))}
    </Text>
  );
}

function AssistantRichBody({
  text,
  theme,
  s,
}: {
  text: string;
  theme: AppTheme;
  s: ReturnType<typeof makeStyles>;
}) {
  const blocks = useMemo(() => parseChatBlocks(text), [text]);
  return (
    <View style={{ gap: 7 }}>
      {blocks.map((block, idx) => {
        if (block.type === 'heading') {
          return (
            <Text key={idx} style={s.richHeading}>
              {block.text}
            </Text>
          );
        }
        if (block.type === 'bullet') {
          return (
            <View key={idx} style={s.bulletRow}>
              <Text style={[s.bulletDot, { color: theme.accent }]}>{block.marker}</Text>
              <View style={{ flex: 1 }}>
                <RichSpans spans={block.spans} baseStyle={s.bubbleTxt} />
              </View>
            </View>
          );
        }
        if (block.type === 'tableCard') {
          return (
            <View key={idx} style={s.tableCard}>
              <Text style={s.tableCardTitle}>{block.title}</Text>
              {block.pairs.map((pair, pIdx) => (
                <View key={pIdx} style={s.tablePairRow}>
                  <Text style={s.tablePairKey}>{pair.key}</Text>
                  <Text style={s.tablePairVal}>{pair.value}</Text>
                </View>
              ))}
            </View>
          );
        }
        return <RichSpans key={idx} spans={block.spans} baseStyle={s.bubbleTxt} />;
      })}
    </View>
  );
}

function TypingIndicator({ theme, s, label }: { theme: AppTheme; s: ReturnType<typeof makeStyles>; label: string }) {
  const dots = useRef([
    new Animated.Value(0.35),
    new Animated.Value(0.35),
    new Animated.Value(0.35),
  ]).current;

  useEffect(() => {
    const loops = dots.map((dot, idx) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(idx * 160),
          Animated.timing(dot, { toValue: 1, duration: 360, useNativeDriver: true }),
          Animated.timing(dot, { toValue: 0.3, duration: 360, useNativeDriver: true }),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [dots]);

  return (
    <View style={[s.bubble, s.bubbleAi, { flexDirection: 'row', gap: 9, alignItems: 'center', alignSelf: 'flex-start' }]}>
      <View style={{ flexDirection: 'row', gap: 5, alignItems: 'center' }}>
        {dots.map((opacity, idx) => (
          <Animated.View
            key={idx}
            style={{
              width: 7,
              height: 7,
              borderRadius: 4,
              backgroundColor: theme.accent,
              opacity,
              transform: [{ scale: opacity.interpolate({ inputRange: [0.3, 1], outputRange: [0.78, 1.12] }) }],
            }}
          />
        ))}
      </View>
      <Text style={s.muted}>{label}</Text>
    </View>
  );
}

function AnimatedAssistantBubble({
  text,
  animate,
  theme,
  s,
  onDone,
}: {
  text: string;
  animate: boolean;
  theme: AppTheme;
  s: ReturnType<typeof makeStyles>;
  onDone?: () => void;
}) {
  const fade = useRef(new Animated.Value(animate ? 0 : 1)).current;
  const shift = useRef(new Animated.Value(animate ? 10 : 0)).current;
  const [shownLen, setShownLen] = useState(animate ? Math.min(22, text.length) : text.length);
  const doneRef = useRef(!animate);

  useEffect(() => {
    if (!animate) {
      setShownLen(text.length);
      doneRef.current = true;
      return;
    }
    Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }),
      Animated.spring(shift, { toValue: 0, damping: 18, stiffness: 220, useNativeDriver: true }),
    ]).start();

    const step = Math.max(22, Math.ceil(text.length / 38));
    const timer = setInterval(() => {
      setShownLen((prev) => {
        const next = Math.min(text.length, prev + step);
        if (next >= text.length) {
          clearInterval(timer);
          if (!doneRef.current) {
            doneRef.current = true;
            onDone?.();
          }
        }
        return next;
      });
    }, 28);
    return () => clearInterval(timer);
  }, [animate, text, fade, shift, onDone]);

  const finishNow = () => {
    if (shownLen < text.length) {
      setShownLen(text.length);
      if (!doneRef.current) {
        doneRef.current = true;
        onDone?.();
      }
    }
  };

  return (
    <Animated.View style={{ opacity: fade, transform: [{ translateY: shift }] }}>
      <Pressable onPress={finishNow} style={[s.bubble, s.bubbleAi, { maxWidth: '100%' }]}>
        {shownLen < text.length ? (
          <Text style={s.bubbleTxt}>{text.slice(0, shownLen)}…</Text>
        ) : (
          <AssistantRichBody text={text} theme={theme} s={s} />
        )}
      </Pressable>
    </Animated.View>
  );
}

function ActionProposalCard({
  action,
  status,
  canApply,
  theme,
  s,
  onApprove,
  onApproveDiary,
  onReject,
}: {
  action: AiAction;
  status: 'pending' | 'applied' | 'rejected';
  canApply: boolean;
  theme: AppTheme;
  s: ReturnType<typeof makeStyles>;
  onApprove: () => void;
  onApproveDiary?: () => void;
  onReject: () => void;
}) {
  const heading =
    action.type === 'create_workout_template'
      ? action.title
      : action.type === 'update_meal_plan'
        ? action.title
        : action.type === 'import_ai_meal_plan'
          ? action.title
          : action.type === 'log_food'
            ? action.name
            : `Rozpočet ${action.weeklyBudgetKc} Kč / týden`;

  const badge =
    action.type === 'create_workout_template'
      ? 'TRÉNINKOVÁ ŠABLONA'
      : action.type === 'update_meal_plan'
        ? 'ÚPRAVA JÍDELNÍČKU'
        : action.type === 'import_ai_meal_plan'
          ? 'IMPORT JÍDELNÍČKU Z AI'
          : action.type === 'log_food'
            ? 'ZÁPIS JÍDLA'
            : 'TÝDENNÍ ROZPOČET';

  return (
    <View
      style={[
        s.actionCard,
        status === 'applied' && { borderColor: theme.recoveryFresh + '88' },
        status === 'rejected' && { opacity: 0.55 },
      ]}
    >
      <View style={s.rowBetween}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <AppIcon name="sparkles" size={14} color={theme.accent} />
          <Text style={s.kicker}>{badge}</Text>
        </View>
        {status === 'applied' && (
          <View style={s.appliedPill}>
            <AppIcon name="check" size={12} color={theme.recoveryFresh} strokeWidth={2.6} />
            <Text style={{ color: theme.recoveryFresh, fontSize: 10.5, fontWeight: '900' }}>
              Uloženo
            </Text>
          </View>
        )}
        {status === 'rejected' && (
          <Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: '800' }}>Zamítnuto</Text>
        )}
      </View>

      <Text style={s.actionTitle}>{heading}</Text>

      {action.type === 'create_workout_template' && (
        <View style={{ gap: 3 }}>
          {action.moves.map((mv, i) => (
            <Text key={mv + i} style={s.actionDetail}>
              {i + 1}. {mv}
            </Text>
          ))}
          {action.note ? <Text style={s.muted}>{action.note}</Text> : null}
        </View>
      )}

      {action.type === 'update_meal_plan' && (
        <View style={{ gap: 4 }}>
          {action.slots.map((sl, i) => {
            const rec = RECIPE_MAP.get(sl.recipeId);
            return (
              <Text key={`${sl.offset}-${sl.slot}-${i}`} style={s.actionDetail}>
                • {SLOT_LABEL[sl.slot]}: {rec?.name ?? sl.recipeId} ({sl.mult}×)
              </Text>
            );
          })}
          {action.note ? <Text style={s.muted}>{action.note}</Text> : null}
        </View>
      )}

      {action.type === 'import_ai_meal_plan' && (
        <View style={{ gap: 4 }}>
          {action.courses.map((c, i) => {
            const rec = c.recipeId ? RECIPE_MAP.get(c.recipeId) : undefined;
            return (
              <View key={`${c.slot}-${i}`} style={{ gap: 1 }}>
                <Text style={s.actionDetail}>
                  • {SLOT_LABEL[c.slot]}: {rec ? rec.name : c.rawName}
                </Text>
                <Text style={[s.muted, { fontSize: 11 }]}>
                  {rec
                    ? `Spárováno s receptem (${c.mult}×)`
                    : c.kcal !== undefined
                      ? `Odhad z textu: ${c.kcal} kcal${c.protein !== undefined ? ` · B ${c.protein} g` : ''}`
                      : 'Bez přesného receptu · živiny zůstanou neznámé'}
                </Text>
              </View>
            );
          })}
          {action.note ? <Text style={s.muted}>{action.note}</Text> : null}
        </View>
      )}

      {action.type === 'log_food' && (
        <Text style={s.actionDetail}>
          Porce: {action.qty} {action.unit}
          {action.kcal !== undefined ? ` · ${action.kcal} kcal/100` : ''}
          {action.protein !== undefined ? ` · B ${action.protein} g` : ''}
        </Text>
      )}

      {action.type === 'set_weekly_budget' && action.note ? (
        <Text style={s.muted}>{action.note}</Text>
      ) : null}

      {status === 'pending' && canApply && action.type === 'import_ai_meal_plan' ? (
        <View style={{ gap: 7, marginTop: 4 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable style={[s.primaryBtn, { flex: 1, minHeight: 42 }]} onPress={onApprove}>
              <Text style={[s.primaryTxt, { fontSize: 12.5 }]}>Do týdenního plánu</Text>
            </Pressable>
            <Pressable style={[s.secBtn, { flex: 1, minHeight: 42, borderColor: theme.accentBorder }]} onPress={onApproveDiary}>
              <Text style={[s.secTxt, { color: theme.accent, fontSize: 12.5 }]}>Zapsat do deníku</Text>
            </Pressable>
          </View>
          <Pressable style={[s.secBtn, { minHeight: 36 }]} onPress={onReject}>
            <Text style={[s.secTxt, { color: theme.textMuted }]}>Zamítnout</Text>
          </Pressable>
        </View>
      ) : status === 'pending' && canApply ? (
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
          <Pressable style={[s.secBtn, { flex: 0.85 }]} onPress={onReject}>
            <Text style={s.secTxt}>Zamítnout</Text>
          </Pressable>
          <Pressable style={[s.primaryBtn, { flex: 1.45, minHeight: 42 }]} onPress={onApprove}>
            <Text style={[s.primaryTxt, { fontSize: 13.5 }]}>Schválit a uložit</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

export default function AiAssistantModal({
  entries,
  all,
  day,
  recovery,
  initialTab = 'chat',
  save,
  onClose,
}: {
  entries: readonly Entry[];
  all: readonly Entry[];
  day: string;
  recovery: RecoveryReport;
  initialTab?: 'chat' | 'config';
  save?: (draft: Draft) => Promise<unknown>;
  onClose: () => void;
}): React.ReactElement {
  const { theme, profile, diet, targets } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const blurRef = useRef<View | null>(null);

  const [tab, setTab] = useState<'chat' | 'config'>(initialTab);
  const [config, setConfig] = useState<AiAssistantConfig>(DEFAULT_AI_CONFIG);
  const [apiKey, setApiKey] = useState('');
  const [keyCleanedNote, setKeyCleanedNote] = useState('');
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [latestAnimatedId, setLatestAnimatedId] = useState<string | null>(null);
  const [actionStates, setActionStates] = useState<Record<string, 'pending' | 'applied' | 'rejected'>>({});
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [lastFailed, setLastFailed] = useState<{ prompt: string; msg: string } | null>(null);
  const scrollRef = useRef<ScrollView | null>(null);

  const stock = useMemo(() => parseStock(all), [all]);

  useEffect(() => {
    void loadAiConfig().then(async (cfg) => {
      setConfig(cfg);
      setApiKey(await loadAiApiKey(cfg.provider));
    });
  }, []);

  const switchProvider = async (provider: AiProvider) => {
    const nextModel = AI_MODELS[provider][0].id;
    setConfig((c) => ({ ...c, provider, model: nextModel }));
    setTestResult(null);
    setKeyCleanedNote('');
    setApiKey(await loadAiApiKey(provider));
  };

  const handleApiKeyChange = (raw: string) => {
    setTestResult(null);
    if (!raw.trim()) {
      setApiKey('');
      setKeyCleanedNote('');
      return;
    }
    const extracted = extractApiKey(raw);
    setApiKey(extracted.key);
    if (extracted.detectedModel && config.provider === 'gemini') {
      const m = extracted.detectedModel;
      setConfig((c) => ({ ...c, model: m }));
      setKeyCleanedNote(`Klíč automaticky vyčištěn z příkazu · model ${m}`);
    } else if (extracted.cleanedFromSnippet) {
      setKeyCleanedNote('Klíč automaticky vyčištěn z příkazu.');
    } else {
      setKeyCleanedNote('');
    }
  };

  const handleSaveConfig = async () => {
    try {
      const cleanKey = extractApiKey(apiKey).key;
      await saveAiConfig(config);
      await saveAiApiKey(config.provider, cleanKey);
      setApiKey(cleanKey);
      appAlert(
        'Uloženo',
        `${PROVIDER_META[config.provider].name} (${config.provider === 'local' ? 'zdarma bez klíče' : config.model}) je připraven.`,
      );
      setTab('chat');
    } catch {
      appAlert('Chyba', 'Nastavení AI se nepodařilo uložit.');
    }
  };

  const handleTestConnection = async () => {
    if (testing) return;
    setTesting(true);
    setTestResult(null);
    try {
      const cleanKey = extractApiKey(apiKey).key;
      const res = await testAiConnection(config.provider, config.model, cleanKey);
      setTestResult({ ok: res.ok, msg: res.message });
      if (res.ok) {
        const updated = res.resolvedModel ? { ...config, model: res.resolvedModel } : config;
        setConfig(updated);
        setApiKey(cleanKey);
        await saveAiConfig(updated);
        await saveAiApiKey(updated.provider, cleanKey);
      } else if (res.resolvedModel) {
        const updated = { ...config, model: res.resolvedModel };
        setConfig(updated);
        await saveAiConfig(updated);
      }
    } finally {
      setTesting(false);
    }
  };

  const applyMealPlanToDiary = async (actionKey: string, action: Extract<AiAction, { type: 'import_ai_meal_plan' }>) => {
    if (!save) {
      appAlert('Nelze uložit', 'Tato obrazovka nemá aktivní zápis do deníku.');
      return;
    }
    try {
      for (const c of action.courses) {
        const rec = c.recipeId ? RECIPE_MAP.get(c.recipeId) : undefined;
        if (rec) {
          const mult = c.mult || 1;
          const m = calcRecipeMetrics(rec, mult, {});
          await save({
            kind: 'food',
            name: `${SLOT_LABEL[c.slot]}: ${rec.name}`,
            qty: Math.max(1, Math.round(m.grams)),
            unit: 'g',
            kcal: Math.round(m.per100.kcal),
            protein: Math.round(m.per100.p * 10) / 10,
            carbs: Math.round(m.per100.c * 10) / 10,
            fat: Math.round(m.per100.f * 10) / 10,
            calcium: m.per100.ca !== undefined ? Math.round(m.per100.ca) : undefined,
            cost: m.costH !== null ? m.costH : undefined,
            image: rec.image,
            source: 'AI Asistent · recept',
          });
        } else {
          // Unknown macros remain undefined — never invent 0
          await save({
            kind: 'food',
            name: `${SLOT_LABEL[c.slot]}: ${c.rawName}`,
            qty: 100,
            unit: 'g',
            kcal: c.kcal,
            protein: c.protein,
            carbs: c.carbs,
            fat: c.fat,
            source: 'AI Asistent',
          });
        }
      }
      setActionStates((prev) => ({ ...prev, [actionKey]: 'applied' }));
      appAlert('Zapsáno do deníku', `Uloženo ${action.courses.length} chodů do dnešního dne.`);
    } catch {
      appAlert('Chyba', 'Jídla se nepodařilo zapsat do deníku.');
    }
  };

  const applyAiAction = async (actionKey: string, action: AiAction) => {
    if (!save) {
      appAlert('Nelze uložit', 'Tato obrazovka nemá aktivní zápis do deníku.');
      return;
    }
    try {
      if (action.type === 'create_workout_template') {
        await save({
          kind: 'template',
          name: action.title,
          moves: action.moves,
        });
      } else if (action.type === 'log_food') {
        await save({
          kind: 'food',
          name: action.name,
          qty: action.qty,
          unit: action.unit,
          kcal: action.kcal,
          protein: action.protein,
          carbs: action.carbs,
          fat: action.fat,
          calcium: action.calcium,
          cost: action.costKc !== undefined ? Math.round(action.costKc * 100) : undefined,
          source: 'AI Asistent',
        });
      } else if (
        action.type === 'update_meal_plan' ||
        action.type === 'import_ai_meal_plan' ||
        action.type === 'set_weekly_budget'
      ) {
        const existing = all.find((e) => e.kind === 'planner' && e.name === 'Spíž v1');
        let parsed: Record<string, unknown> = { stock: {}, choices: {}, cooked: {}, liked: {}, passed: [] };
        if (existing?.settings) {
          try {
            const obj = JSON.parse(existing.settings) as Record<string, unknown>;
            if (obj && typeof obj === 'object') parsed = { ...parsed, ...obj };
          } catch {
            // keep default empty state
          }
        }
        const nextChoices = {
          ...((parsed.choices && typeof parsed.choices === 'object' ? parsed.choices : {}) as Record<string, { recipeId: string; mult: number }>),
        };
        if (action.type === 'update_meal_plan') {
          for (const sl of action.slots) {
            const targetDay = shiftDay(day, sl.offset);
            nextChoices[`${targetDay}:${sl.slot}`] = { recipeId: sl.recipeId, mult: sl.mult };
          }
          parsed.choices = nextChoices;
        } else if (action.type === 'import_ai_meal_plan') {
          let appliedCount = 0;
          for (const c of action.courses) {
            const recId =
              c.recipeId ??
              RECIPES.find((r) =>
                c.slot === 'b' || c.slot === 's'
                  ? r.tags.includes('snídaně') || r.category === 'dairy' || r.category === 'fruit' || r.category === 'eggs'
                  : r.category === 'beef' || r.category === 'poultry' || r.category === 'fish',
              )?.id;
            if (recId) {
              nextChoices[`${day}:${c.slot}`] = { recipeId: recId, mult: c.mult || 1 };
              appliedCount += 1;
            }
          }
          if (appliedCount === 0) {
            appAlert('Žádný recept', 'Nepodařilo se spárovat recepty — použij raději „Zapsat do deníku“.');
            return;
          }
          parsed.choices = nextChoices;
        } else {
          parsed.weeklyBudgetKc = action.weeklyBudgetKc;
        }
        await save({
          id: existing?.id,
          kind: 'planner',
          name: 'Spíž v1',
          settings: JSON.stringify(parsed),
        });
      }
      setActionStates((prev) => ({ ...prev, [actionKey]: 'applied' }));
      appAlert('Uloženo do aplikace', 'Návrh byl bezpečně uložen do lokálního deníku.');
    } catch {
      appAlert('Chyba', 'Návrh se nepodařilo uložit do deníku.');
    }
  };

  const systemPrompt = useMemo(
    () => buildAiSystemPrompt(profile, diet, targets, config.customInstructions),
    [profile, diet, targets, config.customInstructions],
  );
  const contextBlock = useMemo(
    () => buildAiDailyContext(entries, all, day, recovery, config.shareContext),
    [entries, all, day, recovery, config.shareContext],
  );

  const openFreeChatGptWeb = async (q?: string) => {
    const prompt = buildExternalAiPrompt(
      systemPrompt,
      contextBlock,
      q?.trim() || 'Zhodnoť prosím můj dnešní den a poraď konkrétní další krok.',
    );
    const url = buildFreeChatGptWebUrl(prompt);
    await Linking.openURL(url).catch(() =>
      Share.share({ title: 'Kontext pro AI kouče (Forma)', message: prompt }).catch(() => {}),
    );
  };

  const shareToExternalAi = async (q?: string) => {
    const prompt = buildExternalAiPrompt(
      systemPrompt,
      contextBlock,
      q?.trim() || 'Zhodnoť prosím můj dnešní den a poraď konkrétní další krok.',
    );
    await Share.share({ title: 'Kontext pro AI kouče (Forma)', message: prompt }).catch(() => {});
  };

  const replyWithLocalCoach = (question: string) => {
    setBusy(true);
    setTimeout(() => {
      const reply = answerLocally({
        question,
        entries,
        all,
        day,
        profile,
        diet,
        targets,
        recovery,
        recipes: RECIPES,
        stock,
        ingredients: INGS,
        exercises,
        muscleLabels: muscles,
      });
      const id = `a-${Date.now()}`;
      setLatestAnimatedId(id);
      setMessages((prev) => [...prev, { id, role: 'assistant', text: reply }]);
      setBusy(false);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    }, 360);
  };

  const sendPrompt = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || busy) return;

    Keyboard.dismiss();
    setLastFailed(null);
    const userMsg: ChatTurn = { id: `u-${Date.now()}`, role: 'user', text };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 40);

    if (config.provider === 'local' || !apiKey.trim()) {
      replyWithLocalCoach(text);
      return;
    }

    setBusy(true);
    try {
      const res = await sendAiMessage({
        config,
        apiKey,
        systemPrompt,
        contextBlock,
        messages: nextHistory,
      });
      if (res.resolvedModel) {
        const updated = { ...config, model: res.resolvedModel };
        setConfig(updated);
        void saveAiConfig(updated);
      }
      const id = `a-${Date.now()}`;
      setLatestAnimatedId(id);
      setMessages((prev) => [...prev, { id, role: 'assistant', text: res.reply }]);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Nepodařilo se získat odpověď.';
      setLastFailed({ prompt: text, msg });
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    } finally {
      setBusy(false);
    }
  };

  const activeMeta = PROVIDER_META[config.provider];

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <BlurTargetProvider value={blurRef}>
        <SafeAreaView style={s.root} edges={['top', 'bottom']}>
          <BlurTargetView ref={blurRef} style={StyleSheet.absoluteFill} pointerEvents="none">
            <ThemeBackdrop />
          </BlurTargetView>

          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
            <View style={s.header}>
              <Pressable onPress={onClose} style={s.backBtn} hitSlop={8}>
                <AppIcon name="chevronLeft" size={20} color={theme.accent} />
                <Text style={s.backTxt}>Zpět</Text>
              </Pressable>
              <View style={{ alignItems: 'center' }}>
                <Text style={s.title}>AI Asistent</Text>
                <Text style={{ color: theme.recoveryFresh, fontSize: 10.5, fontWeight: '800' }}>
                  {activeMeta.name} · {config.provider === 'local' ? 'Zdarma offline' : activeMeta.badge}
                </Text>
              </View>
              <Pressable onPress={() => void openFreeChatGptWeb(input)} style={s.webBtn} hitSlop={6}>
                <AppIcon name="externalLink" size={14} color={theme.accent} />
                <Text style={s.webBtnTxt}>Web</Text>
              </Pressable>
            </View>

            <View style={s.tabWrap}>
              <LiquidSegmentControl<'chat' | 'config'>
                items={[
                  { key: 'chat', label: 'Chat', icon: 'comment' },
                  { key: 'config', label: 'Nastavení AI', icon: 'sliders' },
                ]}
                activeKey={tab}
                onChange={setTab}
                compact
              />
            </View>

            {tab === 'chat' ? (
              <>
                <ScrollView
                  ref={scrollRef}
                  style={{ flex: 1 }}
                  contentContainerStyle={s.chatBody}
                  keyboardShouldPersistTaps="handled"
                >
                  <SurfaceCard style={s.freeBanner}>
                    <View style={s.freeBannerTop}>
                      <AppIcon name="sparkles" size={17} color={theme.accent} />
                      <Text style={s.freeBannerTitle} numberOfLines={1}>
                        {config.provider === 'local'
                          ? 'Zdarma bez limitu i bez klíče'
                          : `Aktivní: ${activeMeta.name}`}
                      </Text>
                    </View>
                    <Text style={s.muted}>
                      {config.provider === 'local'
                        ? 'Forma Kouč odpovídá okamžitě přímo z tvého deníku a umí navrhnout trénink i jídelníček ke schválení jedním klepnutím.'
                        : 'Odpovědi se automaticky formátují do přehledných karet. Návrhy do aplikace se uloží jen po tvém schválení.'}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Pressable style={[s.secBtn, { flex: 1 }]} onPress={() => void openFreeChatGptWeb(input)}>
                        <AppIcon name="globe" size={14} color={theme.text} />
                        <Text style={s.secTxt}>ChatGPT web</Text>
                      </Pressable>
                      <Pressable style={[s.secBtn, { flex: 1 }]} onPress={() => void shareToExternalAi(input)}>
                        <AppIcon name="share" size={14} color={theme.text} />
                        <Text style={s.secTxt}>Sdílet kontext</Text>
                      </Pressable>
                    </View>
                  </SurfaceCard>

                  {messages.length === 0 && (
                    <View style={{ gap: 7 }}>
                      <Text style={s.kicker}>RYCHLÉ DOTAZY</Text>
                      {QUICK_PROMPTS.map((q) => (
                        <SpringPressable key={q} style={s.promptChip} onPress={() => void sendPrompt(q)}>
                          <Text style={s.promptTxt}>{q}</Text>
                          <AppIcon name="chevronRight" size={14} color={theme.accent} />
                        </SpringPressable>
                      ))}
                    </View>
                  )}

                  {messages.map((m) => {
                    if (m.role === 'user') {
                      return (
                        <View key={m.id} style={[s.bubble, s.bubbleUser]}>
                          <Text style={[s.bubbleTxt, { color: theme.onAccent, fontWeight: '700' }]}>
                            {m.text}
                          </Text>
                        </View>
                      );
                    }

                    const extracted = extractAiActions(m.text, {
                      validRecipeIds: VALID_RECIPE_IDS,
                      knownExerciseNames: KNOWN_EXERCISE_NAMES,
                    });
                    const hasMealAction = extracted.actions.some(
                      (a) => a.type === 'update_meal_plan' || a.type === 'import_ai_meal_plan',
                    );
                    const fallbackMeal = hasMealAction
                      ? null
                      : extractFallbackMealPlanAction(extracted.cleanText, RECIPES);
                    const actions = fallbackMeal
                      ? [...extracted.actions, fallbackMeal]
                      : extracted.actions;
                    const cleanText = extracted.cleanText;

                    return (
                      <View key={m.id} style={{ gap: 8, maxWidth: '94%', alignSelf: 'flex-start' }}>
                        {Boolean(cleanText) && (
                          <AnimatedAssistantBubble
                            text={cleanText}
                            animate={m.id === latestAnimatedId}
                            theme={theme}
                            s={s}
                            onDone={() => {
                              setLatestAnimatedId((cur) => (cur === m.id ? null : cur));
                              scrollRef.current?.scrollToEnd({ animated: true });
                            }}
                          />
                        )}
                        {actions.map((action, aIdx) => {
                          const actionKey = `${m.id}-${aIdx}`;
                          const status = actionStates[actionKey] ?? 'pending';
                          return (
                            <ActionProposalCard
                              key={actionKey}
                              action={action}
                              status={status}
                              canApply={Boolean(save)}
                              theme={theme}
                              s={s}
                              onApprove={() => void applyAiAction(actionKey, action)}
                              onApproveDiary={
                                action.type === 'import_ai_meal_plan'
                                  ? () => void applyMealPlanToDiary(actionKey, action)
                                  : undefined
                              }
                              onReject={() => setActionStates((prev) => ({ ...prev, [actionKey]: 'rejected' }))}
                            />
                          );
                        })}
                      </View>
                    );
                  })}

                  {lastFailed && (
                    <View style={[s.actionCard, { borderColor: theme.dangerBorder, maxWidth: '96%', alignSelf: 'flex-start' }]}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <AppIcon name="alert" size={14} color={theme.danger} />
                        <Text style={[s.kicker, { color: theme.danger }]}>ODPOVĚĎ SE NEZDAŘILA</Text>
                      </View>
                      <Text style={s.actionDetail}>{lastFailed.msg}</Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 2 }}>
                        <Pressable
                          style={[s.primaryBtn, { minHeight: 38, paddingHorizontal: 12 }]}
                          onPress={() => {
                            const retryPrompt = lastFailed.prompt;
                            setLastFailed(null);
                            void sendPrompt(retryPrompt);
                          }}
                        >
                          <Text style={[s.primaryTxt, { fontSize: 12.5 }]}>Zkusit znovu</Text>
                        </Pressable>
                        <Pressable
                          style={[s.secBtn, { minHeight: 38 }]}
                          onPress={() => {
                            const retryPrompt = lastFailed.prompt;
                            setLastFailed(null);
                            const localCfg: AiAssistantConfig = {
                              ...config,
                              provider: 'local',
                              model: 'forma-coach-v1',
                            };
                            setConfig(localCfg);
                            void saveAiConfig(localCfg);
                            replyWithLocalCoach(retryPrompt);
                          }}
                        >
                          <Text style={s.secTxt}>Forma Kouč (Zdarma)</Text>
                        </Pressable>
                        <Pressable
                          style={[s.secBtn, { minHeight: 38 }]}
                          onPress={() => void openFreeChatGptWeb(lastFailed.prompt)}
                        >
                          <Text style={s.secTxt}>ChatGPT web</Text>
                        </Pressable>
                      </View>
                    </View>
                  )}

                  {busy && (
                    <TypingIndicator
                      theme={theme}
                      s={s}
                      label={config.provider === 'local' ? 'Forma Kouč píše…' : 'Přemýšlím…'}
                    />
                  )}
                </ScrollView>

                <View style={s.inputBar}>
                  <TextInput
                    value={input}
                    onChangeText={setInput}
                    placeholder="Zeptej se svého AI kouče…"
                    placeholderTextColor={theme.textDim}
                    style={s.chatInput}
                    multiline
                    onSubmitEditing={() => void sendPrompt(input)}
                  />
                  <Pressable
                    disabled={busy || !input.trim()}
                    onPress={() => void sendPrompt(input)}
                    style={[s.sendBtn, (!input.trim() || busy) && { opacity: 0.45 }]}
                  >
                    <AppIcon name="chevronRight" size={20} color={theme.onAccent} strokeWidth={2.6} />
                  </Pressable>
                </View>
              </>
            ) : (
              <ScrollView contentContainerStyle={s.cfgBody} keyboardShouldPersistTaps="handled">
                <SurfaceCard style={s.card}>
                  <Text style={s.kicker}>1. ZDARMA OKAMŽITĚ (DOPORUČENO)</Text>
                  {renderProviderRow('local')}

                  <Text style={[s.kicker, { marginTop: 6 }]}>2. CLOUD AI ZDARMA (BEZ KARTY)</Text>
                  {renderProviderRow('gemini')}
                  {renderProviderRow('groq')}
                  {renderProviderRow('openrouter')}

                  <Text style={[s.kicker, { marginTop: 6 }]}>3. PLACENÉ API</Text>
                  {renderProviderRow('openai')}
                </SurfaceCard>

                <SurfaceCard style={s.card}>
                  <Text style={s.kicker}>JAK TO FUNGUJE</Text>
                  <Text style={s.muted}>{activeMeta.guide}</Text>

                  {config.provider !== 'local' && (
                    <>
                      <Text style={[s.kicker, { marginTop: 4 }]}>MODEL</Text>
                      {AI_MODELS[config.provider].map((m) => {
                        const on = config.model === m.id;
                        return (
                          <Pressable
                            key={m.id}
                            onPress={() => {
                              setConfig((c) => ({ ...c, model: m.id }));
                              setTestResult(null);
                            }}
                            style={[s.modelRow, on && { borderColor: theme.accent, backgroundColor: theme.accentSoft }]}
                          >
                            <Text style={[s.modelTxt, on && { color: theme.accent }]}>{m.label}</Text>
                            {on && <AppIcon name="check" size={16} color={theme.accent} strokeWidth={2.6} />}
                          </Pressable>
                        );
                      })}

                      <View style={[s.rowBetween, { marginTop: 4 }]}>
                        <Text style={s.kicker}>API KLÍČ (JEN V TELEFONU)</Text>
                        {activeMeta.keyUrl && (
                          <Pressable onPress={() => void Linking.openURL(activeMeta.keyUrl!)}>
                            <Text style={{ color: theme.accent, fontSize: 12, fontWeight: '800' }}>
                              Získat klíč ›
                            </Text>
                          </Pressable>
                        )}
                      </View>
                      <TextInput
                        value={apiKey}
                        onChangeText={handleApiKeyChange}
                        secureTextEntry
                        autoCapitalize="none"
                        autoCorrect={false}
                        placeholder={activeMeta.keyPlaceholder ?? 'API klíč'}
                        placeholderTextColor={theme.textDim}
                        style={s.input}
                      />
                      {Boolean(keyCleanedNote) && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                          <AppIcon name="check" size={13} color={theme.recoveryFresh} strokeWidth={2.5} />
                          <Text style={{ color: theme.recoveryFresh, fontSize: 11.5, fontWeight: '800' }}>
                            {keyCleanedNote}
                          </Text>
                        </View>
                      )}
                      <Pressable
                        disabled={testing || !apiKey.trim()}
                        onPress={() => void handleTestConnection()}
                        style={[s.secBtn, (!apiKey.trim() || testing) && { opacity: 0.5 }]}
                      >
                        {testing ? (
                          <ActivityIndicator size="small" color={theme.accent} />
                        ) : (
                          <AppIcon name="zap" size={15} color={theme.accent} />
                        )}
                        <Text style={s.secTxt}>{testing ? 'Testuji…' : 'Otestovat připojení'}</Text>
                      </Pressable>
                      {testResult && (
                        <Text
                          style={{
                            color: testResult.ok ? theme.recoveryFresh : theme.danger,
                            fontSize: 12.5,
                            fontWeight: '700',
                          }}
                        >
                          {testResult.msg}
                        </Text>
                      )}
                    </>
                  )}
                </SurfaceCard>

                <SurfaceCard style={s.card}>
                  <Text style={s.kicker}>VLASTNÍ INSTRUKCE A CHOVÁNÍ</Text>
                  <TextInput
                    value={config.customInstructions}
                    onChangeText={(t) => setConfig((c) => ({ ...c, customInstructions: t }))}
                    multiline
                    placeholder="Např. Odpovídej stručně v bodech, buď přísný trenér…"
                    placeholderTextColor={theme.textDim}
                    style={[s.input, { minHeight: 80, textAlignVertical: 'top' }]}
                  />
                </SurfaceCard>

                <SurfaceCard style={s.card}>
                  <Text style={s.kicker}>SDÍLENÝ KONTEXT</Text>
                  {([
                    ['diet', 'Dietní styl a cíle'],
                    ['intake', 'Dnešní příjem a makra'],
                    ['workouts', 'Poslední tréninky'],
                    ['recovery', 'Regenerace svalů'],
                  ] as const).map(([key, label]) => (
                    <View key={key} style={s.rowBetween}>
                      <Text style={s.modelTxt}>{label}</Text>
                      <Switch
                        value={config.shareContext[key]}
                        onValueChange={(v) =>
                          setConfig((c) => ({ ...c, shareContext: { ...c.shareContext, [key]: v } }))
                        }
                        trackColor={{ false: theme.surface, true: theme.accentBorder }}
                        thumbColor={config.shareContext[key] ? theme.accent : theme.textMuted}
                      />
                    </View>
                  ))}
                </SurfaceCard>

                <Pressable style={s.primaryBtn} onPress={() => void handleSaveConfig()}>
                  <Text style={s.primaryTxt}>Uložit nastavení AI</Text>
                </Pressable>
              </ScrollView>
            )}
          </KeyboardAvoidingView>
        </SafeAreaView>
      </BlurTargetProvider>
    </Modal>
  );

  function renderProviderRow(id: AiProvider) {
    const meta = PROVIDER_META[id];
    const on = config.provider === id;
    const isFree = id !== 'openai';
    return (
      <Pressable
        key={id}
        onPress={() => void switchProvider(id)}
        style={[
          s.modelRow,
          on && { borderColor: theme.accent, backgroundColor: theme.accentSoft },
        ]}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[s.modelTxt, on && { color: theme.accent }]}>{meta.name}</Text>
          <Text
            style={{
              color: isFree ? theme.recoveryFresh : theme.warn,
              fontSize: 10.5,
              fontWeight: '800',
            }}
          >
            {meta.badge}
          </Text>
        </View>
        {on && <AppIcon name="check" size={16} color={theme.accent} strokeWidth={2.6} />}
      </Pressable>
    );
  }
}

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.bg },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.useBlur ? 'rgba(10,14,20,0.45)' : theme.bg,
    },
    backBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, minWidth: 64, minHeight: 38 },
    backTxt: { color: theme.accent, fontSize: 14, fontWeight: '700' },
    title: { color: theme.text, fontSize: 17, fontWeight: '900' },
    webBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: theme.modalCardBg,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 99,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    webBtnTxt: { color: theme.accent, fontSize: 12, fontWeight: '800' },
    tabWrap: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 4 },
    chatBody: { padding: 14, gap: 10, paddingBottom: 20 },
    freeBanner: {
      padding: 14,
      gap: 9,
    },
    freeBannerTop: { flexDirection: 'row', alignItems: 'center', gap: 7 },
    freeBannerTitle: { color: theme.text, fontSize: 14.5, fontWeight: '900', flex: 1 },
    kicker: { color: theme.accent, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.8 },
    promptChip: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: theme.card,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    promptTxt: { flex: 1, color: theme.text, fontSize: 13.5, fontWeight: '700' },
    bubble: { maxWidth: '88%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 11 },
    bubbleUser: { alignSelf: 'flex-end', backgroundColor: theme.accent },
    bubbleAi: {
      alignSelf: 'flex-start',
      backgroundColor: theme.useBlur ? 'rgba(18,24,34,0.86)' : theme.modalSurface,
      borderWidth: 1,
      borderColor: theme.border,
    },
    bubbleTxt: { color: theme.text, fontSize: 14, lineHeight: 20 },
    richHeading: { color: theme.accent, fontSize: 13.5, fontWeight: '900', marginTop: 2 },
    bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
    bulletDot: { fontSize: 14, fontWeight: '900', lineHeight: 20, minWidth: 12 },
    tableCard: {
      backgroundColor: theme.modalCardBg,
      borderRadius: 13,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
      padding: 10,
      gap: 5,
    },
    tableCardTitle: { color: theme.text, fontSize: 13.5, fontWeight: '900' },
    tablePairRow: { gap: 1, borderTopWidth: 0.6, borderTopColor: theme.borderSubtle, paddingTop: 4 },
    tablePairKey: { color: theme.textMuted, fontSize: 10.5, fontWeight: '800', letterSpacing: 0.4 },
    tablePairVal: { color: theme.text, fontSize: 12.5, lineHeight: 17 },
    actionCard: {
      backgroundColor: theme.useBlur ? 'rgba(16,22,32,0.92)' : theme.modalSurface,
      borderRadius: 18,
      borderWidth: 1.2,
      borderColor: theme.accentBorder,
      padding: 14,
      gap: 8,
    },
    actionTitle: { color: theme.text, fontSize: 15.5, fontWeight: '900' },
    actionDetail: { color: theme.text, fontSize: 13, lineHeight: 18 },
    appliedPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: theme.recoveryFresh + '22',
      borderRadius: 99,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    inputBar: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: 8,
      padding: 12,
      borderTopWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.useBlur ? 'rgba(12,16,24,0.88)' : theme.modalSurface,
    },
    chatInput: {
      flex: 1,
      maxHeight: 96,
      minHeight: 44,
      backgroundColor: theme.modalCardBg,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 14,
      paddingVertical: 10,
      color: theme.text,
      fontSize: 14,
    },
    sendBtn: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: theme.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cfgBody: { padding: 14, gap: 12, paddingBottom: 34 },
    card: {
      padding: 14,
      gap: 9,
    },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    modelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 12,
      paddingVertical: 11,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.modalCardBg,
    },
    modelTxt: { color: theme.text, fontSize: 13.5, fontWeight: '800' },
    input: {
      backgroundColor: theme.modalCardBg,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: theme.text,
      fontSize: 14,
    },
    muted: { color: theme.textMuted, fontSize: 12, lineHeight: 17 },
    primaryBtn: {
      minHeight: 48,
      borderRadius: 14,
      backgroundColor: theme.accent,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 16,
    },
    primaryTxt: { color: theme.onAccent, fontSize: 14.5, fontWeight: '900' },
    secBtn: {
      flexDirection: 'row',
      gap: 6,
      minHeight: 42,
      borderRadius: 12,
      backgroundColor: theme.modalCardBg,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 12,
    },
    secTxt: { color: theme.text, fontSize: 12.5, fontWeight: '800' },
  });
