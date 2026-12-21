import { appAlert } from './DialogContext';
import React, { useMemo, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { BlurTargetView } from 'expo-blur';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Draft } from '@forma/domain';
import { DIET_IDS, DIETS, type DietId } from '@forma/domain/diets';
import {
  COLOR_SCHEME_IDS,
  UI_STYLE_IDS,
  type ColorSchemeId,
  type Currency,
  type DistanceUnit,
  type EnergyUnit,
  type LengthUnit,
  type Locale,
  type UiStyleId,
  type VisibilitySettings,
  type WeightUnit,
} from '@forma/domain/preferences';
import { formatStorageBytes, R2_FREE_QUOTA_BYTES } from '@forma/domain/cloudSync';
import { Linking } from 'react-native';
import { switchAppIcon } from './appIcon';
import { useApp } from './AppContext';
import {
  getCloudEnvHint,
  getGoogleOAuthUrl,
  isCloudConfigured,
  signInWithEmail,
  signOutCloud,
  signUpWithEmail,
} from './cloud';
import AiAssistantModal from './AiAssistantModal';
import { calcMuscleRecovery } from '@forma/domain/recovery';
import { exercises } from './exercises';
import type { Entry } from '@forma/domain';
import { dayKey } from '@forma/domain/journal';
import { openHealthConnectApp, syncFromHealthConnect } from './healthConnect';
import { AppIcon, type IconName } from './icons';
import { AnimatedScene, BlurTargetProvider, LiquidSegmentControl, SpringPressable, SurfaceCard } from './Motion';
import ThemeBackdrop from './ThemeBackdrop';
import { COLOR_SCHEMES, UI_STYLES, type AppTheme } from './theme';

type SettingsSection = 'menu' | 'account' | 'health' | 'diet' | 'themes' | 'units' | 'visibility';

function SegmentRow<T extends string>({
  label,
  options,
  value,
  onSelect,
  theme,
  styles,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onSelect: (v: T) => void;
  theme: AppTheme;
  styles: ReturnType<typeof makeStyles>;
}) {
  return (
    <View style={styles.unitGroup}>
      {Boolean(label) && <Text style={styles.unitLabel}>{label}</Text>}
      <LiquidSegmentControl<T>
        items={options.map((opt) => ({ key: opt.value, label: opt.label }))}
        activeKey={value}
        onChange={onSelect}
        compact
        inModal
      />
    </View>
  );
}

