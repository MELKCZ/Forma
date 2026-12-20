import { appAlert } from './DialogContext';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { Draft, ScreenProps } from '@forma/domain';
import { isCzechProduct, type CatalogHit } from '@forma/domain/catalog';
import { buildLocalProductReview, classifyCatalogFood } from '@forma/domain/diets';
import { loadAiApiKey, loadAiConfig, sendAiMessage } from './aiClient';
import { useApp } from './AppContext';
import { FoodThumb, inferFoodCategory } from './FoodIllustration';
import { AppIcon } from './icons';
import { lookup, searchCatalog } from './lookup';
import { hexToRgba, LiquidGlassSheen } from './Motion';
import { MacroPieChart } from './NutritionWidgets';
import { fixedFood } from './Portion';
import type { AppTheme } from './theme';

const QUICK_BRANDS = ['Madeta', 'Milko', 'Olma', 'Kunín', 'Coca-Cola', 'Bohušovická'] as const;

export default function Catalog({ add }: ScreenProps) {
  const { prefs, theme, profile, diet } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);

  const [query, setQuery] = useState('');
  const [selectedBrand, setSelectedBrand] = useState<string | null>(null);
  const [brandFilter, setBrandFilter] = useState('');
  const [notice, setNotice] = useState('');
  const [items, setItems] = useState<CatalogHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [reviewHit, setReviewHit] = useState<CatalogHit | null>(null);
  const [reviewText, setReviewText] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewSource, setReviewSource] = useState<'local' | 'cloud'>('local');

  const openAiReview = async (hit: CatalogHit) => {
    setReviewHit(hit);
    const localTxt = buildLocalProductReview(hit, profile.dietId);
    setReviewText(localTxt);
    setReviewSource('local');
    try {
      const cfg = await loadAiConfig();
      const key = await loadAiApiKey(cfg.provider);
      if (cfg.provider === 'local' || !key.trim()) return;
      setReviewBusy(true);
      const res = await sendAiMessage({
        config: cfg,
        apiKey: key,
        systemPrompt: `Jsi nutriční asistent v aplikaci Forma. Odpověz stručně česky (max 5 vět) bez markdown tabulek. Aktivní dieta: ${diet.shortName.cs}. Nikdy nevymýšlej neznámé hodnoty.`,
        contextBlock: `Výrobek: ${hit.name}\nZnačka: ${hit.brand ?? 'neuvedena'}\nBalení: ${hit.pack ?? 'neuvedeno'}\nNOVA: ${hit.nova ?? 'neuvedeno (odhadni z názvu a upozorni že jde o odhad)'}\nSložení: ${hit.ingredients ?? 'neuvedeno'}\nKategorie: ${(hit.categories ?? []).slice(0, 8).join(', ') || 'neuvedeny'}\nNutriční údaje / 100: kcal=${hit.kcal ?? '?'}, B=${hit.protein ?? '?'} g, S=${hit.carbs ?? '?'} g, cukry=${hit.sugars ?? '?'} g, T=${hit.fat ?? '?'} g`,
        messages: [{ id: 'r1', role: 'user', text: 'Zhodnoť tento výrobek pro mou dietu, řekni proč je nebo není vhodný a doporuč 2 čistší české alternativy.' }],
      });
      if (res.reply?.trim()) {
        setReviewText(res.reply.trim());
        setReviewSource('cloud');
      }
    } catch {
      // Keep honest offline local review
    } finally {
      setReviewBusy(false);
    }
  };

  const runSearch = async (opts?: { localOnly?: boolean; brand?: string | null; q?: string }) => {
    const brand = opts?.brand !== undefined ? opts.brand : selectedBrand;
    const q = opts?.q !== undefined ? opts.q : brand ? brandFilter : query;
    setBusy(true);
    try {
      const data = await searchCatalog(q.trim(), {
        localOnly: opts?.localOnly,
        brand: brand ?? undefined,
      });
      setItems(data.items);
      setNotice(data.notice);
    } catch {
      setNotice('Výrobky se nepodařilo načíst.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void runSearch({ localOnly: true, brand: null, q: '' });
  }, []);

  const openBrand = (brand: string) => {
    setSelectedBrand(brand);
    setBrandFilter('');
    void runSearch({ brand, q: '' });
  };

  const closeBrand = () => {
    setSelectedBrand(null);
    setBrandFilter('');
    void runSearch({ localOnly: !query.trim(), brand: null, q: query });
  };

  const openProduct = async (hit: CatalogHit) => {
    setBusy(true);
    try {
      const baseDraft: Draft = hit.raw ?? {
        kind: 'food',
        name: hit.name,
        barcode: hit.code,
        brand: hit.brand,
        pack: hit.pack,
        image: hit.image,
        nova: hit.nova,
      };
      let item: Draft = baseDraft;
      if (!fixedFood(baseDraft)) {
        try {
          item = await lookup(hit.code, 'manual');
        } catch {
          item = baseDraft;
        }
      }
      const full: Draft = {
        ...item,
        name: item.name || hit.name,
        image: item.image || hit.image,
        brand: item.brand || hit.brand,
        pack: item.pack || hit.pack,
      };
      if (fixedFood(full)) {
        add('food', full);
      } else {
        // Never leave a dead click: open Editor directly with known fields pre-filled!
        add('food', {
          name: full.name,
          barcode: full.barcode,
          brand: full.brand,
          pack: full.pack,
          image: full.image,
          nova: full.nova,
          unit: full.unit ?? 'g',
          qty: 100,
          kcal: full.kcal,
          protein: full.protein,
          carbs: full.carbs,
          fat: full.fat,
          calcium: full.calcium,
          source: full.source ?? 'Open Food Facts (doplň údaje)',
        });
      }
    } catch {
      add('food', {
        name: hit.name,
        barcode: hit.code,
        brand: hit.brand,
        pack: hit.pack,
        image: hit.image,
        qty: 100,
        unit: 'g',
      });
    } finally {
      setBusy(false);
    }
  };

  const cachedBrands = useMemo(() => {
    const set = new Set<string>(QUICK_BRANDS);
    for (const item of items) {
      if (item.brand) set.add(item.brand);
    }
    return Array.from(set).slice(0, 12);
  }, [items]);

  return (
    <View style={s.root}>
      {selectedBrand ? (
        <View style={s.brandHeader}>
          <Pressable onPress={closeBrand} style={s.backBtn} accessibilityRole="button">
            <AppIcon name="chevronLeft" size={20} color={theme.accent} />
            <Text style={s.backTxt}>Katalog</Text>
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={s.brandTitle} numberOfLines={1}>
              {selectedBrand}
            </Text>
            <Text style={s.metaTxt}>Varianty, objemy a příchutě zvlášť</Text>
          </View>
        </View>
      ) : null}

      <View style={s.searchRow}>
        <View style={s.inputWrap}>
          <AppIcon name="search" size={16} color={theme.textMuted} />
          <TextInput
            value={selectedBrand ? brandFilter : query}
            onChangeText={selectedBrand ? setBrandFilter : setQuery}
            onSubmitEditing={() => {
              if (!busy) void runSearch();
            }}
            returnKeyType="search"
            maxLength={96}
            placeholder={
              selectedBrand
                ? `Filtrovat varianty (${selectedBrand})…`
                : 'Výrobek nebo značka (ČR prioritně)'
            }
            placeholderTextColor={theme.textDim}
            style={s.input}
          />
        </View>
        <Pressable
          disabled={busy}
          style={s.searchBtn}
          onPress={() => void runSearch()}
          accessibilityRole="button"
        >
          <Text style={s.searchBtnTxt}>Hledat</Text>
        </Pressable>
      </View>

      {!selectedBrand && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.brandRail}
          style={{ flexGrow: 0 }}
        >
          {cachedBrands.map((brand) => (
            <Pressable
              key={brand}
              onPress={() => openBrand(brand)}
              style={s.brandChip}
              accessibilityRole="button"
            >
              <Text style={s.brandChipTxt}>{brand}</Text>
              <AppIcon name="chevronRight" size={12} color={theme.accent} />
            </Pressable>
          ))}
        </ScrollView>
      )}

      <View style={s.statusRow}>
        <Text style={s.attrTxt}>Open Food Facts · data ODbL · fotky CC BY-SA</Text>
        {busy ? (
          <ActivityIndicator size="small" color={theme.accent} />
        ) : (
          <Text style={s.noticeTxt} numberOfLines={1}>
            {notice}
          </Text>
        )}
      </View>

      <FlatList
        keyboardShouldPersistTaps="handled"
        data={items}
        keyExtractor={(d) => d.code}
        numColumns={2}
        columnWrapperStyle={s.columnWrap}
        contentContainerStyle={s.listContent}
        ListEmptyComponent={
          busy ? null : (
            <View style={s.emptyBox}>
              <AppIcon name="search" size={26} color={theme.textDim} />
              <Text style={s.emptyTitle}>Zatím žádné položky</Text>
              <Text style={s.metaTxt}>
                Zadej alespoň dva znaky, vyber výrobce výše nebo naskenuj čárový kód.
              </Text>
            </View>
          )
        }
        renderItem={({ item }) => {
          const cz = isCzechProduct(item);
          const verdict = classifyCatalogFood(item, profile.dietId);
          const hasMacros =
            item.protein !== undefined || item.carbs !== undefined || item.fat !== undefined;
          const badgeColor =
            verdict.verdict === 'avoid'
              ? theme.danger
              : verdict.verdict === 'caution'
                ? theme.warn
                : theme.recoveryFresh;
          const badgeBg =
            verdict.verdict === 'avoid'
              ? theme.dangerBg
              : verdict.verdict === 'caution'
                ? hexToRgba(theme.warn, 0.16)
                : hexToRgba(theme.recoveryFresh, 0.15);
          return (
            <Pressable
              disabled={busy}
              style={({ pressed }) => [s.card, pressed && { opacity: 0.85 }]}
              onPress={() => void openProduct(item)}
            >
              <View style={s.thumbWrap}>
                <FoodThumb
                  image={item.image}
                  category={inferFoodCategory(item.name)}
                  size={104}
                />
                <View style={s.badgeOverlay}>
                  {cz && (
                    <View style={s.czBadge}>
                      <Text style={s.czBadgeTxt}>ČR</Text>
                    </View>
                  )}
                  {item.pack && (
                    <View style={s.packBadge}>
                      <Text style={s.packBadgeTxt} numberOfLines={1}>
                        {item.pack}
                      </Text>
                    </View>
                  )}
                </View>
              </View>

              <Text numberOfLines={2} style={s.cardName}>
                {item.name}
              </Text>

              {hasMacros && (
                <View style={s.macroMiniRow}>
                  <MacroPieChart
                    size="sm"
                    proteinG={item.protein ?? 0}
                    carbsG={item.carbs ?? 0}
                    fatG={item.fat ?? 0}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={s.kcalTxt}>
                      {item.kcal !== undefined ? `${Math.round(item.kcal)} kcal` : '—'}
                    </Text>
                    <Text style={s.metaTxt}>na 100 {item.unit ?? 'g'}</Text>
                  </View>
                </View>
              )}

              {item.brand && !selectedBrand && (
                <Pressable
                  onPress={(e) => {
                    e.stopPropagation();
                    openBrand(item.brand!);
                  }}
                  style={s.manufacturerBtn}
                  accessibilityRole="button"
                >
                  <Text style={s.manufacturerTxt} numberOfLines={1}>
                    {item.brand}
                  </Text>
                  <AppIcon name="chevronRight" size={12} color={theme.accent} />
                </Pressable>
              )}

              <View style={s.cardFootRow}>
                {prefs.visibility.primalAlerts && verdict.verdict !== 'unknown' ? (
                  <View style={[s.novaWarn, { backgroundColor: badgeBg, flexShrink: 1 }]}>
                    <AppIcon
                      name={verdict.verdict === 'clean' ? 'check' : 'alert'}
                      size={11}
                      color={badgeColor}
                    />
                    <Text style={[s.novaWarnTxt, { color: badgeColor }]} numberOfLines={1}>
                      {verdict.badge}
                    </Text>
                  </View>
                ) : (
                  <View />
                )}
                <Pressable
                  hitSlop={6}
                  onPress={(e) => {
                    e.stopPropagation();
                    void openAiReview(item);
                  }}
                  style={s.aiChipBtn}
                  accessibilityLabel="AI hodnocení výrobku"
                >
                  <AppIcon name="sparkles" size={11} color={theme.accent} />
                  <Text style={s.aiChipTxt}>AI</Text>
                </Pressable>
              </View>
            </Pressable>
          );
        }}
      />

      <Modal
        visible={Boolean(reviewHit)}
        transparent
        animationType="slide"
        onRequestClose={() => setReviewHit(null)}
      >
        <Pressable style={s.modalBg} onPress={() => setReviewHit(null)}>
          <Pressable style={s.modalSheet} onPress={() => {}}>
            <LiquidGlassSheen radius={28} tint={theme.accent} strength={0.7} />
            <View style={s.sheetHandle} />
            {reviewHit && (() => {
              const v = classifyCatalogFood(reviewHit, profile.dietId);
              const vCol =
                v.verdict === 'avoid'
                  ? theme.danger
                  : v.verdict === 'caution'
                    ? theme.warn
                    : v.verdict === 'clean'
                      ? theme.recoveryFresh
                      : theme.textMuted;
              return (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <FoodThumb
                      image={reviewHit.image}
                      category={inferFoodCategory(reviewHit.name)}
                      size={52}
                    />
                    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                      <Text style={s.reviewTitle} numberOfLines={2}>{reviewHit.name}</Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <View style={[s.novaWarn, { backgroundColor: hexToRgba(vCol, 0.16) }]}>
                          <Text style={[s.novaWarnTxt, { color: vCol }]}>
                            {v.badge}{v.inferred ? ' · odhad' : ''}
                          </Text>
                        </View>
                        <Text style={s.metaTxt}>
                          {reviewSource === 'cloud' ? 'Cloud AI' : 'Rychlý offline rozbor'}
                        </Text>
                      </View>
                    </View>
                    <Pressable onPress={() => setReviewHit(null)} hitSlop={8}>
                      <AppIcon name="close" size={20} color={theme.textMuted} />
                    </Pressable>
                  </View>
                  <ScrollView style={{ maxHeight: 280 }} contentContainerStyle={{ gap: 8 }}>
                    {reviewBusy ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 }}>
                        <ActivityIndicator size="small" color={theme.accent} />
                        <Text style={s.metaTxt}>Upřesňuji hodnocení přes AI…</Text>
                      </View>
                    ) : null}
                    <Text style={s.reviewBody}>{reviewText}</Text>
                  </ScrollView>
                  <Pressable
                    style={s.searchBtn}
                    onPress={() => {
                      const hit = reviewHit;
                      setReviewHit(null);
                      void openProduct(hit);
                    }}
                  >
                    <Text style={[s.searchBtnTxt, { textAlign: 'center' }]}>Otevřít a zapsat do deníku</Text>
                  </Pressable>
                </>
              );
            })()}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent', paddingHorizontal: 16, gap: 10 },
    brandHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: theme.card,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    backBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      minHeight: 38,
      paddingRight: 8,
    },
    backTxt: { color: theme.accent, fontWeight: '700', fontSize: 13.5 },
    brandTitle: { color: theme.text, fontSize: 17, fontWeight: '800' },
    searchRow: { flexDirection: 'row', gap: 8 },
    inputWrap: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: theme.card,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 12,
      minHeight: 48,
    },
    input: { flex: 1, color: theme.text, fontSize: 14.5, paddingVertical: 8 },
    searchBtn: {
      paddingHorizontal: 16,
      backgroundColor: theme.accent,
      borderRadius: 14,
      justifyContent: 'center',
      minHeight: 48,
    },
    searchBtnTxt: { fontWeight: '800', color: theme.onAccent, fontSize: 14 },
    brandRail: { gap: 7, paddingVertical: 2 },
    brandChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 99,
      paddingHorizontal: 12,
      paddingVertical: 7,
    },
    brandChipTxt: { color: theme.text, fontSize: 12.5, fontWeight: '700' },
    statusRow: { gap: 3 },
    attrTxt: { color: theme.textDim, fontSize: 11 },
    noticeTxt: { color: theme.text, fontSize: 12.5, fontWeight: '700' },
    columnWrap: { gap: 10 },
    listContent: { paddingBottom: 32, gap: 10 },
    card: {
      width: '48.5%',
      backgroundColor: theme.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 10,
      gap: 7,
    },
    thumbWrap: {
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 12,
      paddingVertical: 8,
      position: 'relative',
    },
    badgeOverlay: {
      position: 'absolute',
      top: 6,
      left: 6,
      right: 6,
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: 4,
    },
    czBadge: {
      backgroundColor: theme.accent,
      borderRadius: 6,
      paddingHorizontal: 6,
      paddingVertical: 2,
    },
    czBadgeTxt: { color: theme.onAccent, fontSize: 10, fontWeight: '900' },
    packBadge: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 6,
      paddingHorizontal: 6,
      paddingVertical: 2,
      maxWidth: '72%',
    },
    packBadgeTxt: { color: theme.text, fontSize: 10, fontWeight: '700' },
    cardName: { fontSize: 13.5, fontWeight: '700', color: theme.text, lineHeight: 17, minHeight: 34 },
    macroMiniRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    kcalTxt: { color: theme.text, fontSize: 12.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
    metaTxt: { color: theme.textMuted, fontSize: 11 },
    manufacturerBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: theme.accentSoft,
      borderWidth: 1,
      borderColor: theme.accentBorder,
      borderRadius: 9,
      paddingHorizontal: 8,
      paddingVertical: 5,
    },
    manufacturerTxt: { flex: 1, color: theme.accent, fontSize: 11.5, fontWeight: '700' },
    novaWarn: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: theme.dangerBg,
      borderRadius: 6,
      paddingHorizontal: 6,
      paddingVertical: 2,
    },
    novaWarnTxt: { color: theme.danger, fontSize: 10.5, fontWeight: '800' },
    cardFootRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 'auto' },
    aiChipBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 99,
      backgroundColor: theme.accentSoft,
      borderWidth: 1,
      borderColor: theme.accentBorder,
    },
    aiChipTxt: { color: theme.accent, fontSize: 10.5, fontWeight: '900' },
    modalBg: { flex: 1, backgroundColor: 'rgba(2, 6, 12, 0.80)', justifyContent: 'flex-end' },
    modalSheet: {
      backgroundColor: hexToRgba(theme.modalSurface, 0.96),
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      padding: 18,
      gap: 12,
      borderTopWidth: 1.2,
      borderTopColor: 'rgba(255,255,255,0.42)',
      overflow: 'hidden',
    },
    sheetHandle: {
      width: 38,
      height: 4,
      borderRadius: 2,
      backgroundColor: 'rgba(255,255,255,0.28)',
      alignSelf: 'center',
    },
    reviewTitle: { color: theme.text, fontSize: 16, fontWeight: '900' },
    reviewBody: { color: theme.text, fontSize: 13.5, lineHeight: 20 },
    emptyBox: {
      marginTop: 24,
      backgroundColor: theme.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 24,
      alignItems: 'center',
      gap: 8,
    },
    emptyTitle: { color: theme.text, fontSize: 15, fontWeight: '700' },
  });
