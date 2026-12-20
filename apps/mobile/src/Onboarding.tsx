import { appAlert } from './DialogContext';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Draft, Entry } from '@forma/domain';
import { generateWeeklyMealPlan, generateWorkoutSplit } from '@forma/domain/autoPlanner';
import { isValidCloudHandle, normalizeCloudHandle } from '@forma/domain/cloudMedia';
import { DIET_IDS, DIETS, type DietId } from '@forma/domain/diets';
import {
  computeDailyTargets,
  deriveAgeGroup,
  type BiologicalSex,
  type EquipmentAccess,
  type ExclusionFlag,
  type ExperienceLevel,
  type PrimaryGoal,
  type UserProfileConfig,
} from '@forma/domain/onboarding';
import {
  calcPantryMatch,
  calcRecipeMetrics,
  INGS,
  RECIPES,
  recipeDietFitScore,
  recipeMatchesExclusions,
  type IngId,
} from '@forma/domain/recipes';
import { useApp } from './AppContext';
import {
  ensureOwnProfileSynced,
  getCloudEnvHint,
  getGoogleOAuthUrl,
  isCloudConfigured,
  signInWithEmail,
  signUpWithEmail,
} from './cloud';
import { exercises, muscles } from './exercises';
import { AppIcon, type IconName } from './icons';
import type { AppTheme } from './theme';

const TOTAL_STEPS = 12;

const STEP_META: readonly { icon: IconName; kicker: string; title: string; colorKey: 'accent' | 'foodAccent' | 'recipeAccent' | 'gymAccent' | 'growthAccent' }[] = [
  { icon: 'shield', kicker: 'VÍTEJ VE FORMĚ', title: 'Přihlášení a soukromí', colorKey: 'accent' },
  { icon: 'user', kicker: 'TVŮJ PROFIL', title: 'Jak ti máme říkat?', colorKey: 'accent' },
  { icon: 'calendar', kicker: 'VĚK A FYZIOLOGIE', title: 'Kolik je ti let?', colorKey: 'growthAccent' },
  { icon: 'scale', kicker: 'ZÁKLADNÍ MÍRY', title: 'Výška, váha a spánek', colorKey: 'growthAccent' },
  { icon: 'trophy', kicker: 'HLAVNÍ SMĚR', title: 'Čeho chceš dosáhnout?', colorKey: 'gymAccent' },
  { icon: 'utensils', kicker: 'STYL STRAVOVÁNÍ', title: 'Vyber svůj dietní režim', colorKey: 'foodAccent' },
  { icon: 'sliders', kicker: 'OMEZENÍ A ČAS', title: 'Kuchyně a intolerance', colorKey: 'recipeAccent' },
  { icon: 'heart', kicker: 'TVOJE CHUTĚ', title: 'Oblíbené suroviny', colorKey: 'foodAccent' },
  { icon: 'dumbbell', kicker: 'TRÉNINKOVÝ RYTMUS', title: 'Zkušenosti a frekvence', colorKey: 'gymAccent' },
  { icon: 'zap', kicker: 'VYBAVENÍ A PARTIE', title: 'Kde cvičíš a co řešíš?', colorKey: 'gymAccent' },
  { icon: 'eye', kicker: 'PŘIZPŮSOBENÍ APLIKACE', title: 'Které kategorie chceš vidět?', colorKey: 'accent' },
  { icon: 'sparkles', kicker: 'VŠE PŘIPRAVENO', title: 'Tvůj osobní plán', colorKey: 'accent' },
];

const GOALS: readonly { id: PrimaryGoal; icon: IconName; title: string; sub: string; minorSub?: string }[] = [
  { id: 'strength_hypertrophy', icon: 'dumbbell', title: 'Síla a svaly', sub: 'Progresivní trénink, bílkoviny a regenerace' },
  { id: 'posture_mobility', icon: 'ruler', title: 'Držení těla a mobilita', sub: 'Dekomprese páteře, silná záda a spánek' },
  { id: 'nutrition_energy', icon: 'flame', title: 'Energie a mikroživiny', sub: 'Celistvé potraviny, minerály a stabilní výkon' },
  {
    id: 'recomposition',
    icon: 'trendUp',
    title: 'Čistá rekompozice',
    sub: 'Udržení síly a optimalizace tělesného složení',
    minorSub: 'Výkon a vyvážená výživa bez deficitu',
  },
];

const DIET_ICONS: Record<DietId, IconName> = {
  primal: 'flame',
  ray_peat: 'sun',
  carnivore: 'protein',
  mediterranean: 'heart',
  athletic: 'zap',
  low_carb: 'fat',
  flexible: 'sparkles',
};

const EXCLUSIONS: readonly { id: ExclusionFlag; icon: IconName; label: string }[] = [
  { id: 'avoid_seed_oils', icon: 'shield', label: 'Rostlinné oleje' },
  { id: 'no_dairy', icon: 'calcium', label: 'Mléčné výrobky' },
  { id: 'no_fish', icon: 'alert', label: 'Ryby' },
  { id: 'no_organ', icon: 'alert', label: 'Játra a vnitřnosti' },
  { id: 'no_pork', icon: 'alert', label: 'Vepřové maso' },
];

const TOP_INGS: readonly { id: IngId; label: string }[] = [
  { id: 'beef_steak', label: 'Hovězí steak' },
  { id: 'beef_ground', label: 'Mleté hovězí' },
  { id: 'eggs', label: 'Vejce' },
  { id: 'salmon', label: 'Losos' },
  { id: 'chicken_thigh', label: 'Kuřecí stehna' },
  { id: 'tvaroh', label: 'Tvaroh' },
  { id: 'yogurt', label: 'Řecký jogurt' },
  { id: 'cheese', label: 'Tvrdý sýr' },
  { id: 'milk', label: 'Mléko' },
  { id: 'butter', label: 'Máslo' },
  { id: 'banana', label: 'Banán' },
  { id: 'berries', label: 'Borůvky' },
];

const PRIORITY_MUSCLES = [
  'upperBack',
  'lats',
  'chest',
  'delts',
  'quads',
  'hamstrings',
  'glutes',
  'abs',
  'biceps',
  'triceps',
] as const;