export default function Settings({
  close,
  openBackup,
  openOnboarding,
  save,
  all = [],
}: {
  close: () => void;
  openBackup: () => void;
  openOnboarding: () => void;
  save: (draft: Draft) => Promise<unknown>;
  all?: readonly Entry[];
}): React.ReactElement {
  const {
    prefs,
    theme,
    profile,
    diet,
    targets,
    cloudSession,
    cloudProfileHandle,
    cloudProfileError,
    cloudProfileSyncing,
    cloudSyncing,
    cloudLastSyncAt,
    cloudSyncError,
    storageUsage,
    syncOwnProfileNow,
    syncJournalNow,
    refreshStorageUsage,
    updatePrefs,
    updateProfile,
    reloadCloudSession,
    t,
  } = useApp();
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authMsg, setAuthMsg] = useState('');
  const s = useMemo(() => makeStyles(theme), [theme]);
  const blurRef = useRef<View | null>(null);
  const [section, setSection] = useState<SettingsSection>('menu');
  const hasNavigatedRef = useRef(false);
  const goSection = (next: SettingsSection) => {
    hasNavigatedRef.current = true;
    setSection(next);
  };
  const [searchQ, setSearchQ] = useState('');
  const [aiOpen, setAiOpen] = useState(false);
  const [rateDraft, setRateDraft] = useState(String(prefs.units.eurRate));
  const [healthBusy, setHealthBusy] = useState(false);
  const [healthMsg, setHealthMsg] = useState('');

  const saveSafe = (fn: () => Promise<void>) => {
    void fn().catch(() => appAlert(t('settingsTitle'), 'Nepodařilo se uložit nastavení.'));
  };

  const setUiStyle = (uiStyle: UiStyleId) => saveSafe(() => updatePrefs((p) => ({ ...p, uiStyle })));
  const setColorScheme = (colorScheme: ColorSchemeId) => saveSafe(() => updatePrefs((p) => ({ ...p, colorScheme })));
  const setDiet = (dietId: DietId) => saveSafe(() => updateProfile((p) => ({ ...p, dietId })));
  const setLocale = (locale: Locale) => saveSafe(() => updatePrefs((p) => ({ ...p, locale })));
  const toggleVis = (key: keyof VisibilitySettings) =>
    saveSafe(() => updatePrefs((p) => ({ ...p, visibility: { ...p.visibility, [key]: !p.visibility[key] } })));
  const setUnit = <K extends keyof typeof prefs.units>(key: K, value: (typeof prefs.units)[K]) =>
    saveSafe(() => updatePrefs((p) => ({ ...p, units: { ...p.units, [key]: value } })));

  const commitEurRate = () => {
    const parsed = Number(rateDraft.trim().replace(',', '.'));
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 1000) {
      setUnit('eurRate', Math.round(parsed * 1000) / 1000);
    } else {
      setRateDraft(String(prefs.units.eurRate));
    }
  };

  const tabVisibilityItems: {
    key: keyof VisibilitySettings;
    icon: IconName;
    color: string;
    title: string;
    desc: string;
  }[] = [
    { key: 'foodTab', icon: 'utensils', color: theme.foodAccent, title: 'Strava', desc: 'Zobrazit celou záložku Strava v dolní liště' },
    { key: 'gymTab', icon: 'dumbbell', color: theme.gymAccent, title: 'Trénink', desc: 'Zobrazit celou záložku Trénink v dolní liště' },
    { key: 'progressTab', icon: 'trendUp', color: theme.info, title: 'Pokrok', desc: 'Zobrazit celou záložku Pokrok v dolní liště' },
    { key: 'growthTab', icon: 'ruler', color: theme.growthAccent, title: 'Růst & Mobilita', desc: 'Měření výšky ráno/večer a mobilita páteře' },
  ];

  const moduleVisibilityItems: {
    key: keyof VisibilitySettings;
    icon: IconName;
    title: string;
    desc: string;
  }[] = [
    { key: 'micros', icon: 'calcium', title: t('visMicros'), desc: t('visMicrosDesc') },
    { key: 'prices', icon: 'coin', title: t('visPrices'), desc: t('visPricesDesc') },
    { key: 'forecasts', icon: 'trendUp', title: t('visForecasts'), desc: t('visForecastsDesc') },
    { key: 'primalAlerts', icon: 'alert', title: t('visPrimal'), desc: t('visPrimalDesc') },
    { key: 'social', icon: 'users', title: t('visSocial'), desc: t('visSocialDesc') },
    { key: 'gamification', icon: 'star', title: t('visGamification'), desc: t('visGamificationDesc') },
  ];

  const activeTabsLabel = [
    prefs.visibility.foodTab && 'Strava',
    prefs.visibility.gymTab && 'Trénink',
    prefs.visibility.progressTab && 'Pokrok',
    prefs.visibility.growthTab && 'Růst',
  ]
    .filter(Boolean)
    .join(' · ') || 'Jen Dnes';

  const categories: {
    id: Exclude<SettingsSection, 'menu'>;
    icon: IconName;
    color: string;
    title: string;
    sub: string;
    keywords: string;
  }[] = [
    {
      id: 'visibility',
      icon: 'eye',
      color: theme.foodAccent,
      title: 'Kategorie a co chci vidět',
      sub: `Aktivní: ${activeTabsLabel}`,
      keywords: 'zobrazit skryt strava trenink pokrok rust widgety mikroživiny vapnik ceny predpoved primal social gamifikace',
    },
    {
      id: 'account',
      icon: 'user',
      color: theme.accent,
      title: 'Účet a cloud',
      sub: cloudSession ? `Přihlášen: ${cloudSession.email ?? 'Cloudflare'}` : 'Cloudflare EU · D1 + R2 (10 GB)',
      keywords: 'ucet login google email odhlasit cloudflare r2 d1 sync soukromi pratele profil uloziste',
    },
    {
      id: 'health',
      icon: 'zap',
      color: theme.recoveryFresh,
      title: 'Hodinky a Health Connect',
      sub: 'Samsung Health, Xiaomi Mi Fitness, Zepp, Lyfta',
      keywords: 'hodinky watch samsung xiaomi redmi band zepp garmin kroky tep spanek baterie bluetooth health connect lyfta',
    },
    {
      id: 'diet',
      icon: 'utensils',
      color: diet.accent,
      title: 'Dietní styl a dotazník',
      sub: `${diet.shortName[prefs.locale]} · ${targets.kcal} kcal · ${profile.ageYears ? `${profile.ageYears} let` : 'upravit profil'}`,
      keywords: 'dieta primal ray peat carnivore mediterani keto dotaznik vek kalorie cil bilkoviny split onboarding',
    },
    {
      id: 'themes',
      icon: 'palette',
      color: theme.rarity.epic,
      title: 'Styl UI a barvy',
      sub: `${UI_STYLES[prefs.uiStyle]?.name ?? 'TikTok'} · ${COLOR_SCHEMES[prefs.colorScheme]?.name ?? 'Graphite'}`,
      keywords: 'tema theme barvy apple liquid glass tiktok spotify youtube ikona aplikace launcher tmavy svetly',
    },
    {
      id: 'units',
      icon: 'sliders',
      color: theme.growthAccent,
      title: 'Jednotky, jazyk a záloha',
      sub: `${prefs.units.weight} · ${prefs.units.length} · ${prefs.units.energy} · ${prefs.units.currency} · ${prefs.locale.toUpperCase()}`,
      keywords: 'jednotky kg lb cm ft kcal kj czk eur kurz jazyk cestina english zaloha export obnova forma',
    },
  ];

  const normSearch = (v: string) =>
    v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const qNorm = normSearch(searchQ);
  const filteredCats = qNorm
    ? categories.filter((c) => normSearch(`${c.title} ${c.sub} ${c.keywords}`).includes(qNorm))
    : categories;
  const showAiRow = !qNorm || normSearch('ai asistent kouč gemini groq openrouter openai chatgpt zdarma').includes(qNorm);

  const sectionTitle: Record<SettingsSection, string> = {
    menu: t('settingsTitle'),
    account: 'Účet a cloud',
    health: 'Hodinky & Health Connect',
    diet: 'Dietní styl a plán',
    themes: t('settingsThemes'),
    units: 'Jednotky, jazyk a záloha',
    visibility: 'Kategorie a viditelnost',
  };

  const handleBack = () => {
    if (section !== 'menu') goSection('menu');
    else close();
  };

  return (
    <Modal visible animationType="slide" onRequestClose={handleBack}>
      <BlurTargetProvider value={blurRef}>
      <SafeAreaView style={s.root} edges={['top', 'bottom']}>
        <BlurTargetView ref={blurRef} style={StyleSheet.absoluteFill} pointerEvents="none">
          <ThemeBackdrop />
        </BlurTargetView>
        <View style={s.header}>
          <Pressable onPress={handleBack} style={s.backBtn} accessibilityRole="button">
            <AppIcon name="chevronLeft" size={20} color={theme.accent} />
            <Text style={s.backTxt}>{section === 'menu' ? t('settingsBack') : 'Kategorie'}</Text>
          </Pressable>
          <Text style={s.title} numberOfLines={1}>{sectionTitle[section]}</Text>
          <View style={s.headerSpacer} />
        </View>

        <AnimatedScene key={section} axis="x" animateOnMount={hasNavigatedRef.current}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          {section === 'menu' && (
            <View style={{ gap: 10 }}>
              <View style={s.searchBox}>
                <AppIcon name="search" size={16} color={theme.textMuted} />
                <TextInput
                  value={searchQ}
                  onChangeText={setSearchQ}
                  placeholder="Hledat v nastavení…"
                  placeholderTextColor={theme.textDim}
                  multiline={false}
                  numberOfLines={1}
                  style={s.searchInput}
                  clearButtonMode="while-editing"
                />
                {searchQ.length > 0 && (
                  <Pressable onPress={() => setSearchQ('')} hitSlop={8}>
                    <AppIcon name="close" size={15} color={theme.textMuted} />
                  </Pressable>
                )}
              </View>
              {!qNorm && (
                <SurfaceCard style={s.identityCard}>
                  <View style={[s.catIcon, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder, borderRadius: 22 }]}>
                    <AppIcon name="user" size={20} color={theme.accent} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text style={s.cardTitle} numberOfLines={1}>
                      {cloudSession?.email ?? 'Lokální šifrovaný režim'}
                    </Text>
                    <Text style={s.muted} numberOfLines={1}>
                      {diet.shortName[prefs.locale]} · {targets.kcal} kcal · {UI_STYLES[prefs.uiStyle].name}
                    </Text>
                  </View>
                </SurfaceCard>
              )}
              {showAiRow && (
                <SpringPressable onPress={() => setAiOpen(true)} accessibilityRole="button">
                  <SurfaceCard style={s.catCard}>
                    <View style={[s.catIcon, { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
                      <AppIcon name="sparkles" size={20} color={theme.accent} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text style={s.cardTitle}>AI Asistent (Zdarma / Cloud)</Text>
                      <Text style={s.muted} numberOfLines={1}>Forma Kouč zdarma · Gemini · Groq · OpenRouter</Text>
                    </View>
                    <AppIcon name="chevronRight" size={18} color={theme.textDim} />
                  </SurfaceCard>
                </SpringPressable>
              )}
              {filteredCats.map((cat) => (
                <SpringPressable
                  key={cat.id}
                  onPress={() => goSection(cat.id)}
                  accessibilityRole="button"
                >
                  <SurfaceCard style={s.catCard}>
                    <View style={[s.catIcon, { backgroundColor: cat.color + '20', borderColor: cat.color + '55' }]}>
                      <AppIcon name={cat.icon} size={20} color={cat.color} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text style={s.cardTitle} numberOfLines={1}>{cat.title}</Text>
                      <Text style={s.muted} numberOfLines={1}>{cat.sub}</Text>
                    </View>
                    <AppIcon name="chevronRight" size={18} color={theme.textDim} />
                  </SurfaceCard>
                </SpringPressable>
              ))}
              {!showAiRow && filteredCats.length === 0 && (
                <SurfaceCard style={s.catCard}>
                  <Text style={s.muted}>Žádná položka neodpovídá hledání „{searchQ}“.</Text>
                </SurfaceCard>
              )}
            </View>
          )}

          {section === 'account' && (
            <View style={s.card}>
              <Text style={s.cardTitle}>Účet a cloud (Cloudflare EU · D1 + R2)</Text>
              <Text style={s.muted}>
                {cloudSession
                  ? `Přihlášený účet: ${cloudSession.email ?? cloudSession.user_id}`
                  : isCloudConfigured()
                    ? 'Cloudflare backend je aktivní. Přihlas se nebo založ účet pro ukládání všech dat a fotek na server.'
                    : `Offline režim. Nastav ${getCloudEnvHint()} pro Cloudflare cloud.`}
              </Text>
              <Text style={s.muted}>
                Všechna tvoje data (tréninky, série, jídla, spánek, měření, nastavení) se zálohují do Cloudflare D1 a fotky přímo do Cloudflare R2 (10 GB). V telefonu zůstává jen lehká offline záchrana pro posilovnu bez signálu.
              </Text>
              {cloudSession ? (
                <>
                  {(() => {
                    const used = storageUsage?.bucketBytes ?? storageUsage?.userBytes ?? 0;
                    const quota = storageUsage?.quotaBytes ?? R2_FREE_QUOTA_BYTES;
                    const pct = Math.min(100, Math.round((used / Math.max(1, quota)) * 100));
                    return (
                      <View
                        style={{
                          backgroundColor: theme.surfaceSubtle,
                          borderWidth: 1,
                          borderColor: theme.border,
                          borderRadius: 12,
                          padding: 11,
                          gap: 6,
                        }}
                      >
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                          <Text style={[s.muted, { color: theme.text, fontWeight: '800' }]}>Úložiště fotek R2</Text>
                          <Text style={[s.muted, { color: theme.accent, fontWeight: '800' }]}>
                            {formatStorageBytes(used)} / {formatStorageBytes(quota)} ({pct} %)
                          </Text>
                        </View>
                        <View style={{ height: 6, borderRadius: 3, backgroundColor: theme.border, overflow: 'hidden' }}>
                          <View style={{ width: `${Math.max(2, pct)}%`, height: '100%', backgroundColor: theme.accent }} />
                        </View>
                        <Text style={s.muted}>
                          {storageUsage ? `Tvých fotek na serveru: ${storageUsage.userCount} (${formatStorageBytes(storageUsage.userBytes)})` : 'Načítám využití…'}
                        </Text>
                      </View>
                    );
                  })()}
                  <Text
                    style={[
                      s.muted,
                      {
                        color: cloudSyncError ? theme.danger : theme.recoveryFresh,
                        fontWeight: '700',
                      },
                    ]}
                  >
                    {cloudSyncing
                      ? 'Synchronizuji celý deník s Cloudflare D1…'
                      : cloudSyncError
                        ? `Chyba synchronizace: ${cloudSyncError}`
                        : cloudLastSyncAt
                          ? `Deník synchronizován (${new Date(cloudLastSyncAt).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })})`
                          : 'Připraveno k synchronizaci deníku.'}
                  </Text>
                  <Text
                    style={[
                      s.muted,
                      {
                        color: cloudProfileHandle && !cloudProfileError ? theme.recoveryFresh : theme.warn,
                        fontWeight: '700',
                      },
                    ]}
                  >
                    {cloudProfileHandle && !cloudProfileError
                      ? `Veřejný profil aktivní: @${cloudProfileHandle}`
                      : cloudProfileError
                        ? `Chyba synchronizace profilu: ${cloudProfileError}`
                        : 'Veřejný profil zatím není zapsán v cloudu.'}
                  </Text>
                  <Pressable
                    disabled={cloudSyncing}
                    onPress={() =>
                      void Promise.all([syncJournalNow(), refreshStorageUsage(), syncOwnProfileNow().catch(() => null)])
                        .then(() => appAlert('Hotovo', 'Deník, profil i využití R2 úložiště jsou aktualizované.'))
                    }
                    style={[s.actionBtn, cloudSyncing && { opacity: 0.55 }]}
                  >
                    <AppIcon name="refresh" size={16} color={theme.accent} />
                    <Text style={s.actionTxt}>
                      {cloudSyncing ? 'Synchronizuji…' : 'Synchronizovat vše teď'}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      void signOutCloud()
                        .then(() => reloadCloudSession())
                        .then(() => appAlert('Odhlášeno', 'Odhlášeno z Cloudflare účtu.'));
                    }}
                    style={[s.actionBtn, { backgroundColor: theme.dangerBg, borderColor: theme.dangerBorder }]}
                  >
                    <AppIcon name="logOut" size={16} color={theme.danger} />
                    <Text style={[s.actionTxt, { color: theme.danger }]}>Odhlásit cloud účet</Text>
                  </Pressable>
                </>
              ) : (
                <View style={{ gap: 10 }}>
                  <SegmentRow<'login' | 'register'>
                    label=""
                    value={authMode}
                    onSelect={(v) => { setAuthMode(v); setAuthMsg(''); }}
                    options={[
                      { value: 'login', label: 'Přihlásit se' },
                      { value: 'register', label: 'Nový účet' },
                    ]}
                    theme={theme}
                    styles={s}
                  />
                  <TextInput
                    value={authEmail}
                    onChangeText={setAuthEmail}
                    placeholder="E-mail"
                    placeholderTextColor={theme.textDim}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    style={s.searchBox}
                  />
                  <TextInput
                    value={authPassword}
                    onChangeText={setAuthPassword}
                    placeholder="Heslo (min. 8 znaků)"
                    placeholderTextColor={theme.textDim}
                    secureTextEntry
                    style={s.searchBox}
                  />
                  {Boolean(authMsg) && (
                    <Text style={[s.muted, { color: theme.danger, fontWeight: '700' }]}>{authMsg}</Text>
                  )}
                  <Pressable
                    disabled={authBusy || !isCloudConfigured()}
                    onPress={() => {
                      setAuthBusy(true);
                      setAuthMsg('');
                      const fn =
                        authMode === 'register'
                          ? signUpWithEmail(authEmail, authPassword).then(() => undefined)
                          : signInWithEmail(authEmail, authPassword).then(() => undefined);
                      void fn
                        .then(() => reloadCloudSession())
                        .then(() => {
                          setAuthPassword('');
                          appAlert('Přihlášeno', 'Všechna data i fotky se teď synchronizují s Cloudflare (D1 + R2).');
                        })
                        .catch((err) => setAuthMsg(err instanceof Error ? err.message : 'Přihlášení selhalo.'))
                        .finally(() => setAuthBusy(false));
                    }}
                    style={[s.actionBtn, (authBusy || !isCloudConfigured()) && { opacity: 0.55 }]}
                  >
                    <AppIcon name="mail" size={16} color={theme.accent} />
                    <Text style={s.actionTxt}>
                      {authBusy ? 'Pracuji…' : authMode === 'register' ? 'Vytvořit účet na Cloudflare' : 'Přihlásit e-mailem'}
                    </Text>
                  </Pressable>
                  <Pressable
                    disabled={!isCloudConfigured()}
                    onPress={() => {
                      try {
                        void Linking.openURL(getGoogleOAuthUrl());
                      } catch (err) {
                        setAuthMsg(err instanceof Error ? err.message : 'Google přihlášení není nastaveno.');
                      }
                    }}
                    style={[s.actionBtn, !isCloudConfigured() && { opacity: 0.55 }]}
                  >
                    <AppIcon name="globe" size={16} color={theme.text} />
                    <Text style={s.actionTxt}>Pokračovat přes Google</Text>
                  </Pressable>
                </View>
              )}
            </View>
          )}

          {section === 'health' && (
            <View style={s.card}>
              <Text style={s.cardTitle}>Android Health Connect</Text>
              <Text style={s.muted}>
                Propojí Samsung Galaxy Watch (Samsung Health), Xiaomi hodinky/náramky (Mi Fitness / Zepp), Lyftu, Cronometer i Kalorické tabulky lokálně v telefonu.
              </Text>
              {Boolean(healthMsg) && (
                <Text style={[s.muted, { color: theme.recoveryFresh, fontWeight: '700' }]}>{healthMsg}</Text>
              )}
              <Pressable
                disabled={healthBusy}
                onPress={() => {
                  setHealthBusy(true);
                  setHealthMsg('');
                  void syncFromHealthConnect(save)
                    .then((res) => setHealthMsg(res.message))
                    .catch(() => setHealthMsg('Synchronizace se nezdařila. Zkontroluj oprávnění v Health Connect.'))
                    .finally(() => setHealthBusy(false));
                }}
                style={s.actionBtn}
              >
                <AppIcon name="refresh" size={16} color={theme.accent} />
                <Text style={s.actionTxt}>
                  {healthBusy ? 'Synchronizuji…' : 'Synchronizovat spánek, váhu a kroky'}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => void openHealthConnectApp()}
                style={[s.actionBtn, { backgroundColor: theme.surfaceSubtle, borderColor: theme.border }]}
              >
                <AppIcon name="settings" size={16} color={theme.text} />
                <Text style={[s.actionTxt, { color: theme.text }]}>Otevřít oprávnění Health Connect</Text>
              </Pressable>
            </View>
          )}

          {section === 'diet' && (
            <View style={s.card}>
              <Text style={s.muted}>
                Cíl dne: {targets.kcal} kcal · B {targets.proteinG} g / S {targets.carbsG} g / T {targets.fatG} g · Vápník {targets.calciumMg} mg
              </Text>
              <View style={s.themeGrid}>
                {DIET_IDS.map((id) => {
                  const d = DIETS[id];
                  const on = profile.dietId === id;
                  return (
                    <Pressable
                      key={id}
                      onPress={() => setDiet(id)}
                      style={[
                        s.themeCard,
                        {
                          backgroundColor: on ? d.accent + '18' : theme.surfaceSubtle,
                          borderColor: on ? d.accent : theme.border,
                        },
                        on && { borderWidth: 1.8 },
                      ]}
                    >
                      <View style={s.swatchRow}>
                        <View style={[s.swatch, { backgroundColor: d.accent, borderColor: d.accent }]} />
                        <Text style={[s.themeName, { color: theme.text, flex: 1 }]} numberOfLines={1}>
                          {d.name[prefs.locale]}
                        </Text>
                        {on && (
                          <View style={[s.checkCircle, { backgroundColor: d.accent }]}>
                            <AppIcon name="check" size={12} color="#0A0E14" strokeWidth={2.6} />
                          </View>
                        )}
                      </View>
                      <Text style={[s.themeSub, { color: theme.textMuted }]}>{d.tagline[prefs.locale]}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <Pressable
                onPress={() => {
                  close();
                  openOnboarding();
                }}
                style={s.actionBtn}
              >
                <AppIcon name="sparkles" size={16} color={theme.accent} />
                <Text style={s.actionTxt}>Otevřít dotazník a přegenerovat plán</Text>
              </Pressable>
            </View>
          )}

          {section === 'themes' && (
            <View style={{ gap: 12 }}>
              {/* Live Preview Card */}
              <SurfaceCard style={{ padding: 14, gap: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View style={{ width: 28, height: 28, borderRadius: 9, backgroundColor: theme.accent, alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ color: theme.onAccent, fontWeight: '900', fontSize: 15 }}>F</Text>
                    </View>
                    <View>
                      <Text style={{ color: theme.text, fontSize: 14, fontWeight: '900' }}>
                        {UI_STYLES[prefs.uiStyle].name}
                      </Text>
                      <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                        {COLOR_SCHEMES[prefs.colorScheme].name} · živý náhled
                      </Text>
                    </View>
                  </View>
                  <View style={{ backgroundColor: theme.accentSoft, borderWidth: 1, borderColor: theme.accentBorder, borderRadius: theme.pillRadius, paddingHorizontal: 10, paddingVertical: 4 }}>
                    <Text style={{ color: theme.accent, fontSize: 11, fontWeight: '800' }}>Aktivní</Text>
                  </View>
                </View>
                <View style={{ height: 6, borderRadius: 4, backgroundColor: theme.surfaceSubtle, overflow: 'hidden' }}>
                  <View style={{ width: '68%', height: '100%', backgroundColor: theme.accent, borderRadius: 4 }} />
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1, backgroundColor: theme.surfaceSubtle, borderRadius: 10, padding: 8, borderWidth: 1, borderColor: theme.borderSubtle }}>
                    <Text style={{ color: theme.textMuted, fontSize: 10, fontWeight: '700' }}>BÍLKOVINY</Text>
                    <Text style={{ color: theme.protein, fontSize: 13.5, fontWeight: '900' }}>142 g</Text>
                  </View>
                  <View style={{ flex: 1, backgroundColor: theme.surfaceSubtle, borderRadius: 10, padding: 8, borderWidth: 1, borderColor: theme.borderSubtle }}>
                    <Text style={{ color: theme.textMuted, fontSize: 10, fontWeight: '700' }}>REGENERACE</Text>
                    <Text style={{ color: theme.recoveryFresh, fontSize: 13.5, fontWeight: '900' }}>92 %</Text>
                  </View>
                </View>
                <LiquidSegmentControl<'a' | 'b' | 'c'>
                  items={[
                    { key: 'a', label: 'Dnes', color: theme.accent },
                    { key: 'b', label: 'Strava', color: theme.foodAccent },
                    { key: 'c', label: 'Růst', color: theme.growthAccent },
                  ]}
                  activeKey="b"
                  onChange={() => {}}
                  compact
                />
              </SurfaceCard>

              <View style={s.card}>
                <Text style={s.cardTitle}>Styl UI (rozvržení a tvar)</Text>
                <View style={s.themeGrid}>
                  {UI_STYLE_IDS.map((id) => {
                    const st = UI_STYLES[id];
                    const active = prefs.uiStyle === id;
                    return (
                      <Pressable
                        key={id}
                        onPress={() => setUiStyle(id)}
                        style={[
                          s.themeCard,
                          {
                            backgroundColor: active ? theme.accentSoft : theme.surfaceSubtle,
                            borderColor: active ? theme.accent : theme.border,
                            borderRadius: st.cardRadius > 20 ? 18 : 12,
                          },
                          active && { borderWidth: 1.8 },
                        ]}
                      >
                        <View style={s.swatchRow}>
                          <Text style={[s.themeName, { color: theme.text, flex: 1 }]}>{st.name}</Text>
                          {active && <AppIcon name="check" size={14} color={theme.accent} strokeWidth={2.6} />}
                        </View>
                        <Text style={[s.themeSub, { color: theme.textMuted }]}>{st.subtitle}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={s.card}>
                <Text style={s.cardTitle}>Barevné schéma</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {COLOR_SCHEME_IDS.map((id) => {
                    const cs = COLOR_SCHEMES[id];
                    const active = prefs.colorScheme === id;
                    return (
                      <Pressable
                        key={id}
                        onPress={() => setColorScheme(id)}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 7,
                          paddingHorizontal: 12,
                          paddingVertical: 9,
                          borderRadius: 99,
                          borderWidth: active ? 1.8 : 1,
                          borderColor: active ? cs.accent : theme.border,
                          backgroundColor: active ? cs.accentSoft : theme.surfaceSubtle,
                        }}
                      >
                        <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: cs.accent }} />
                        <Text style={{ color: theme.text, fontSize: 13, fontWeight: '800' }}>{cs.name}</Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Pressable
                  style={[
                    s.actionBtn,
                    {
                      marginTop: 6,
                      backgroundColor: 'rgba(125,211,252,0.14)',
                      borderColor: 'rgba(255,255,255,0.42)',
                    },
                  ]}
                  onPress={() => {
                    void switchAppIcon('glass').then((ok) => {
                      appAlert(
                        ok ? 'Apple Liquid Glass ikona' : 'Ikona',
                        ok
                          ? 'Skleněná ikona F (Liquid Glass) se na ploše během okamžiku aktivuje.'
                          : 'Dynamické přepnutí ikony není na tomto zařízení podporováno.',
                      );
                    });
                  }}
                >
                  <AppIcon name="sparkles" size={16} color="#7DD3FC" />
                  <Text style={[s.actionTxt, { color: '#FFFFFF' }]}>Apple Liquid Glass ikona</Text>
                </Pressable>

                <Pressable
                  style={[s.actionBtn, { marginTop: 4 }]}
                  onPress={() => {
                    void switchAppIcon(prefs.colorScheme).then((ok) => {
                      appAlert(
                        ok ? 'Ikona změněna' : 'Ikona',
                        ok
                          ? `Minimalistická ikona F se na ploše během okamžiku přepne na schéma ${COLOR_SCHEMES[prefs.colorScheme].name}.`
                          : 'Dynamické přepnutí ikony není na tomto zařízení podporováno.',
                      );
                    });
                  }}
                >
                  <AppIcon name="palette" size={16} color={theme.accent} />
                  <Text style={s.actionTxt}>Sladit ikonu aplikace s barvou ({COLOR_SCHEMES[prefs.colorScheme].name})</Text>
                </Pressable>
              </View>
            </View>
          )}

          {section === 'units' && (
            <>
              <View style={s.card}>
                <Text style={s.cardTitle}>{t('settingsLanguage')}</Text>
                <SegmentRow<Locale>
                  label=""
                  options={[{ value: 'cs', label: 'Čeština' }, { value: 'en', label: 'English' }]}
                  value={prefs.locale}
                  onSelect={setLocale}
                  theme={theme}
                  styles={s}
                />
              </View>
              <View style={s.card}>
                <Text style={s.cardTitle}>{t('settingsUnits')}</Text>
                <SegmentRow<WeightUnit> label={t('unitWeight')} options={[{ value: 'kg', label: 'kg' }, { value: 'lb', label: 'lb' }]} value={prefs.units.weight} onSelect={(v) => setUnit('weight', v)} theme={theme} styles={s} />
                <SegmentRow<LengthUnit> label={t('unitLength')} options={[{ value: 'cm', label: 'cm' }, { value: 'ft_in', label: 'ft + in' }]} value={prefs.units.length} onSelect={(v) => setUnit('length', v)} theme={theme} styles={s} />
                <SegmentRow<DistanceUnit> label={t('unitDistance')} options={[{ value: 'km', label: 'km' }, { value: 'mi', label: 'mi' }]} value={prefs.units.distance} onSelect={(v) => setUnit('distance', v)} theme={theme} styles={s} />
                <SegmentRow<EnergyUnit> label={t('unitEnergy')} options={[{ value: 'kcal', label: 'kcal' }, { value: 'kj', label: 'kJ' }]} value={prefs.units.energy} onSelect={(v) => setUnit('energy', v)} theme={theme} styles={s} />
                <SegmentRow<Currency> label={t('unitCurrency')} options={[{ value: 'CZK', label: 'CZK (Kč)' }, { value: 'EUR', label: 'EUR (€)' }]} value={prefs.units.currency} onSelect={(v) => setUnit('currency', v)} theme={theme} styles={s} />
                {prefs.units.currency === 'EUR' && (
                  <View style={s.unitGroup}>
                    <Text style={s.unitLabel}>{t('unitEurRate')}</Text>
                    <TextInput
                      style={s.input}
                      value={rateDraft}
                      onChangeText={setRateDraft}
                      onBlur={commitEurRate}
                      onSubmitEditing={commitEurRate}
                      keyboardType="decimal-pad"
                      placeholder="25"
                      placeholderTextColor={theme.textDim}
                    />
                  </View>
                )}
              </View>
              <SurfaceCard style={s.card} inModal>
                <Text style={s.cardTitle}>{t('settingsBackup')}</Text>
                <Text style={s.muted}>{t('settingsBackupDesc')}</Text>
                <Pressable
                  onPress={() => {
                    close();
                    openBackup();
                  }}
                  style={s.actionBtn}
                >
                  <AppIcon name="archive" size={16} color={theme.accent} />
                  <Text style={s.actionTxt}>{t('settingsOpenBackup')}</Text>
                </Pressable>
              </SurfaceCard>
            </>
          )}

          {section === 'visibility' && (
            <>
              <SurfaceCard style={s.card}>
                <Text style={s.cardTitle}>Hlavní kategorie v dolní liště</Text>
                <Text style={s.muted}>
                  Vypnutí kategorie ji okamžitě skryje ze spodní lišty. Tvoje data se nesmažou a kategorii můžeš kdykoliv vrátit.
                </Text>
                {tabVisibilityItems.map((item, idx) => {
                  const on = prefs.visibility[item.key];
                  return (
                    <View key={item.key} style={[s.toggleRow, idx > 0 && s.toggleBorder]}>
                      <View style={[s.rowIcon, { backgroundColor: on ? item.color + '26' : theme.surface }]}>
                        <AppIcon name={item.icon} size={16} color={on ? item.color : theme.textMuted} />
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={s.rowTitle}>{item.title}</Text>
                        <Text style={s.rowDesc}>{item.desc}</Text>
                      </View>
                      <Switch
                        value={on}
                        onValueChange={() => toggleVis(item.key)}
                        trackColor={{ false: theme.surface, true: item.color + '66' }}
                        thumbColor={on ? item.color : theme.textMuted}
                      />
                    </View>
                  );
                })}
              </SurfaceCard>

              <SurfaceCard style={s.card}>
                <Text style={s.cardTitle}>Sekce a funkce uvnitř aplikace</Text>
                {moduleVisibilityItems.map((item, idx) => {
                  const on = prefs.visibility[item.key];
                  return (
                    <View key={item.key} style={[s.toggleRow, idx > 0 && s.toggleBorder]}>
                      <View style={[s.rowIcon, { backgroundColor: on ? theme.accentSoft : theme.surface }]}>
                        <AppIcon name={item.icon} size={16} color={on ? theme.accent : theme.textMuted} />
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={s.rowTitle}>{item.title}</Text>
                        <Text style={s.rowDesc}>{item.desc}</Text>
                      </View>
                      <Switch
                        value={on}
                        onValueChange={() => toggleVis(item.key)}
                        trackColor={{ false: theme.surface, true: theme.accentBorder }}
                        thumbColor={on ? theme.accent : theme.textMuted}
                      />
                    </View>
                  );
                })}
              </SurfaceCard>
            </>
          )}
        </ScrollView>
        </AnimatedScene>
      </SafeAreaView>
      </BlurTargetProvider>
      {aiOpen && (
        <AiAssistantModal
          entries={all.filter((e) => e.day === dayKey())}
          all={all}
          day={dayKey()}
          recovery={calcMuscleRecovery(all, Date.now(), exercises)}
          initialTab="config"
          save={save}
          onClose={() => setAiOpen(false)}
        />
      )}
    </Modal>
  );
}

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.bg },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      backgroundColor: theme.useBlur ? 'rgba(10,14,20,0.45)' : theme.bg,
    },
    backBtn: { flexDirection: 'row', alignItems: 'center', minHeight: 44, minWidth: 86, gap: 3 },
    backTxt: { color: theme.accent, fontSize: 14.5, fontWeight: '700' },
    title: { flex: 1, textAlign: 'center', color: theme.text, fontSize: 17.5, fontWeight: '800' },
    headerSpacer: { width: 86 },
    content: { padding: 16, gap: 14, paddingBottom: 34 },
    searchBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9,
      minHeight: 44,
      paddingHorizontal: 13,
      borderRadius: 14,
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
    },
    searchInput: {
      flex: 1,
      color: theme.text,
      fontSize: 14,
      paddingVertical: 8,
    },
    identityCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 13,
      padding: 15,
    },
    catCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 13,
      padding: 15,
    },
    catIcon: {
      width: 44,
      height: 44,
      borderRadius: 13,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    card: {
      backgroundColor: theme.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 16,
      gap: 12,
    },
    cardTitle: { color: theme.text, fontSize: 15.5, fontWeight: '800' },
    muted: { color: theme.textMuted, fontSize: 12.5, lineHeight: 17 },
    themeGrid: { gap: 9 },
    themeCard: { borderRadius: 14, borderWidth: 1, padding: 12, gap: 4 },
    swatchRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
    swatch: { width: 22, height: 22, borderRadius: 7, borderWidth: 1 },
    checkCircle: { marginLeft: 'auto', width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
    themeName: { fontSize: 14.5, fontWeight: '700' },
    themeSub: { fontSize: 12 },
    toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, minHeight: 52 },
    toggleBorder: { borderTopWidth: 1, borderTopColor: theme.borderSubtle },
    rowIcon: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
    rowTitle: { color: theme.text, fontSize: 14, fontWeight: '700' },
    rowDesc: { color: theme.textMuted, fontSize: 12, lineHeight: 16 },
    unitGroup: { gap: 6 },
    unitLabel: { color: theme.textMuted, fontSize: 12, fontWeight: '700' },
    segRow: { flexDirection: 'row', gap: 8 },
    segBtn: {
      flex: 1,
      minHeight: 44,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    segTxt: { fontSize: 13.5, fontWeight: '700' },
    input: {
      minHeight: 46,
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 12,
      color: theme.text,
      fontSize: 15,
    },
    actionBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      minHeight: 48,
      borderRadius: 13,
      backgroundColor: theme.accentSoft,
      borderWidth: 1,
      borderColor: theme.accentBorder,
    },
    actionTxt: { color: theme.accent, fontSize: 14, fontWeight: '800' },
  });
