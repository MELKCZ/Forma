import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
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
import type { Entry } from '@forma/domain';
import {
  analyzeExpenses,
  EXPENSE_CATEGORY_LABEL,
  type ExpenseCategory,
  type PurchaseRecord,
} from '@forma/domain/expenses';
import { formatMoney } from '@forma/domain/preferences';
import { loadAiApiKey, loadAiConfig, sendAiMessage } from './aiClient';
import { useApp } from './AppContext';
import { appAlert } from './DialogContext';
import { AppIcon } from './icons';
import { BlurTargetProvider, hexToRgba, SpringPressable, SurfaceCard } from './Motion';
import ThemeBackdrop from './ThemeBackdrop';
import type { AppTheme } from './theme';

const DAYS_CZ = ['Ne', 'Po', 'Út', 'St', 'Čt', 'Pá', 'So'];
const CAT_COLOR: Record<ExpenseCategory, string> = {
  meat: '#FB7185',
  dairy: '#38BDF8',
  fruit: '#FBBF24',
  other: '#A78BFA',
};

function shortDayLabel(iso: string): string {
  const dt = new Date(iso + 'T12:00:00');
  return DAYS_CZ[dt.getDay()] ?? iso.slice(8);
}

export default function ExpensesModal({
  purchases,
  diaryEntries,
  weeklyBudgetKc,
  today,
  onAddPurchase,
  onRemovePurchase,
  onClose,
}: {
  purchases: readonly PurchaseRecord[];
  diaryEntries: readonly Entry[];
  weeklyBudgetKc?: number;
  today: string;
  onAddPurchase: (rec: PurchaseRecord) => void;
  onRemovePurchase: (id: string) => void;
  onClose: () => void;
}): React.ReactElement {
  const { prefs, theme, diet } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const blurRef = useRef<View | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [priceDraft, setPriceDraft] = useState('');
  const [catDraft, setCatDraft] = useState<ExpenseCategory>('meat');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiAdvice, setAiAdvice] = useState('');

  const summary = useMemo(
    () => analyzeExpenses({ purchases, diaryEntries, weeklyBudgetKc, today }),
    [purchases, diaryEntries, weeklyBudgetKc, today],
  );

  const maxBarH = Math.max(10000, ...summary.dailyBars.map((b) => b.costH));

  const submitManual = () => {
    const cleanName = nameDraft.trim();
    const kc = Number(priceDraft.trim().replace(',', '.'));
    if (!cleanName || !Number.isFinite(kc) || kc <= 0) {
      appAlert('Neplatný výdaj', 'Zadej název nákupu a kladnou částku v Kč.');
      return;
    }
    onAddPurchase({
      id: `exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      day: today,
      name: cleanName.slice(0, 96),
      costH: Math.round(kc * 100),
      category: catDraft,
      source: 'manual',
    });
    setNameDraft('');
    setPriceDraft('');
    setAddOpen(false);
  };

  const runAiAnalysis = async () => {
    if (aiBusy) return;
    setAiBusy(true);
    try {
      const cfg = await loadAiConfig();
      const key = await loadAiApiKey(cfg.provider);
      const catsLine = summary.byCategory
        .map((c) => `${c.label}: ${Math.round(c.costH / 100)} Kč (${c.sharePct} %)`)
        .join(', ');
      const topLine = summary.topCostItems
        .map((it) => `${it.name} ${Math.round(it.costH / 100)} Kč`)
        .join(', ');
      if (cfg.provider === 'local' || !key.trim()) {
        const lines = [
          `Za posledních 7 dní máš zapsané nákupy za ${Math.round(summary.total7dH / 100)} Kč${summary.weeklyBudgetH !== null ? ` (limit ${Math.round(summary.weeklyBudgetH / 100)} Kč)` : ''}.`,
          catsLine ? `Největší kategorie: ${catsLine}.` : 'Zatím nemáš rozdělené kategorie.',
          ...summary.tips.map((t) => `• ${t.title}: ${t.detail}`),
        ];
        setAiAdvice(lines.join('\n'));
        return;
      }
      const res = await sendAiMessage({
        config: cfg,
        apiKey: key,
        systemPrompt: `Jsi praktický nutričně-finanční kouč v aplikaci Forma. Odpověz stručně česky (max 5 bodů), respektuj styl ${diet.shortName.cs}, udržitelné ceny v ČR.`,
        contextBlock: `Nákupy 7 dní: ${Math.round(summary.total7dH / 100)} Kč\nNákupy 30 dní: ${Math.round(summary.total30dH / 100)} Kč\nTýdenní limit: ${weeklyBudgetKc ?? 'nenastaven'}\nKategorie: ${catsLine || 'žádné'}\nNejdražší položky: ${topLine || 'žádné'}`,
        messages: [{ id: 'exp1', role: 'user', text: 'Jak můžu tyhle výdaje za jídlo snížit a zároveň zlepšit kvalitu a bílkoviny?' }],
      });
      setAiAdvice(res.reply.trim());
    } catch {
      setAiAdvice(summary.tips.map((t) => `• ${t.title}: ${t.detail}`).join('\n'));
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <BlurTargetProvider value={blurRef}>
        <SafeAreaView style={s.root} edges={['top', 'bottom']}>
          <BlurTargetView ref={blurRef} style={StyleSheet.absoluteFill} pointerEvents="none">
            <ThemeBackdrop />
          </BlurTargetView>

          <View style={s.header}>
            <Pressable onPress={onClose} style={s.backBtn} hitSlop={8}>
              <AppIcon name="chevronLeft" size={20} color={theme.accent} />
              <Text style={s.backTxt}>Zpět</Text>
            </Pressable>
            <Text style={s.title}>Výdaje za jídlo</Text>
            <Pressable onPress={() => setAddOpen((v) => !v)} style={s.addPill} hitSlop={6}>
              <AppIcon name="plus" size={14} color={theme.onAccent} strokeWidth={2.6} />
              <Text style={s.addPillTxt}>Výdaj</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={s.body} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {addOpen && (
              <SurfaceCard style={s.card}>
                <Text style={s.kicker}>PŘIDAT NÁKUP</Text>
                <TextInput
                  value={nameDraft}
                  onChangeText={setNameDraft}
                  placeholder="Např. Nákup Lidl (maso, vejce)"
                  placeholderTextColor={theme.textDim}
                  style={s.input}
                />
                <TextInput
                  value={priceDraft}
                  onChangeText={setPriceDraft}
                  keyboardType="decimal-pad"
                  placeholder="Částka v Kč"
                  placeholderTextColor={theme.textDim}
                  style={s.input}
                />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {(['meat', 'dairy', 'fruit', 'other'] as ExpenseCategory[]).map((cat) => {
                    const on = catDraft === cat;
                    return (
                      <Pressable
                        key={cat}
                        onPress={() => setCatDraft(cat)}
                        style={[
                          s.catChip,
                          on && { borderColor: CAT_COLOR[cat], backgroundColor: hexToRgba(CAT_COLOR[cat], 0.2) },
                        ]}
                      >
                        <Text style={[s.catChipTxt, on && { color: theme.text }]}>
                          {EXPENSE_CATEGORY_LABEL[cat]}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <SpringPressable style={s.primBtn} onPress={submitManual}>
                  <Text style={s.primTxt}>Započítat do výdajů</Text>
                </SpringPressable>
              </SurfaceCard>
            )}

            {/* Totals Row (Purchase vs Consumed separated per AGENTS.md) */}
            <View style={s.row3}>
              <SurfaceCard style={s.statTile}>
                <Text style={s.statLbl}>Nákupy 7 dní</Text>
                <Text style={[s.statVal, { color: theme.pantryAccent }]} numberOfLines={1}>
                  {formatMoney(summary.total7dH, prefs.units, prefs.locale)}
                </Text>
              </SurfaceCard>
              <SurfaceCard style={s.statTile}>
                <Text style={s.statLbl}>Nákupy 30 dní</Text>
                <Text style={s.statVal} numberOfLines={1}>
                  {formatMoney(summary.total30dH, prefs.units, prefs.locale)}
                </Text>
              </SurfaceCard>
            </View>

            <SurfaceCard style={s.miniRowCard}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.statLbl}>Spotřeba porcí v deníku (7 dní)</Text>
                <Text style={s.muted} numberOfLines={1}>
                  Odděleno od skutečných plateb za celá balení
                </Text>
              </View>
              <Text style={s.statVal} numberOfLines={1}>
                {summary.diaryConsumed7dH !== null
                  ? formatMoney(summary.diaryConsumed7dH, prefs.units, prefs.locale)
                  : '—'}
              </Text>
            </SurfaceCard>

            {/* 7-Day Spending Bar Chart */}
            <SurfaceCard style={s.card}>
              <View style={s.rowBetween}>
                <Text style={s.kicker}>NÁKUPY ZA POSLEDNÍCH 7 DNÍ</Text>
                {summary.weeklyBudgetH !== null && (
                  <Text
                    style={{
                      fontSize: 11.5,
                      fontWeight: '800',
                      color: (summary.budgetDeltaH ?? 0) >= 0 ? theme.recoveryFresh : theme.danger,
                    }}
                  >
                    {(summary.budgetDeltaH ?? 0) >= 0
                      ? `Zbývá ${Math.round((summary.budgetDeltaH ?? 0) / 100)} Kč`
                      : `Nad limit +${Math.round(Math.abs(summary.budgetDeltaH ?? 0) / 100)} Kč`}
                  </Text>
                )}
              </View>
              <View style={s.chartRow}>
                {summary.dailyBars.map((b) => {
                  const pct = b.costH > 0 ? Math.min(100, Math.round((b.costH / maxBarH) * 100)) : 0;
                  return (
                    <View key={b.day} style={s.barCol}>
                      <Text style={s.barTopVal} numberOfLines={1}>
                        {b.costH > 0 ? `${Math.round(b.costH / 100)}` : '—'}
                      </Text>
                      <View style={s.barTrackV}>
                        <View
                          style={[
                            s.barFillV,
                            {
                              height: `${Math.max(b.costH > 0 ? 10 : 0, pct)}%`,
                              backgroundColor: theme.pantryAccent,
                            },
                          ]}
                        />
                      </View>
                      <Text style={s.barDay}>{shortDayLabel(b.day)}</Text>
                    </View>
                  );
                })}
              </View>
            </SurfaceCard>

            {/* Category Breakdown */}
            {summary.byCategory.length > 0 && (
              <SurfaceCard style={s.card}>
                <Text style={s.kicker}>KATEGORIE (7 DNÍ)</Text>
                {summary.byCategory.map((c) => (
                  <View key={c.category} style={{ gap: 4 }}>
                    <View style={s.rowBetween}>
                      <Text style={s.itemName}>{c.label}</Text>
                      <Text style={s.itemVal}>
                        {formatMoney(c.costH, prefs.units, prefs.locale)} ({c.sharePct} %)
                      </Text>
                    </View>
                    <View style={s.hTrack}>
                      <View
                        style={[
                          s.hFill,
                          { width: `${Math.max(4, c.sharePct)}%`, backgroundColor: CAT_COLOR[c.category] },
                        ]}
                      />
                    </View>
                  </View>
                ))}
              </SurfaceCard>
            )}

            {/* AI Cost Optimization */}
            <SurfaceCard style={s.card}>
              <View style={s.rowBetween}>
                <Text style={s.kicker}>JAK UŠETŘIT & VYLEPŠIT</Text>
                <Pressable disabled={aiBusy} onPress={() => void runAiAnalysis()} style={s.aiBtn}>
                  {aiBusy ? (
                    <ActivityIndicator size="small" color={theme.accent} />
                  ) : (
                    <AppIcon name="sparkles" size={13} color={theme.accent} />
                  )}
                  <Text style={s.aiBtnTxt}>{aiBusy ? 'Počítám…' : 'AI analýza'}</Text>
                </Pressable>
              </View>
              {aiAdvice ? (
                <Text style={s.tipBody}>{aiAdvice}</Text>
              ) : (
                summary.tips.map((t, i) => (
                  <View key={i} style={s.tipBox}>
                    <View style={s.rowBetween}>
                      <Text style={s.tipTitle}>{t.title}</Text>
                      {t.estSaveH ? (
                        <Text style={{ color: theme.recoveryFresh, fontSize: 11.5, fontWeight: '900' }}>
                          −{Math.round(t.estSaveH / 100)} Kč
                        </Text>
                      ) : null}
                    </View>
                    <Text style={s.muted}>{t.detail}</Text>
                  </View>
                ))
              )}
            </SurfaceCard>

            {/* Recent Purchase Records */}
            <SurfaceCard style={s.card}>
              <Text style={s.kicker}>POSLEDNÍ VÝDAJE ({purchases.length})</Text>
              {purchases.length === 0 ? (
                <Text style={s.muted}>
                  Zatím žádné zapsané výdaje. Při přidání položky do spíže zapni přepínač „Započítat do výdajů“.
                </Text>
              ) : (
                [...purchases]
                  .sort((a, b) => b.day.localeCompare(a.day))
                  .slice(0, 15)
                  .map((p) => (
                    <View key={p.id} style={s.histRow}>
                      <View style={[s.catDot, { backgroundColor: CAT_COLOR[p.category] }]} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.itemName} numberOfLines={1}>{p.name}</Text>
                        <Text style={s.muted} numberOfLines={1}>
                          {p.day}{p.amountG ? ` · ${p.amountG} ${p.unit ?? 'g'}` : ''} · {EXPENSE_CATEGORY_LABEL[p.category]}
                        </Text>
                      </View>
                      <Text style={[s.itemVal, { color: theme.pantryAccent }]}>
                        {formatMoney(p.costH, prefs.units, prefs.locale)}
                      </Text>
                      <Pressable
                        hitSlop={8}
                        onPress={() => onRemovePurchase(p.id)}
                        accessibilityLabel="Smazat výdaj"
                      >
                        <AppIcon name="trash" size={14} color={theme.danger} />
                      </Pressable>
                    </View>
                  ))
              )}
            </SurfaceCard>
          </ScrollView>
        </SafeAreaView>
      </BlurTargetProvider>
    </Modal>
  );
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
      backgroundColor: theme.useBlur ? 'rgba(10,14,20,0.48)' : theme.bg,
    },
    backBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, minWidth: 64, minHeight: 38 },
    backTxt: { color: theme.accent, fontSize: 14.5, fontWeight: '700' },
    title: { color: theme.text, fontSize: 17, fontWeight: '900' },
    addPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: theme.accent,
      paddingHorizontal: 11,
      minHeight: 34,
      borderRadius: 99,
    },
    addPillTxt: { color: theme.onAccent, fontSize: 12.5, fontWeight: '900' },
    body: { padding: 14, gap: 12, paddingBottom: 34 },
    card: { padding: 15, gap: 10 },
    miniRowCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 13 },
    row3: { flexDirection: 'row', gap: 9 },
    statTile: { flex: 1, padding: 13, gap: 4 },
    statLbl: { color: theme.textMuted, fontSize: 11.5, fontWeight: '700' },
    statVal: { color: theme.text, fontSize: 18, fontWeight: '900', fontVariant: ['tabular-nums'] },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    kicker: { color: theme.accent, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.8 },
    muted: { color: theme.textMuted, fontSize: 12, lineHeight: 16 },
    input: {
      minHeight: 44,
      borderRadius: 12,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 12,
      color: theme.text,
      fontSize: 14,
    },
    catChip: {
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: 99,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceSubtle,
    },
    catChipTxt: { color: theme.textMuted, fontSize: 12, fontWeight: '700' },
    primBtn: {
      minHeight: 44,
      borderRadius: 13,
      backgroundColor: theme.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primTxt: { color: theme.onAccent, fontSize: 14, fontWeight: '900' },
    chartRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 6, height: 116, paddingTop: 6 },
    barCol: { flex: 1, alignItems: 'center', gap: 4, height: '100%' },
    barTopVal: { color: theme.textMuted, fontSize: 10, fontWeight: '700', fontVariant: ['tabular-nums'] },
    barTrackV: {
      flex: 1,
      width: '72%',
      borderRadius: 8,
      backgroundColor: theme.surfaceSubtle,
      justifyContent: 'flex-end',
      overflow: 'hidden',
    },
    barFillV: { width: '100%', borderRadius: 8 },
    barDay: { color: theme.textMuted, fontSize: 11, fontWeight: '800' },
    hTrack: { height: 7, borderRadius: 4, backgroundColor: theme.surfaceSubtle, overflow: 'hidden' },
    hFill: { height: '100%', borderRadius: 4 },
    itemName: { color: theme.text, fontSize: 13.5, fontWeight: '700' },
    itemVal: { color: theme.text, fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
    aiBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 99,
      backgroundColor: theme.accentSoft,
      borderWidth: 1,
      borderColor: theme.accentBorder,
    },
    aiBtnTxt: { color: theme.accent, fontSize: 11.5, fontWeight: '900' },
    tipBody: { color: theme.text, fontSize: 13, lineHeight: 19 },
    tipBox: {
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
      padding: 10,
      gap: 3,
    },
    tipTitle: { color: theme.text, fontSize: 13, fontWeight: '800' },
    histRow: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 4 },
    catDot: { width: 9, height: 9, borderRadius: 5 },
  });