export default function Onboarding({
  all,
  day,
  save,
  onDone,
  canDismiss = false,
}: {
  all: readonly Entry[];
  day: string;
  save: (draft: Draft) => Promise<Entry>;
  onDone: () => void;
  canDismiss?: boolean;
}) {
  const { theme, prefs, updatePrefs, profile, updateProfile, cloudSession, reloadCloudSession } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);

  const [step, setStep] = useState(1);
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [authMode, setAuthMode] = useState<'register' | 'login'>('register');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authMsg, setAuthMsg] = useState('');

  const [draft, setDraft] = useState<UserProfileConfig>(() => ({ ...profile }));
  const [visDraft, setVisDraft] = useState(() => ({
    foodTab: prefs.visibility.foodTab,
    gymTab: prefs.visibility.gymTab,
    progressTab: prefs.visibility.progressTab,
    growthTab: prefs.visibility.growthTab,
  }));
  const [ageText, setAgeText] = useState(profile.ageYears ? String(profile.ageYears) : '');
  const [heightText, setHeightText] = useState(profile.heightCm ? String(profile.heightCm) : '');
  const [weightText, setWeightText] = useState(profile.weightKg ? String(profile.weightKg) : '');
  const [budgetText, setBudgetText] = useState(profile.dailyBudgetKc ? String(profile.dailyBudgetKc) : '');
  const [saving, setSaving] = useState(false);

  const cloudReady = isCloudConfigured();

  const parsedAge = (() => {
    const n = parseInt(ageText.replace(/[^0-9]/g, ''), 10);
    return Number.isFinite(n) && n >= 10 && n <= 99 ? n : undefined;
  })();
  const parsedHeight = (() => {
    const n = Number(heightText.replace(',', '.').trim());
    return Number.isFinite(n) && n >= 100 && n <= 240 ? Math.round(n * 10) / 10 : undefined;
  })();
  const parsedWeight = (() => {
    const n = Number(weightText.replace(',', '.').trim());
    return Number.isFinite(n) && n >= 25 && n <= 250 ? Math.round(n * 10) / 10 : undefined;
  })();
  const parsedBudget = (() => {
    const n = Number(budgetText.replace(',', '.').trim());
    return Number.isFinite(n) && n >= 50 && n <= 2000 ? Math.round(n) : undefined;
  })();

  const effectiveProfile: UserProfileConfig = useMemo(
    () => ({
      ...draft,
      ageYears: parsedAge,
      ageGroup: deriveAgeGroup(parsedAge, draft.ageGroup),
      heightCm: parsedHeight,
      weightKg: parsedWeight,
      dailyBudgetKc: parsedBudget,
    }),
    [draft, parsedAge, parsedHeight, parsedWeight, parsedBudget],
  );

  const targets = useMemo(() => computeDailyTargets(effectiveProfile), [effectiveProfile]);
  const previewSplit = useMemo(() => generateWorkoutSplit(effectiveProfile, exercises), [effectiveProfile]);
  const selectedDiet = DIETS[effectiveProfile.dietId];
  const meta = STEP_META[step - 1] ?? STEP_META[0];
  const stepAccent = theme[meta.colorKey];

  // Strict per-step validation so user must actually fill required data
  const stepValidation = useMemo((): { ok: boolean; hint?: string } => {
    if (step === 2) {
      if (draft.displayName.trim().length < 2) {
        return { ok: false, hint: 'Zadej své jméno nebo přezdívku (min. 2 znaky).' };
      }
      const typedHandle = draft.handle.trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_]/g, '');
      if (typedHandle.length > 0 && !isValidCloudHandle(typedHandle)) {
        return { ok: false, hint: 'Veřejný @handle musí mít 3–24 znaků (a-z, 0-9, _).' };
      }
    }
    if (step === 3) {
      if (parsedAge === undefined) {
        return { ok: false, hint: 'Zadej svůj věk (10 až 99 let) — podle věku upravujeme výpočty.' };
      }
    }
    if (step === 4) {
      if (parsedHeight === undefined || parsedWeight === undefined) {
        return { ok: false, hint: 'Zadej výšku (100–240 cm) a váhu (25–250 kg) pro přesné cíle.' };
      }
    }
    return { ok: true };
  }, [step, draft.displayName, parsedAge, parsedHeight, parsedWeight]);

  const bumpAge = (delta: number) => {
    const base = parsedAge ?? 18;
    const next = Math.max(10, Math.min(99, base + delta));
    setAgeText(String(next));
  };

  const handleEmailAuth = async () => {
    if (!cloudReady) {
      setAuthMsg(`Cloud Supabase EU není připojen (${getCloudEnvHint()}).`);
      return;
    }
    setAuthBusy(true);
    setAuthMsg('');
    try {
      if (authMode === 'register') {
        const res = await signUpWithEmail(email, password);
        await reloadCloudSession();
        if (res.needsEmailConfirmation) {
          setAuthMsg('Účet vytvořen. Potvrď odkaz v e-mailu a pokračuj do dotazníku.');
        } else {
          setStep(2);
        }
      } else {
        await signInWithEmail(email, password);
        await reloadCloudSession();
        setStep(2);
      }
    } catch (e) {
      setAuthMsg(e instanceof Error ? e.message : 'Přihlášení se nezdařilo.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleAuth = async () => {
    if (!cloudReady) {
      appAlert('Cloud není připojen', `Nastav ${getCloudEnvHint()} pro přihlášení přes Google.`);
      return;
    }
    try {
      await Linking.openURL(getGoogleOAuthUrl());
    } catch {
      appAlert('Nelze otevřít prohlížeč', 'Zkontroluj připojení nebo zkus e-mail.');
    }
  };

  const toggleExclusion = (flag: ExclusionFlag) => {
    setDraft((prev) => ({
      ...prev,
      exclusions: prev.exclusions.includes(flag)
        ? prev.exclusions.filter((x) => x !== flag)
        : [...prev.exclusions, flag],
    }));
  };

  const toggleFavIng = (id: IngId) => {
    setDraft((prev) => ({
      ...prev,
      favoriteIngIds: prev.favoriteIngIds.includes(id)
        ? prev.favoriteIngIds.filter((x) => x !== id)
        : [...prev.favoriteIngIds, id].slice(0, 8),
    }));
  };

  const toggleMuscle = (m: string) => {
    setDraft((prev) => ({
      ...prev,
      priorityMuscles: prev.priorityMuscles.includes(m)
        ? prev.priorityMuscles.filter((x) => x !== m)
        : [...prev.priorityMuscles, m],
    }));
  };

  const finishOnboarding = async (generatePlans: boolean) => {
    if (saving) return;
    setSaving(true);
    try {
      const finalProfile: UserProfileConfig = {
        ...effectiveProfile,
        completed: true,
        completedAt: Date.now(),
      };
      await updateProfile(finalProfile);
      await updatePrefs((p) => ({
        ...p,
        visibility: { ...p.visibility, ...visDraft },
      }));

      const cleanHandle = normalizeCloudHandle(
        finalProfile.handle,
        finalProfile.displayName || cloudSession?.email,
      );
      const existingPub = all.find((e) => e.kind === 'planner' && e.name === 'Profil v1');
      let preservedPub: Record<string, unknown> = {};
      if (existingPub?.settings) {
        try {
          const parsed = JSON.parse(existingPub.settings);
          if (parsed && typeof parsed === 'object') preservedPub = parsed as Record<string, unknown>;
        } catch {
          // ignore invalid json
        }
      }
      const pubBio = `${DIETS[finalProfile.dietId].shortName.cs} · ${finalProfile.trainingDaysPerWeek}× týdně`;
      const pubStyle = typeof preservedPub.avatarStyle === 'string' ? preservedPub.avatarStyle : 'ice';
      await save({
        id: existingPub?.id,
        kind: 'planner',
        name: 'Profil v1',
        settings: JSON.stringify({
          ...preservedPub,
          handle: cleanHandle,
          displayName: finalProfile.displayName || 'Můj profil',
          bio: pubBio,
          avatarStyle: pubStyle,
        }),
      });
      if (isCloudConfigured() && cloudSession) {
        await ensureOwnProfileSynced({
          handle: cleanHandle,
          display_name: finalProfile.displayName || 'Můj profil',
          bio: pubBio,
          avatar_style: pubStyle,
          level: 1,
          rarity_summary: {},
        }).catch(() => {
          // Auto-sync in AppContext will retry once online
        });
      }

      if (finalProfile.weightKg && !all.some((e) => e.kind === 'mass' && e.day === day)) {
        await save({ kind: 'mass', name: 'Hmotnost', value: finalProfile.weightKg });
      }
      if (finalProfile.heightCm && !all.some((e) => e.kind === 'height' && e.day === day)) {
        await save({ kind: 'height', name: 'Výška', value: finalProfile.heightCm, period: 'am' });
      }

      if (generatePlans) {
        const existingSpiz = all.find((e) => e.kind === 'planner' && e.name === 'Spíž v1');
        let existingStock: Partial<Record<IngId, number>> = {};
        let existingCooked: Record<string, string> = {};
        if (existingSpiz?.settings) {
          try {
            const parsed = JSON.parse(existingSpiz.settings) as {
              stock?: Partial<Record<IngId, number>>;
              cooked?: Record<string, string>;
            };
            if (parsed.stock) existingStock = parsed.stock;
            if (parsed.cooked) existingCooked = parsed.cooked;
          } catch {
            // ignore
          }
        }
        const generatedWeek = generateWeeklyMealPlan(
          finalProfile,
          targets,
          RECIPES,
          existingStock,
          day,
          {},
          {
            calcMetrics: calcRecipeMetrics,
            calcPantry: calcPantryMatch,
            calcDietFit: recipeDietFitScore,
            matchesExclusions: recipeMatchesExclusions,
          },
        );
        await save({
          id: existingSpiz?.id,
          kind: 'planner',
          name: 'Spíž v1',
          settings: JSON.stringify({
            stock: existingStock,
            cooked: existingCooked,
            choices: generatedWeek.choices,
          }),
        });

        const existingTplNames = new Set(
          all.filter((e) => e.kind === 'template').map((e) => e.name.toLowerCase()),
        );
        for (const tpl of previewSplit) {
          if (!existingTplNames.has(tpl.name.toLowerCase())) {
            await save({ kind: 'template', name: tpl.name, moves: tpl.moves });
          }
        }
      }

      onDone();
    } catch {
      appAlert('Chyba uložení', 'Nastavení se nepodařilo uložit do deníku.');
    } finally {
      setSaving(false);
    }
  };

  const handleBackRequest = () => {
    if (step > 1) {
      setStep((n) => n - 1);
      return;
    }
    if (canDismiss) onDone();
  };

  return (
    <Modal visible animationType="slide" onRequestClose={handleBackRequest}>
      <SafeAreaView style={s.root} edges={['top', 'bottom']}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={s.topBar}>
            <View style={s.rowGap}>
              <Text style={s.logo}>F O R M A</Text>
              <View style={s.stepPill}>
                <Text style={s.stepPillTxt}>{step} / {TOTAL_STEPS}</Text>
              </View>
            </View>
            {canDismiss ? (
              <Pressable onPress={onDone} style={s.closeBtn} hitSlop={8}>
                <AppIcon name="close" size={18} color={theme.textMuted} />
              </Pressable>
            ) : (
              <View style={s.lockBadge}>
                <AppIcon name="lock" size={12} color={theme.textDim} />
                <Text style={s.lockTxt}>Úvodní nastavení</Text>
              </View>
            )}
          </View>

          <View style={s.segBar}>
            {Array.from({ length: TOTAL_STEPS }, (_, idx) => {
              const done = idx + 1 <= step;
              return (
                <View
                  key={idx}
                  style={[
                    s.segItem,
                    { backgroundColor: done ? stepAccent : theme.surface },
                  ]}
                />
              );
            })}
          </View>

          <View style={s.stage}>
            <View style={s.headerBlock}>
              <View style={[s.heroIcon, { backgroundColor: stepAccent + '1F', borderColor: stepAccent + '55' }]}>
                <AppIcon name={meta.icon} size={24} color={stepAccent} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[s.kicker, { color: stepAccent }]}>{meta.kicker}</Text>
                <Text style={s.h1} numberOfLines={2}>{meta.title}</Text>
              </View>
            </View>

            <View style={s.bodyCenter}>
              {step === 1 && (
                <View style={{ gap: 12 }}>
                  <Text style={s.muted}>
                    Soukromý deník zůstává vždy šifrovaný v telefonu. Přihlášením odemkneš veřejný profil a přátele.
                  </Text>

                  {cloudSession ? (
                    <View style={[s.card, { borderColor: theme.foodAccent + '77' }]}>
                      <View style={s.rowGap}>
                        <View style={[s.miniIcon, { backgroundColor: theme.foodAccent + '22' }]}>
                          <AppIcon name="check" size={18} color={theme.foodAccent} strokeWidth={2.5} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={s.optionTitle}>Účet připojen</Text>
                          <Text style={s.mutedSm}>{cloudSession.email ?? cloudSession.user_id}</Text>
                        </View>
                      </View>
                    </View>
                  ) : showEmailForm ? (
                    <View style={s.card}>
                      <View style={s.segRow}>
                        {([
                          ['register', 'Nový účet'],
                          ['login', 'Přihlásit se'],
                        ] as const).map(([id, label]) => {
                          const on = authMode === id;
                          return (
                            <Pressable
                              key={id}
                              onPress={() => {
                                setAuthMode(id);
                                setAuthMsg('');
                              }}
                              style={[s.segBtn, on && { backgroundColor: theme.accent, borderColor: theme.accent }]}
                            >
                              <Text style={[s.segTxt, on && { color: theme.onAccent }]}>{label}</Text>
                            </Pressable>
                          );
                        })}
                      </View>
                      <TextInput
                        value={email}
                        onChangeText={setEmail}
                        autoCapitalize="none"
                        keyboardType="email-address"
                        placeholder="tvuj@email.cz"
                        placeholderTextColor={theme.textDim}
                        style={s.input}
                      />
                      <TextInput
                        value={password}
                        onChangeText={setPassword}
                        secureTextEntry
                        placeholder="Heslo (min. 6 znaků)"
                        placeholderTextColor={theme.textDim}
                        style={s.input}
                      />
                      {Boolean(authMsg) && <Text style={s.warnTxt}>{authMsg}</Text>}
                      <View style={s.row2}>
                        <Pressable onPress={() => setShowEmailForm(false)} style={[s.secBtn, { flex: 0.7 }]}>
                          <Text style={s.secTxt}>Zpět</Text>
                        </Pressable>
                        <Pressable disabled={authBusy} onPress={() => void handleEmailAuth()} style={[s.primBtn, { flex: 1.3 }]}>
                          {authBusy ? (
                            <ActivityIndicator color={theme.onAccent} />
                          ) : (
                            <Text style={s.primTxt}>{authMode === 'register' ? 'Registrovat' : 'Přihlásit'}</Text>
                          )}
                        </Pressable>
                      </View>
                    </View>
                  ) : (
                    <View style={{ gap: 10 }}>
                      <Pressable onPress={() => void handleGoogleAuth()} style={s.authCard}>
                        <View style={[s.miniIcon, { backgroundColor: theme.accentSoft }]}>
                          <AppIcon name="globe" size={20} color={theme.accent} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={s.optionTitle}>Pokračovat přes Google</Text>
                          <Text style={s.mutedSm}>Nejrychlejší přihlášení jedním klepnutím</Text>
                        </View>
                        <AppIcon name="chevronRight" size={18} color={theme.textDim} />
                      </Pressable>

                      <Pressable onPress={() => setShowEmailForm(true)} style={s.authCard}>
                        <View style={[s.miniIcon, { backgroundColor: theme.foodAccent + '20' }]}>
                          <AppIcon name="mail" size={20} color={theme.foodAccent} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={s.optionTitle}>Přihlásit e-mailem</Text>
                          <Text style={s.mutedSm}>Vlastní e-mail a heslo přes Supabase EU</Text>
                        </View>
                        <AppIcon name="chevronRight" size={18} color={theme.textDim} />
                      </Pressable>

                      <Pressable onPress={() => setStep(2)} style={s.authCard}>
                        <View style={[s.miniIcon, { backgroundColor: theme.surface }]}>
                          <AppIcon name="lock" size={20} color={theme.textMuted} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={s.optionTitle}>Pokračovat 100 % offline</Text>
                          <Text style={s.mutedSm}>Účet můžeš připojit kdykoliv později v Nastavení</Text>
                        </View>
                        <AppIcon name="chevronRight" size={18} color={theme.textDim} />
                      </Pressable>
                    </View>
                  )}
                </View>
              )}

              {step === 2 && (
                <View style={s.card}>
                  <Text style={s.label}>Jméno nebo přezdívka *</Text>
                  <TextInput
                    value={draft.displayName}
                    onChangeText={(v) => setDraft((p) => ({ ...p, displayName: v }))}
                    placeholder="Např. Jan"
                    placeholderTextColor={theme.textDim}
                    style={s.bigInput}
                    autoFocus={!draft.displayName}
                  />
                  <Text style={s.label}>Veřejný @handle (volitelné)</Text>
                  <TextInput
                    value={draft.handle}
                    onChangeText={(v) => setDraft((p) => ({ ...p, handle: v }))}
                    onBlur={() =>
                      setDraft((p) => ({
                        ...p,
                        handle: p.handle.trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24),
                      }))
                    }
                    autoCapitalize="none"
                    autoCorrect={false}
                    spellCheck={false}
                    placeholder="např. jan_forma"
                    placeholderTextColor={theme.textDim}
                    style={s.input}
                  />
                  <Text style={s.mutedSm}>
                    Podle @handle tě mohou najít přátelé. Soukromý deník nikdo nevidí.
                  </Text>
                </View>
              )}

              {step === 3 && (
                <View style={{ gap: 12 }}>
                  <View style={s.card}>
                    <Text style={s.label}>Tvůj přesný věk (povinné) *</Text>
                    <View style={s.ageStepperRow}>
                      <Pressable onPress={() => bumpAge(-1)} style={s.stepperBtn}>
                        <Text style={s.stepperTxt}>−</Text>
                      </Pressable>
                      <View style={s.ageInputWrap}>
                        <TextInput
                          value={ageText}
                          onChangeText={(t) => setAgeText(t.replace(/[^0-9]/g, '').slice(0, 2))}
                          keyboardType="number-pad"
                          placeholder="18"
                          placeholderTextColor={theme.textDim}
                          style={s.ageInput}
                        />
                        <Text style={s.mutedSm}>let</Text>
                      </View>
                      <Pressable onPress={() => bumpAge(1)} style={[s.stepperBtn, { borderColor: stepAccent }]}>
                        <Text style={[s.stepperTxt, { color: stepAccent }]}>+</Text>
                      </Pressable>
                    </View>
                    {parsedAge !== undefined && parsedAge < 18 && (
                      <View style={s.safetyBox}>
                        <AppIcon name="shield" size={16} color={theme.growthAccent} />
                        <Text style={s.safetyTxt}>
                          Režim do 18 let: algoritmus se zaměří na dostatečnou výživu, vápník (1 300 mg) a zdravou regeneraci — nikdy nenastavuje kalorický deficit.
                        </Text>
                      </View>
                    )}
                    {parsedAge !== undefined && parsedAge >= 50 && (
                      <View style={s.safetyBox}>
                        <AppIcon name="sparkles" size={16} color={theme.accent} />
                        <Text style={s.safetyTxt}>
                          Režim 50+: zvýšený důraz na bílkoviny, vápník (1 200 mg) a šetrnou kloubní regeneraci.
                        </Text>
                      </View>
                    )}
                  </View>

                  <View style={s.card}>
                    <Text style={s.label}>Pohlaví (pro přesnější BMR a minerály)</Text>
                    <View style={s.row3}>
                      {([
                        ['male', 'Muž'],
                        ['female', 'Žena'],
                        ['unspecified', 'Neuvádět'],
                      ] as readonly [BiologicalSex, string][]).map(([id, label]) => {
                        const on = draft.sex === id;
                        return (
                          <Pressable
                            key={id}
                            onPress={() => setDraft((p) => ({ ...p, sex: id }))}
                            style={[s.tileBtn, on && { borderColor: stepAccent, backgroundColor: stepAccent + '1E' }]}
                          >
                            <Text style={[s.tileBtnTxt, on && { color: stepAccent }]}>{label}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                </View>
              )}

              {step === 4 && (
                <View style={{ gap: 12 }}>
                  <View style={s.row2}>
                    <View style={[s.card, { flex: 1 }]}>
                      <View style={s.rowGap}>
                        <AppIcon name="ruler" size={15} color={theme.growthAccent} />
                        <Text style={s.label}>Výška (cm) *</Text>
                      </View>
                      <TextInput
                        value={heightText}
                        onChangeText={setHeightText}
                        keyboardType="decimal-pad"
                        placeholder="180"
                        placeholderTextColor={theme.textDim}
                        style={s.bigInput}
                      />
                    </View>
                    <View style={[s.card, { flex: 1 }]}>
                      <View style={s.rowGap}>
                        <AppIcon name="scale" size={15} color={theme.accent} />
                        <Text style={s.label}>Váha (kg) *</Text>
                      </View>
                      <TextInput
                        value={weightText}
                        onChangeText={setWeightText}
                        keyboardType="decimal-pad"
                        placeholder="74"
                        placeholderTextColor={theme.textDim}
                        style={s.bigInput}
                      />
                    </View>
                  </View>

                  <View style={s.card}>
                    <View style={s.rowGap}>
                      <AppIcon name="moon" size={15} color={theme.rarity.epic} />
                      <Text style={s.label}>Cíl spánku: {draft.sleepHoursGoal} h / noc</Text>
                    </View>
                    <View style={s.row3}>
                      {[7, 7.5, 8, 8.5, 9].map((h) => {
                        const on = draft.sleepHoursGoal === h;
                        return (
                          <Pressable
                            key={h}
                            onPress={() => setDraft((p) => ({ ...p, sleepHoursGoal: h }))}
                            style={[s.tileBtn, on && { borderColor: theme.rarity.epic, backgroundColor: theme.rarity.epic + '22' }]}
                          >
                            <Text style={[s.tileBtnTxt, on && { color: theme.rarity.epic }]}>{h} h</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                </View>
              )}

              {step === 5 && (
                <View style={{ gap: 9 }}>
                  {GOALS.map((g) => {
                    const on = draft.goal === g.id;
                    const sub = parsedAge !== undefined && parsedAge < 18 && g.minorSub ? g.minorSub : g.sub;
                    return (
                      <Pressable
                        key={g.id}
                        onPress={() => setDraft((p) => ({ ...p, goal: g.id }))}
                        style={[s.optionCard, on && { borderColor: stepAccent, backgroundColor: stepAccent + '1A' }]}
                      >
                        <View style={[s.miniIcon, { backgroundColor: on ? stepAccent + '2A' : theme.surface }]}>
                          <AppIcon name={g.icon} size={19} color={on ? stepAccent : theme.textMuted} />
                        </View>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={s.optionTitle}>{g.title}</Text>
                          <Text style={s.mutedSm}>{sub}</Text>
                        </View>
                        {on && <AppIcon name="check" size={18} color={stepAccent} strokeWidth={2.6} />}
                      </Pressable>
                    );
                  })}
                </View>
              )}

              {step === 6 && (
                <View style={s.grid2}>
                  {DIET_IDS.map((id: DietId) => {
                    const d = DIETS[id];
                    const on = draft.dietId === id;
                    return (
                      <Pressable
                        key={id}
                        onPress={() => setDraft((p) => ({ ...p, dietId: id }))}
                        style={[
                          s.dietTile,
                          on && { borderColor: d.accent, backgroundColor: d.accent + '1D' },
                        ]}
                      >
                        <View style={s.rowBetween}>
                          <View style={[s.dietIconWrap, { backgroundColor: d.accent + '22' }]}>
                            <AppIcon name={DIET_ICONS[id]} size={15} color={d.accent} />
                          </View>
                          {on && <AppIcon name="check" size={15} color={d.accent} strokeWidth={2.6} />}
                        </View>
                        <Text style={s.dietTileTitle} numberOfLines={1}>{d.shortName.cs}</Text>
                        <Text style={s.dietTileSub} numberOfLines={2}>{d.tagline.cs}</Text>
                        <Text style={[s.dietMacro, { color: d.accent }]}>
                          B{d.macroRatio.proteinPct} · S{d.macroRatio.carbsPct} · T{d.macroRatio.fatPct}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}

              {step === 7 && (
                <View style={{ gap: 12 }}>
                  <View style={s.card}>
                    <Text style={s.label}>Co chceš vynechat?</Text>
                    <View style={s.chipWrap}>
                      {EXCLUSIONS.map((ex) => {
                        const on = draft.exclusions.includes(ex.id);
                        return (
                          <Pressable
                            key={ex.id}
                            onPress={() => toggleExclusion(ex.id)}
                            style={[s.chip, on && { backgroundColor: theme.warnBg, borderColor: theme.warn }]}
                          >
                            <AppIcon name={ex.icon} size={13} color={on ? theme.warn : theme.textMuted} />
                            <Text style={[s.chipTxt, on && { color: theme.warn }]}>{ex.label}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  <View style={s.card}>
                    <Text style={s.label}>Max. čas vaření jednoho jídla</Text>
                    <View style={s.row3}>
                      {[10, 15, 20, 30].map((m) => {
                        const on = draft.maxPrepMins === m;
                        return (
                          <Pressable
                            key={m}
                            onPress={() => setDraft((p) => ({ ...p, maxPrepMins: m }))}
                            style={[s.tileBtn, on && { borderColor: stepAccent, backgroundColor: stepAccent + '1F' }]}
                          >
                            <Text style={[s.tileBtnTxt, on && { color: stepAccent }]}>{m} min</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    <Text style={[s.label, { marginTop: 4 }]}>Denní rozpočet na jídlo v Kč (volitelné)</Text>
                    <TextInput
                      value={budgetText}
                      onChangeText={setBudgetText}
                      keyboardType="number-pad"
                      placeholder="např. 280 Kč / den"
                      placeholderTextColor={theme.textDim}
                      style={s.input}
                    />
                  </View>
                </View>
              )}

              {step === 8 && (
                <View style={{ gap: 10 }}>
                  <Text style={s.muted}>
                    Vyber suroviny, které jíš nejraději ({draft.favoriteIngIds.length}/8) — algoritmus je upřednostní v receptech i týdenním plánu.
                  </Text>
                  <View style={s.grid3}>
                    {TOP_INGS.map(({ id, label }) => {
                      const on = draft.favoriteIngIds.includes(id);
                      return (
                        <Pressable
                          key={id}
                          onPress={() => toggleFavIng(id)}
                          style={[
                            s.ingTile,
                            on && { borderColor: theme.foodAccent, backgroundColor: theme.foodAccent + '20' },
                          ]}
                        >
                          <Text style={[s.ingTileTxt, on && { color: theme.foodAccent }]} numberOfLines={2}>
                            {label}
                          </Text>
                          {on && <AppIcon name="check" size={13} color={theme.foodAccent} strokeWidth={2.5} />}
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              )}

              {step === 9 && (
                <View style={{ gap: 12 }}>
                  <View style={s.card}>
                    <Text style={s.label}>Tvoje zkušenosti</Text>
                    <View style={s.row3}>
                      {([
                        ['beginner', 'Začátečník'],
                        ['intermediate', 'Pokročilý'],
                        ['advanced', 'Zkušený'],
                      ] as readonly [ExperienceLevel, string][]).map(([id, label]) => {
                        const on = draft.experience === id;
                        return (
                          <Pressable
                            key={id}
                            onPress={() => setDraft((p) => ({ ...p, experience: id }))}
                            style={[s.tileBtn, on && { borderColor: stepAccent, backgroundColor: stepAccent + '1E' }]}
                          >
                            <Text style={[s.tileBtnTxt, on && { color: stepAccent }]}>{label}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  <View style={s.card}>
                    <Text style={s.label}>Tréninků týdně: {draft.trainingDaysPerWeek}×</Text>
                    <View style={s.row3}>
                      {[2, 3, 4, 5, 6].map((d) => {
                        const on = draft.trainingDaysPerWeek === d;
                        return (
                          <Pressable
                            key={d}
                            onPress={() => setDraft((p) => ({ ...p, trainingDaysPerWeek: d }))}
                            style={[s.tileBtn, on && { borderColor: stepAccent, backgroundColor: stepAccent + '1E' }]}
                          >
                            <Text style={[s.tileBtnTxt, on && { color: stepAccent }]}>{d}×</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    <Text style={[s.label, { marginTop: 4 }]}>Délka jednoho tréninku</Text>
                    <View style={s.row3}>
                      {[35, 50, 65, 80].map((m) => {
                        const on = draft.sessionMinutes === m;
                        return (
                          <Pressable
                            key={m}
                            onPress={() => setDraft((p) => ({ ...p, sessionMinutes: m }))}
                            style={[s.tileBtn, on && { borderColor: stepAccent, backgroundColor: stepAccent + '1E' }]}
                          >
                            <Text style={[s.tileBtnTxt, on && { color: stepAccent }]}>{m} m</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                </View>
              )}

              {step === 10 && (
                <View style={{ gap: 12 }}>
                  <View style={s.card}>
                    <Text style={s.label}>Dostupné vybavení</Text>
                    <View style={{ gap: 7 }}>
                      {([
                        ['full_gym', 'dumbbell', 'Plná posilovna', 'Činky, stroje, kladky i hrazda'],
                        ['dumbbells_home', 'box', 'Domácí jednoručky', 'Jednoručky, lavice a vlastní váha'],
                        ['bodyweight_bar', 'zap', 'Vlastní váha & hrazda', 'Kliky, shyby, bradla, vis'],
                      ] as readonly [EquipmentAccess, IconName, string, string][]).map(([id, icon, title, sub]) => {
                        const on = draft.equipment === id;
                        return (
                          <Pressable
                            key={id}
                            onPress={() => setDraft((p) => ({ ...p, equipment: id }))}
                            style={[s.compactOption, on && { borderColor: stepAccent, backgroundColor: stepAccent + '1C' }]}
                          >
                            <AppIcon name={icon} size={17} color={on ? stepAccent : theme.textMuted} />
                            <View style={{ flex: 1 }}>
                              <Text style={s.optionTitleSm}>{title}</Text>
                              <Text style={s.mutedXs}>{sub}</Text>
                            </View>
                            {on && <AppIcon name="check" size={16} color={stepAccent} strokeWidth={2.5} />}
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  <View style={s.card}>
                    <View style={s.rowBetween}>
                      <Text style={s.label}>Prioritní partie (volitelné)</Text>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <Pressable
                          onPress={() => setDraft((p) => ({ ...p, priorityMuscles: [] }))}
                          style={[
                            s.chipSm,
                            draft.priorityMuscles.length === 0 && { borderColor: stepAccent, backgroundColor: stepAccent + '20' },
                          ]}
                        >
                          <Text style={[s.chipTxtSm, draft.priorityMuscles.length === 0 && { color: stepAccent }]}>Nic</Text>
                        </Pressable>
                        <Pressable
                          onPress={() => setDraft((p) => ({ ...p, priorityMuscles: [...PRIORITY_MUSCLES] }))}
                          style={[
                            s.chipSm,
                            draft.priorityMuscles.length === PRIORITY_MUSCLES.length && { borderColor: stepAccent, backgroundColor: stepAccent + '20' },
                          ]}
                        >
                          <Text style={[s.chipTxtSm, draft.priorityMuscles.length === PRIORITY_MUSCLES.length && { color: stepAccent }]}>Vše</Text>
                        </Pressable>
                      </View>
                    </View>
                    <View style={s.chipWrap}>
                      {PRIORITY_MUSCLES.map((m) => {
                        const on = draft.priorityMuscles.includes(m);
                        return (
                          <Pressable
                            key={m}
                            onPress={() => toggleMuscle(m)}
                            style={[s.chipSm, on && { borderColor: stepAccent, backgroundColor: stepAccent + '20' }]}
                          >
                            <Text style={[s.chipTxtSm, on && { color: stepAccent }]}>{muscles[m] ?? m}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                </View>
              )}

              {step === 11 && (
                <View style={{ gap: 10 }}>
                  {([
                    {
                      key: 'foodTab',
                      icon: 'utensils',
                      color: theme.foodAccent,
                      title: 'Strava',
                      sub: 'Jídelníček, skener čárových kódů, katalog a plán týdne',
                    },
                    {
                      key: 'gymTab',
                      icon: 'dumbbell',
                      color: theme.gymAccent,
                      title: 'Trénink',
                      sub: 'Tréninky, série, mapa regenerace a přátelé',
                    },
                    {
                      key: 'progressTab',
                      icon: 'trendUp',
                      color: theme.info,
                      title: 'Pokrok',
                      sub: 'Grafy váhy, spánku, minerálů a hodnosti',
                    },
                    {
                      key: 'growthTab',
                      icon: 'ruler',
                      color: theme.growthAccent,
                      title: 'Růst & Mobilita',
                      sub: 'Měření výšky ráno/večer a mobilita páteře',
                    },
                  ] as const).map((cat) => {
                    const on = visDraft[cat.key];
                    return (
                      <Pressable
                        key={cat.key}
                        onPress={() => setVisDraft((v) => ({ ...v, [cat.key]: !v[cat.key] }))}
                        style={[
                          s.optionCard,
                          on && { borderColor: cat.color, backgroundColor: cat.color + '16' },
                        ]}
                      >
                        <View style={[s.miniIcon, { backgroundColor: on ? cat.color + '2A' : theme.surface }]}>
                          <AppIcon name={cat.icon} size={20} color={on ? cat.color : theme.textMuted} />
                        </View>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={s.optionTitle}>{cat.title}</Text>
                          <Text style={s.mutedSm}>{cat.sub}</Text>
                        </View>
                        <Switch
                          value={on}
                          onValueChange={(val) => setVisDraft((v) => ({ ...v, [cat.key]: val }))}
                          trackColor={{ false: theme.surface, true: cat.color + '66' }}
                          thumbColor={on ? cat.color : theme.textMuted}
                        />
                      </Pressable>
                    );
                  })}
                  <Text style={[s.mutedSm, { textAlign: 'center', marginTop: 4 }]}>
                    Přehled „Dnes“ zůstává vždy aktivní. Kategorie můžeš kdykoliv zapnout nebo vypnout v Nastavení.
                  </Text>
                </View>
              )}

              {step === 12 && (
                <View style={{ gap: 11 }}>
                  <View style={[s.card, { borderColor: selectedDiet.accent + '66' }]}>
                    <View style={s.rowBetween}>
                      <Text style={s.optionTitle}>
                        {draft.displayName || 'Tvůj plán'} · {selectedDiet.shortName.cs}
                      </Text>
                      <Text style={[s.kcalPill, { color: selectedDiet.accent }]}>{targets.kcal} kcal</Text>
                    </View>
                    <Text style={s.mutedSm}>{targets.ageBracketLabel}</Text>
                    <View style={s.grid2}>
                      <View style={s.statTile}>
                        <AppIcon name="protein" size={14} color={theme.protein} />
                        <Text style={[s.statVal, { color: theme.protein }]}>{targets.proteinG} g</Text>
                        <Text style={s.mutedXs}>Bílkoviny</Text>
                      </View>
                      <View style={s.statTile}>
                        <AppIcon name="carbs" size={14} color={theme.carbs} />
                        <Text style={[s.statVal, { color: theme.carbs }]}>{targets.carbsG} g</Text>
                        <Text style={s.mutedXs}>Sacharidy</Text>
                      </View>
                      <View style={s.statTile}>
                        <AppIcon name="fat" size={14} color={theme.fat} />
                        <Text style={[s.statVal, { color: theme.fat }]}>{targets.fatG} g</Text>
                        <Text style={s.mutedXs}>Tuky</Text>
                      </View>
                      <View style={s.statTile}>
                        <AppIcon name="calcium" size={14} color={theme.calcium} />
                        <Text style={[s.statVal, { color: theme.calcium }]}>{targets.calciumMg} mg</Text>
                        <Text style={s.mutedXs}>Vápník</Text>
                      </View>
                    </View>
                  </View>

                  <View style={s.card}>
                    <View style={s.rowBetween}>
                      <Text style={s.optionTitleSm}>Tréninkový split ({previewSplit.length}× týdně)</Text>
                      <Text style={[s.mutedXs, { color: theme.gymAccent, fontWeight: '800' }]}>+ 7 dní jídel</Text>
                    </View>
                    <Text style={s.mutedSm} numberOfLines={2}>
                      {previewSplit.map((t) => t.name).join(' · ')}
                    </Text>
                  </View>

                  <Pressable
                    disabled={saving}
                    onPress={() => void finishOnboarding(true)}
                    style={[s.primBtn, { minHeight: 54 }]}
                  >
                    {saving ? (
                      <ActivityIndicator color={theme.onAccent} />
                    ) : (
                      <>
                        <AppIcon name="sparkles" size={18} color={theme.onAccent} />
                        <Text style={s.primTxt}>Vygenerovat plán a spustit Formu</Text>
                      </>
                    )}
                  </Pressable>

                  <Pressable
                    disabled={saving}
                    onPress={() => void finishOnboarding(false)}
                    style={s.secBtn}
                  >
                    <Text style={s.secTxt}>Spustit jen s mým profilem</Text>
                  </Pressable>
                </View>
              )}
            </View>

            {!stepValidation.ok && Boolean(stepValidation.hint) && (
              <View style={s.validationBar}>
                <AppIcon name="alert" size={14} color={theme.warn} />
                <Text style={s.validationTxt}>{stepValidation.hint}</Text>
              </View>
            )}
          </View>

          <View style={s.footer}>
            {step > 1 ? (
              <Pressable onPress={() => setStep((n) => Math.max(1, n - 1))} style={s.backBtn}>
                <AppIcon name="chevronLeft" size={18} color={theme.text} />
                <Text style={s.secTxt}>Zpět</Text>
              </Pressable>
            ) : (
              <View style={{ width: 88 }} />
            )}

            {step < TOTAL_STEPS && (
              <Pressable
                disabled={!stepValidation.ok}
                onPress={() => setStep((n) => Math.min(TOTAL_STEPS, n + 1))}
                style={[
                  s.nextBtn,
                  { backgroundColor: stepAccent },
                  !stepValidation.ok && { opacity: 0.35 },
                ]}
              >
                <Text style={s.primTxt}>Další</Text>
                <AppIcon name="chevronRight" size={18} color={theme.onAccent} />
              </Pressable>
            )}
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.bg },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 18,
      paddingTop: 10,
      paddingBottom: 8,
    },
    logo: { color: theme.accent, fontSize: 12.5, fontWeight: '900', letterSpacing: 1.8 },
    stepPill: {
      backgroundColor: theme.surface,
      paddingHorizontal: 9,
      paddingVertical: 3,
      borderRadius: 99,
    },
    stepPillTxt: { color: theme.textMuted, fontSize: 11.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
    closeBtn: {
      width: 36,
      height: 36,
      borderRadius: 12,
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    lockBadge: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    lockTxt: { color: theme.textDim, fontSize: 11.5, fontWeight: '700' },
    segBar: {
      flexDirection: 'row',
      gap: 4,
      paddingHorizontal: 18,
      marginBottom: 10,
    },
    segItem: { flex: 1, height: 4, borderRadius: 4 },
    stage: {
      flex: 1,
      paddingHorizontal: 18,
      paddingBottom: 10,
      justifyContent: 'space-between',
    },
    headerBlock: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingTop: 4,
      paddingBottom: 8,
    },
    heroIcon: {
      width: 50,
      height: 50,
      borderRadius: 16,
      borderWidth: 1.2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    kicker: { fontSize: 10.5, fontWeight: '900', letterSpacing: 1 },
    h1: { color: theme.text, fontSize: 22, fontWeight: '900', letterSpacing: -0.4 },
    bodyCenter: { flex: 1, justifyContent: 'center' },
    muted: { color: theme.textMuted, fontSize: 13.5, lineHeight: 19 },
    mutedSm: { color: theme.textMuted, fontSize: 12, lineHeight: 16 },
    mutedXs: { color: theme.textMuted, fontSize: 11, lineHeight: 14 },
    card: {
      backgroundColor: theme.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 14,
      gap: 9,
    },
    authCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: theme.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 14,
    },
    miniIcon: {
      width: 42,
      height: 42,
      borderRadius: 13,
      alignItems: 'center',
      justifyContent: 'center',
    },
    label: { color: theme.text, fontSize: 13, fontWeight: '800' },
    rowGap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    row2: { flexDirection: 'row', gap: 10 },
    row3: { flexDirection: 'row', gap: 7 },
    input: {
      backgroundColor: theme.surfaceSubtle,
      color: theme.text,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 13,
      paddingVertical: 11,
      fontSize: 15,
    },
    bigInput: {
      backgroundColor: theme.surfaceSubtle,
      color: theme.text,
      borderRadius: 14,
      borderWidth: 1.2,
      borderColor: theme.border,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontSize: 20,
      fontWeight: '800',
      fontVariant: ['tabular-nums'],
    },
    ageStepperRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    stepperBtn: {
      width: 52,
      height: 54,
      borderRadius: 14,
      borderWidth: 1.2,
      borderColor: theme.border,
      backgroundColor: theme.surfaceSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepperTxt: { color: theme.text, fontSize: 24, fontWeight: '800' },
    ageInputWrap: {
      flex: 1,
      height: 54,
      borderRadius: 14,
      borderWidth: 1.2,
      borderColor: theme.border,
      backgroundColor: theme.surfaceSubtle,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    ageInput: {
      color: theme.text,
      fontSize: 26,
      fontWeight: '900',
      textAlign: 'center',
      minWidth: 52,
      fontVariant: ['tabular-nums'],
    },
    safetyBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9,
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
      padding: 10,
    },
    safetyTxt: { flex: 1, color: theme.textMuted, fontSize: 11.5, lineHeight: 16 },
    tileBtn: {
      flex: 1,
      minHeight: 44,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceSubtle,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 6,
    },
    tileBtnTxt: { color: theme.textMuted, fontSize: 13, fontWeight: '800' },
    segRow: { flexDirection: 'row', gap: 8 },
    segBtn: {
      flex: 1,
      minHeight: 38,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    segTxt: { color: theme.textMuted, fontSize: 13, fontWeight: '800' },
    optionCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      padding: 13,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.card,
    },
    compactOption: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 13,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceSubtle,
    },
    optionTitle: { color: theme.text, fontSize: 15, fontWeight: '800' },
    optionTitleSm: { color: theme.text, fontSize: 13.5, fontWeight: '800' },
    grid2: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    dietTile: {
      width: '48.5%',
      backgroundColor: theme.card,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 10,
      gap: 4,
    },
    dietIconWrap: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
    dietTileTitle: { color: theme.text, fontSize: 13.5, fontWeight: '800' },
    dietTileSub: { color: theme.textMuted, fontSize: 10.5, lineHeight: 13.5, minHeight: 27 },
    dietMacro: { fontSize: 10.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
    grid3: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
    ingTile: {
      width: '31.5%',
      minHeight: 54,
      backgroundColor: theme.card,
      borderRadius: 13,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 8,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 3,
    },
    ingTileTxt: { color: theme.text, fontSize: 11.5, fontWeight: '700', textAlign: 'center' },
    chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 11,
      paddingVertical: 8,
      borderRadius: 11,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceSubtle,
    },
    chipTxt: { color: theme.textMuted, fontSize: 12.5, fontWeight: '700' },
    chipSm: {
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceSubtle,
    },
    chipTxtSm: { color: theme.textMuted, fontSize: 12, fontWeight: '700' },
    kcalPill: { fontSize: 15, fontWeight: '900', fontVariant: ['tabular-nums'] },
    statTile: {
      width: '48.2%',
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
      padding: 9,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
    },
    statVal: { fontSize: 15, fontWeight: '900', fontVariant: ['tabular-nums'] },
    primBtn: {
      minHeight: 48,
      borderRadius: 14,
      backgroundColor: theme.accent,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingHorizontal: 16,
    },
    primTxt: { color: theme.onAccent, fontSize: 14.5, fontWeight: '900' },
    secBtn: {
      minHeight: 46,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.card,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingHorizontal: 14,
    },
    secTxt: { color: theme.text, fontSize: 14, fontWeight: '700' },
    warnTxt: { color: theme.warn, fontSize: 12, fontWeight: '600' },
    validationBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      backgroundColor: theme.warnBg,
      borderRadius: 11,
      paddingHorizontal: 11,
      paddingVertical: 8,
    },
    validationTxt: { flex: 1, color: theme.warn, fontSize: 12, fontWeight: '700' },
    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 18,
      paddingVertical: 11,
      borderTopWidth: 1,
      borderTopColor: theme.border,
      backgroundColor: theme.navBg,
    },
    backBtn: {
      minHeight: 46,
      paddingHorizontal: 14,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    nextBtn: {
      minHeight: 46,
      paddingHorizontal: 22,
      borderRadius: 12,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
  });
