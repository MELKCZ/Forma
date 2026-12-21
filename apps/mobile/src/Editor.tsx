import { appAlert } from './DialogContext';
import React, { useMemo, useRef, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { BlurTargetView } from 'expo-blur';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { File, Paths } from 'expo-file-system';
import type { Draft, Entry, ScreenProps } from '@forma/domain';
import { isCloudConfigured, uploadPhotoToCloud } from './cloud';
import { predictFoodNutrition, type FoodPrediction } from '@forma/domain/foodEstimate';
import { parseInput, validate } from '@forma/domain/journal';
import {
  createCustomMealCategory,
  CUSTOM_MEAL_COLORS,
  CUSTOM_MEAL_ICONS,
  getAllMealCategories,
  suggestMealCategoryByHour,
  type MealCategoryDef,
  type MealCategoryIcon,
} from '@forma/domain/mealCategories';
import { energyUnitLabel, formatDecimal, formatEnergyValue } from '@forma/domain/preferences';
import { useApp } from './AppContext';
import { AppIcon } from './icons';
import {
  BlurTargetProvider,
  hexToRgba,
  LiquidSegmentControl,
  SpringPressable,
  SurfaceCard,
} from './Motion';
import { MacroPieChart } from './NutritionWidgets';
import Portion, { fixedFood } from './Portion';
import ThemeBackdrop from './ThemeBackdrop';
import type { AppTheme } from './theme';

type Props = {
  initial: Draft;
  day: string;
  history?: readonly Entry[];
  save: ScreenProps['save'];
  remove: ScreenProps['remove'];
  close: () => void;
};

type FieldProps = {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  keyboardType?: 'default' | 'decimal-pad' | 'number-pad';
  maxLength?: number;
  editable?: boolean;
  theme: AppTheme;
  styles: ReturnType<typeof makeStyles>;
};

const TITLES: Record<Draft['kind'], string> = {
  template: 'Šablona',
  planner: 'Plán',
  mobility: 'Mobilita',
  food: 'Jídlo',
  set: 'Série',
  height: 'Výška',
  mass: 'Hmotnost',
  sleep: 'Spánek',
  workout: 'Trénink',
};

const fmt = (v?: number): string => (v === undefined ? '' : String(v));

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType = 'decimal-pad',
  maxLength = 16,
  editable = true,
  theme,
  styles,
}: FieldProps) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={theme.textDim}
        keyboardType={keyboardType}
        maxLength={maxLength}
        editable={editable}
        accessibilityLabel={label}
        returnKeyType="done"
      />
    </View>
  );
}

function Segment<T extends string>({
  options,
  value,
  onChange,
  disabled,
  styles,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  disabled: boolean;
  styles: ReturnType<typeof makeStyles>;
}) {
  return (
    <View style={styles.segRow}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            style={[styles.segBtn, active && styles.segActive]}
            onPress={() => onChange(opt.value)}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={opt.label}
            accessibilityState={{ selected: active, disabled }}
          >
            <Text style={[styles.segTxt, active && styles.segTxtActive]}>{opt.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function Editor({ initial, day, history, save, remove, close }: Props) {
  const { prefs, theme, updatePrefs, cloudSession, t } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);

  const mealCategories = useMemo(
    () => getAllMealCategories(prefs.mealCategories),
    [prefs.mealCategories],
  );
  const [mealCategory, setMealCategory] = useState<string>(
    () => initial.mealCategory ?? suggestMealCategoryByHour(new Date().getHours()),
  );
  const [creatingCat, setCreatingCat] = useState(false);
  const [newCatLabel, setNewCatLabel] = useState('');
  const [newCatIcon, setNewCatIcon] = useState<MealCategoryIcon>('zap');
  const [newCatColor, setNewCatColor] = useState<string>(CUSTOM_MEAL_COLORS[0]);

  const handleAddCustomCategory = async () => {
    try {
      const created = createCustomMealCategory(newCatLabel, newCatIcon, newCatColor, prefs.mealCategories);
      const nextCustom = [...(prefs.mealCategories ?? []), created];
      await updatePrefs((p) => ({ ...p, mealCategories: nextCustom }));
      setMealCategory(created.id);
      setNewCatLabel('');
      setCreatingCat(false);
    } catch (err) {
      appAlert('Kategorie jídla', err instanceof Error ? err.message : 'Kategorii nelze přidat.');
    }
  };

  const handleRemoveCustomCategory = (cat: MealCategoryDef) => {
    if (cat.builtIn) return;
    appAlert('Odebrat kategorii?', `Opravdu odebrat vlastní kategorii „${cat.label}“? Zapsaná jídla zůstanou zachována.`, [
      { text: 'Zrušit', style: 'cancel' },
      {
        text: 'Odebrat',
        style: 'destructive',
        onPress: () => {
          const nextCustom = (prefs.mealCategories ?? []).filter((c) => c.id !== cat.id);
          void updatePrefs((p) => ({ ...p, mealCategories: nextCustom }));
          if (mealCategory === cat.id) setMealCategory('snack');
        },
      },
    ]);
  };

  const fixed = fixedFood(initial);
  const isEdit = Boolean(initial.id);
  const isMeasure = initial.kind === 'height' || initial.kind === 'mass' || initial.kind === 'sleep';
  const busyRef = useRef(false);
  const blurRef = useRef<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [appliedSource, setAppliedSource] = useState<string | undefined>(initial.source);
  const [selectedPredId, setSelectedPredId] = useState<string | null>(null);

  const [name, setName] = useState(initial.name ?? '');
  const [foodImage, setFoodImage] = useState<string | undefined>(initial.image);
  const [showMicros, setShowMicros] = useState(false);
  const [camOpen, setCamOpen] = useState(false);
  const [camReady, setCamReady] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const camRef = useRef<CameraView | null>(null);

  const saveFoodPhotoUri = (srcUri: string, rawName = 'food.jpg') => {
    if (isCloudConfigured() && cloudSession) {
      setBusy(true);
      void uploadPhotoToCloud(srcUri, 'food', 'private')
        .then((r2Url) => setFoodImage(r2Url))
        .catch(() => {
          const rawExt = (rawName.split('.').pop() ?? 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
          const ext = ['jpg', 'jpeg', 'png', 'webp', 'heic'].includes(rawExt) ? rawExt : 'jpg';
          const fileName = `forma_food_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
          const dst = new File(Paths.document, fileName);
          new File(srcUri).copy(dst);
          setFoodImage(dst.uri);
        })
        .finally(() => setBusy(false));
      return;
    }
    const rawExt = (rawName.split('.').pop() ?? 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
    const ext = ['jpg', 'jpeg', 'png', 'webp', 'heic'].includes(rawExt) ? rawExt : 'jpg';
    const fileName = `forma_food_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
    const dst = new File(Paths.document, fileName);
    new File(srcUri).copy(dst);
    setFoodImage(dst.uri);
  };

  const pickFoodPhoto = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.8,
      });
      if (res.canceled || !res.assets?.[0]) return;
      saveFoodPhotoUri(res.assets[0].uri, res.assets[0].fileName ?? 'food.jpg');
    } catch {
      appAlert('Fotku nešlo načíst.');
    }
  };

  const openFoodCamera = async () => {
    if (!permission?.granted) {
      const next = await requestPermission();
      if (!next.granted) {
        appAlert('Kamera není povolená', 'Povol přístup ke kameře v nastavení.');
        return;
      }
    }
    setCamReady(false);
    setCamOpen(true);
  };

  const snapFoodPhoto = async () => {
    if (!camRef.current || !camReady) return;
    try {
      const snap = await camRef.current.takePictureAsync({ quality: 0.75 });
      if (snap?.uri) {
        saveFoodPhotoUri(snap.uri, 'food.jpg');
        setCamOpen(false);
      }
    } catch {
      appAlert('Fotku nešlo pořídit.');
    }
  };
  const [qty, setQty] = useState(fmt(initial.qty));
  const [unit, setUnit] = useState<'g' | 'ml'>(initial.unit ?? 'g');
  const [kcal, setKcal] = useState(fmt(initial.kcal));
  const [protein, setProtein] = useState(fmt(initial.protein));
  const [carbs, setCarbs] = useState(fmt(initial.carbs));
  const [fat, setFat] = useState(fmt(initial.fat));
  const [calcium, setCalcium] = useState(fmt(initial.calcium));
  const micros = [
    ['vitaminD', 'Vitamin D (µg)'],
    ['magnesium', 'Hořčík (mg)'],
    ['zinc', 'Zinek (mg)'],
    ['iron', 'Železo (mg)'],
    ['phosphorus', 'Fosfor (mg)'],
  ] as const;
  const [extra, setExtra] = useState(() => micros.map(([key]) => fmt(initial[key])));
  const [cost, setCost] = useState(initial.cost === undefined ? '' : String(initial.cost / 100));

  const [setType, changeType] = useState(initial.setType ?? 'normal');
  const timed = setType === 'timed' || setType === 'cardio';
  const [duration, setDuration] = useState(fmt(initial.seconds));
  const [distance, setDistance] = useState(fmt(initial.km));
  const [kg, setKg] = useState(fmt(initial.kg));
  const [reps, setReps] = useState(fmt(initial.reps));
  const [rpe, setRpe] = useState(fmt(initial.rpe));
  const [rest, setRest] = useState(
    initial.rest !== undefined ? String(initial.rest) : isEdit ? '' : '90',
  );

  const [value, setValue] = useState(fmt(initial.value));
  const [period, setPeriod] = useState<'am' | 'pm'>(initial.period ?? 'am');
  const [minutesAwake, setMinutesAwake] = useState(fmt(initial.minutesAwake));

  const parsedQty = useMemo(() => {
    try {
      return parseInput(qty);
    } catch {
      return undefined;
    }
  }, [qty]);

  const predictions = useMemo<FoodPrediction[]>(() => {
    if (initial.kind !== 'food' || fixed) return [];
    return predictFoodNutrition(name, parsedQty, unit, history);
  }, [initial.kind, fixed, name, parsedQty, unit, history]);

  const activePrediction = useMemo<FoodPrediction | undefined>(() => {
    if (predictions.length === 0) return undefined;
    return predictions.find((p) => p.id === selectedPredId) ?? predictions[0];
  }, [predictions, selectedPredId]);

  const applyPrediction = (pred: FoodPrediction) => {
    setUnit(pred.unit);
    if (!qty.trim()) setQty('100');
    setKcal(String(pred.per100.kcal));
    setProtein(String(pred.per100.protein));
    setCarbs(String(pred.per100.carbs));
    setFat(String(pred.per100.fat));
    setCalcium(pred.per100.calcium !== undefined ? String(pred.per100.calcium) : '');
    setExtra(
      micros.map(([key]) => {
        const val = pred.per100[key];
        return val !== undefined ? String(val) : '';
      }),
    );
    setAppliedSource(
      pred.origin === 'history'
        ? `Z tvého deníku · ${pred.label}`
        : `Odhad podle názvu · ${pred.label}`,
    );
  };

  const safeClose = () => {
    if (!busyRef.current) close();
  };

  const buildDraft = (): Draft => {
    const base: Draft = {
      ...(initial.id ? { id: initial.id } : {}),
      kind: initial.kind,
      settings: initial.settings,
      name: isMeasure ? initial.name.trim() || TITLES[initial.kind] : name.trim(),
    };
    if (initial.kind === 'food') {
      const rawCost = parseInput(cost);
      if (fixed) {
        return {
          ...initial,
          qty: parseInput(qty),
          mealCategory,
          cost: rawCost === undefined ? undefined : Math.round(rawCost * 100),
        };
      }
      return {
        ...base,
        qty: parseInput(qty),
        unit,
        mealCategory,
        kcal: parseInput(kcal),
        protein: parseInput(protein),
        carbs: parseInput(carbs),
        fat: parseInput(fat),
        calcium: parseInput(calcium),
        barcode: initial.barcode,
        source: appliedSource ?? initial.source,
        nova: initial.nova,
        ingredients: initial.ingredients,
        image: foodImage,
        ...Object.fromEntries(micros.map(([key], i) => [key, parseInput(extra[i])])),
        cost: rawCost === undefined ? undefined : Math.round(rawCost * 100),
      };
    }
    if (initial.kind === 'set') {
      const restSec = parseInput(rest);
      const deadline = isEdit
        ? initial.deadline
        : restSec !== undefined && restSec > 0
          ? Date.now() + Math.round(restSec * 1000)
          : undefined;
      return {
        ...base,
        setType,
        seconds: timed ? parseInput(duration) : undefined,
        km: setType === 'cardio' ? parseInput(distance) : undefined,
        kg: timed ? undefined : parseInput(kg),
        reps: timed ? undefined : parseInput(reps),
        rpe: parseInput(rpe),
        rest: restSec,
        deadline,
        session: initial.session,
      };
    }
    if (initial.kind === 'workout') return { ...base, ended: initial.ended, moves: initial.moves };
    if (initial.kind === 'height') {
      return { ...base, value: parseInput(value), period, minutesAwake: parseInput(minutesAwake) };
    }
    return { ...base, value: parseInput(value) };
  };

  const onSave = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const draft = buildDraft();
      validate(draft);
      await save(draft);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nepodařilo se uložit záznam.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const onRemove = () => {
    const id = initial.id;
    if (!id || busyRef.current) return;
    appAlert('Smazat záznam?', 'Záznam bude trvale odstraněn.', [
      { text: t('cancel'), style: 'cancel' },
      {
        text: 'Smazat',
        style: 'destructive',
        onPress: async () => {
          if (busyRef.current) return;
          busyRef.current = true;
          setBusy(true);
          setError(null);
          try {
            await remove(id);
            close();
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Nepodařilo se smazat záznam.');
          } finally {
            busyRef.current = false;
            setBusy(false);
          }
        },
      },
    ]);
  };

  const unknownPlaceholder = t('unknown');

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={safeClose}>
      <BlurTargetProvider value={blurRef}>
        <SafeAreaView style={s.root} edges={['top', 'bottom']}>
          <BlurTargetView ref={blurRef} style={StyleSheet.absoluteFill} pointerEvents="none">
            <ThemeBackdrop />
          </BlurTargetView>
          <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
            <View style={s.header}>
              <Pressable style={s.cancelBtn} onPress={safeClose} disabled={busy} accessibilityRole="button">
                <AppIcon name="chevronLeft" size={20} color={theme.accent} />
                <Text style={s.cancelTxt}>{t('cancel')}</Text>
              </Pressable>
              <View style={s.titleBox}>
                <Text style={s.title}>{(isEdit ? 'Upravit: ' : '') + TITLES[initial.kind]}</Text>
                <Text style={s.subtitle}>{day}</Text>
              </View>
              <View style={s.headerSpacer} />
            </View>
            <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {initial.kind === 'food' ? (
                <>
                  <SurfaceCard style={s.card} inModal>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Text style={s.section}>Kategorie jídla</Text>
                      <Pressable
                        onPress={() => setCreatingCat((v) => !v)}
                        style={s.catNewToggle}
                        hitSlop={6}
                      >
                        <AppIcon name={creatingCat ? 'close' : 'plus'} size={12} color={theme.accent} strokeWidth={2.5} />
                        <Text style={s.catNewToggleTxt}>{creatingCat ? 'Zavřít' : 'Vlastní'}</Text>
                      </Pressable>
                    </View>

                    <View style={s.catChipWrap}>
                      {mealCategories.map((cat) => {
                        const on = mealCategory === cat.id;
                        return (
                          <Pressable
                            key={cat.id}
                            onPress={() => setMealCategory(cat.id)}
                            onLongPress={() => {
                              if (!cat.builtIn) handleRemoveCustomCategory(cat);
                            }}
                            style={[
                              s.catChip,
                              {
                                borderColor: on ? cat.color : theme.border,
                                backgroundColor: on ? hexToRgba(cat.color, 0.2) : theme.surfaceSubtle,
                              },
                            ]}
                            accessibilityRole="button"
                            accessibilityState={{ selected: on }}
                          >
                            <View style={[s.catChipDot, { backgroundColor: hexToRgba(cat.color, on ? 0.34 : 0.18) }]}>
                              <AppIcon name={cat.icon} size={13} color={cat.color} strokeWidth={2.2} />
                            </View>
                            <Text style={[s.catChipTxt, on && { color: cat.color, fontWeight: '800' }]} numberOfLines={1}>
                              {cat.label}
                            </Text>
                            {!cat.builtIn && (
                              <Pressable
                                hitSlop={8}
                                onPress={(ev) => {
                                  ev.stopPropagation();
                                  handleRemoveCustomCategory(cat);
                                }}
                                style={{ paddingLeft: 2 }}
                              >
                                <AppIcon name="close" size={11} color={theme.textDim} />
                              </Pressable>
                            )}
                          </Pressable>
                        );
                      })}
                    </View>

                    {creatingCat && (
                      <View style={s.catCreatorBox}>
                        <TextInput
                          value={newCatLabel}
                          onChangeText={setNewCatLabel}
                          placeholder="Název (např. Před tréninkem, Dezert…)"
                          placeholderTextColor={theme.textDim}
                          maxLength={28}
                          style={s.input}
                        />
                        <Text style={s.label}>Ikona</Text>
                        <View style={s.catPickerRow}>
                          {CUSTOM_MEAL_ICONS.map((ic) => {
                            const active = newCatIcon === ic;
                            return (
                              <Pressable
                                key={ic}
                                onPress={() => setNewCatIcon(ic)}
                                style={[
                                  s.catIconPick,
                                  {
                                    borderColor: active ? newCatColor : theme.border,
                                    backgroundColor: active ? hexToRgba(newCatColor, 0.22) : theme.card,
                                  },
                                ]}
                              >
                                <AppIcon name={ic} size={16} color={active ? newCatColor : theme.textMuted} />
                              </Pressable>
                            );
                          })}
                        </View>
                        <Text style={s.label}>Barva</Text>
                        <View style={s.catPickerRow}>
                          {CUSTOM_MEAL_COLORS.map((col) => {
                            const active = newCatColor === col;
                            return (
                              <Pressable
                                key={col}
                                onPress={() => setNewCatColor(col)}
                                style={[
                                  s.catColorPick,
                                  { backgroundColor: col, borderColor: active ? theme.text : 'transparent' },
                                ]}
                              >
                                {active && <AppIcon name="check" size={13} color="#FFFFFF" strokeWidth={2.8} />}
                              </Pressable>
                            );
                          })}
                        </View>
                        <SpringPressable
                          onPress={() => void handleAddCustomCategory()}
                          style={[s.catCreateBtn, { backgroundColor: newCatColor }]}
                        >
                          <AppIcon name="plus" size={15} color="#09110D" strokeWidth={2.6} />
                          <Text style={s.catCreateBtnTxt}>Přidat kategorii</Text>
                        </SpringPressable>
                      </View>
                    )}
                  </SurfaceCard>

                  <SurfaceCard style={s.card} inModal>
                    {!fixed && (
                      <View style={s.heroPhotoRow}>
                        {foodImage ? (
                          <Image source={{ uri: foodImage }} style={s.heroImg} resizeMode="cover" />
                        ) : (
                          <View style={s.heroPlaceholder}>
                            <AppIcon name="utensils" size={24} color={theme.foodAccent} />
                          </View>
                        )}
                        <View style={{ flex: 1, gap: 6 }}>
                          <Text style={s.label}>Fotka jídla (jen v telefonu)</Text>
                          <View style={{ flexDirection: 'row', gap: 7 }}>
                            <SpringPressable onPress={() => void openFoodCamera()} style={[s.photoBtn, { flex: 1, backgroundColor: theme.accentSoft, borderColor: theme.accentBorder }]}>
                              <AppIcon name="camera" size={14} color={theme.accent} />
                              <Text style={{ color: theme.accent, fontSize: 12.5, fontWeight: '800' }}>Vyfotit</Text>
                            </SpringPressable>
                            <SpringPressable onPress={() => void pickFoodPhoto()} style={[s.photoBtn, { flex: 1 }]}>
                              <AppIcon name="archive" size={14} color={theme.textMuted} />
                              <Text style={{ color: theme.text, fontSize: 12.5, fontWeight: '700' }}>Galerie</Text>
                            </SpringPressable>
                            {foodImage && (
                              <Pressable onPress={() => setFoodImage(undefined)} style={[s.photoBtn, { width: 38, backgroundColor: theme.dangerBg, borderColor: theme.dangerBorder }]}>
                                <AppIcon name="trash" size={14} color={theme.danger} />
                              </Pressable>
                            )}
                          </View>
                        </View>
                      </View>
                    )}
                    {!fixed && (
                      <Field
                        label="Název jídla"
                        value={name}
                        onChangeText={setName}
                        placeholder="Např. Hovězí steak, tvaroh, vejce…"
                        keyboardType="default"
                        maxLength={96}
                        editable={!busy}
                        theme={theme}
                        styles={s}
                      />
                    )}
                    <View style={s.row}>
                      <View style={s.flex}>
                        <Field
                          label={`Porce (${unit})`}
                          value={qty}
                          onChangeText={setQty}
                          placeholder="100"
                          editable={!busy}
                          theme={theme}
                          styles={s}
                        />
                      </View>
                      <View style={s.unitCol}>
                        <Text style={s.label}>Jednotka</Text>
                        <LiquidSegmentControl<'g' | 'ml'>
                          items={[
                            { key: 'g', label: 'g' },
                            { key: 'ml', label: 'ml' },
                          ]}
                          activeKey={unit}
                          onChange={(nextUnit) => {
                            if (!busy && !fixed) setUnit(nextUnit);
                          }}
                          compact
                          inModal
                        />
                      </View>
                    </View>
                  </SurfaceCard>

                  {fixed ? (
                    <SurfaceCard style={s.card} inModal>
                      <Portion item={initial} text={qty} />
                      <Field
                        label="Cena porce (Kč)"
                        value={cost}
                        onChangeText={setCost}
                        placeholder={unknownPlaceholder}
                        editable={!busy}
                        theme={theme}
                        styles={s}
                      />
                    </SurfaceCard>
                  ) : (
                    <>
                      {activePrediction && (
                        <SurfaceCard style={s.predCard} inModal>
                          <View style={s.predHead}>
                            <View style={s.predTitleRow}>
                              <AppIcon name="sparkles" size={14} color={theme.accent} />
                              <Text style={s.predTitle} numberOfLines={1}>Odhad porce</Text>
                            </View>
                            <Text style={s.predSource} numberOfLines={1}>
                              {activePrediction.origin === 'history' ? 'Z historie' : 'Orientační'}
                            </Text>
                          </View>

                          {predictions.length > 1 && (
                            <View style={s.predChips}>
                              {predictions.map((p) => {
                                const on = p.id === activePrediction.id;
                                return (
                                  <Pressable
                                    key={p.id}
                                    onPress={() => setSelectedPredId(p.id)}
                                    style={[s.predChip, on && s.predChipOn]}
                                    accessibilityRole="button"
                                  >
                                    <Text style={[s.predChipTxt, on && s.predChipTxtOn]} numberOfLines={1}>
                                      {p.label}
                                    </Text>
                                  </Pressable>
                                );
                              })}
                            </View>
                          )}

                          <View style={s.predBody}>
                            <MacroPieChart
                              size="sm"
                              proteinG={activePrediction.forPortion.protein}
                              carbsG={activePrediction.forPortion.carbs}
                              fatG={activePrediction.forPortion.fat}
                            />
                            <View style={s.predStatsCol}>
                              <Text style={s.predLabel} numberOfLines={1}>
                                {activePrediction.label} · {formatDecimal(activePrediction.portionQty, prefs.locale, 0)} {activePrediction.unit}
                              </Text>
                              <View style={s.predBadgeRow}>
                                <View style={[s.predBadge, { borderColor: theme.accent + '55' }]}>
                                  <AppIcon name="flame" size={12} color={theme.accent} />
                                  <Text style={s.predBadgeTxt}>
                                    {formatEnergyValue(activePrediction.forPortion.kcal, prefs.units, prefs.locale)} {energyUnitLabel(prefs.units)}
                                  </Text>
                                </View>
                                <View style={[s.predBadge, { borderColor: theme.protein + '55' }]}>
                                  <AppIcon name="protein" size={12} color={theme.protein} />
                                  <Text style={s.predBadgeTxt}>
                                    {formatDecimal(activePrediction.forPortion.protein, prefs.locale, 1)} g
                                  </Text>
                                </View>
                                <View style={[s.predBadge, { borderColor: theme.carbs + '55' }]}>
                                  <AppIcon name="carbs" size={12} color={theme.carbs} />
                                  <Text style={s.predBadgeTxt}>
                                    {formatDecimal(activePrediction.forPortion.carbs, prefs.locale, 1)} g
                                  </Text>
                                </View>
                                <View style={[s.predBadge, { borderColor: theme.fat + '55' }]}>
                                  <AppIcon name="fat" size={12} color={theme.fat} />
                                  <Text style={s.predBadgeTxt}>
                                    {formatDecimal(activePrediction.forPortion.fat, prefs.locale, 1)} g
                                  </Text>
                                </View>
                              </View>
                            </View>
                          </View>

                          <View style={s.predFoot}>
                            <Text style={s.predHint}>
                              {activePrediction.unit !== unit
                                ? `Přepne jednotku na ${activePrediction.unit}. Vyplní se až po klepnutí.`
                                : `Hodnoty na 100 ${activePrediction.unit} se vyplní až po klepnutí.`}
                            </Text>
                            <SpringPressable
                              onPress={() => applyPrediction(activePrediction)}
                              disabled={busy}
                              style={s.predApplyBtn}
                              accessibilityRole="button"
                            >
                              <Text style={s.predApplyTxt}>Použít odhad</Text>
                            </SpringPressable>
                          </View>
                        </SurfaceCard>
                      )}

                      <SurfaceCard style={s.card} inModal>
                        <Text style={s.section}>{`Hodnoty na 100 ${unit}`}</Text>
                        <View style={s.row}>
                          <View style={[s.macroBox, { borderColor: hexToRgba(theme.warn, 0.45), backgroundColor: hexToRgba(theme.warn, 0.08) }]}>
                            <View style={s.macroHead}>
                              <AppIcon name="flame" size={14} color={theme.warn} />
                              <Text style={[s.macroLbl, { color: theme.warn }]}>Energie (kcal)</Text>
                            </View>
                            <TextInput style={s.macroInput} value={kcal} onChangeText={setKcal} placeholder={unknownPlaceholder} placeholderTextColor={theme.textDim} keyboardType="decimal-pad" editable={!busy} />
                          </View>
                          <View style={[s.macroBox, { borderColor: hexToRgba(theme.protein, 0.45), backgroundColor: hexToRgba(theme.protein, 0.08) }]}>
                            <View style={s.macroHead}>
                              <AppIcon name="protein" size={14} color={theme.protein} />
                              <Text style={[s.macroLbl, { color: theme.protein }]}>Bílkoviny (g)</Text>
                            </View>
                            <TextInput style={s.macroInput} value={protein} onChangeText={setProtein} placeholder={unknownPlaceholder} placeholderTextColor={theme.textDim} keyboardType="decimal-pad" editable={!busy} />
                          </View>
                        </View>
                        <View style={s.row}>
                          <View style={[s.macroBox, { borderColor: hexToRgba(theme.carbs, 0.45), backgroundColor: hexToRgba(theme.carbs, 0.08) }]}>
                            <View style={s.macroHead}>
                              <AppIcon name="carbs" size={14} color={theme.carbs} />
                              <Text style={[s.macroLbl, { color: theme.carbs }]}>Sacharidy (g)</Text>
                            </View>
                            <TextInput style={s.macroInput} value={carbs} onChangeText={setCarbs} placeholder={unknownPlaceholder} placeholderTextColor={theme.textDim} keyboardType="decimal-pad" editable={!busy} />
                          </View>
                          <View style={[s.macroBox, { borderColor: hexToRgba(theme.fat, 0.45), backgroundColor: hexToRgba(theme.fat, 0.08) }]}>
                            <View style={s.macroHead}>
                              <AppIcon name="fat" size={14} color={theme.fat} />
                              <Text style={[s.macroLbl, { color: theme.fat }]}>Tuky (g)</Text>
                            </View>
                            <TextInput style={s.macroInput} value={fat} onChangeText={setFat} placeholder={unknownPlaceholder} placeholderTextColor={theme.textDim} keyboardType="decimal-pad" editable={!busy} />
                          </View>
                        </View>
                        <View style={s.row}>
                          <View style={[s.macroBox, { borderColor: hexToRgba(theme.calcium, 0.42), backgroundColor: hexToRgba(theme.calcium, 0.08) }]}>
                            <View style={s.macroHead}>
                              <AppIcon name="calcium" size={14} color={theme.calcium} />
                              <Text style={[s.macroLbl, { color: theme.calcium }]}>Vápník (mg)</Text>
                            </View>
                            <TextInput style={s.macroInput} value={calcium} onChangeText={setCalcium} placeholder={unknownPlaceholder} placeholderTextColor={theme.textDim} keyboardType="decimal-pad" editable={!busy} />
                          </View>
                          <View style={[s.macroBox, { borderColor: hexToRgba(theme.pantryAccent, 0.45), backgroundColor: hexToRgba(theme.pantryAccent, 0.08) }]}>
                            <View style={s.macroHead}>
                              <AppIcon name="coin" size={14} color={theme.pantryAccent} />
                              <Text style={[s.macroLbl, { color: theme.pantryAccent }]}>Cena porce (Kč)</Text>
                            </View>
                            <TextInput style={s.macroInput} value={cost} onChangeText={setCost} placeholder={unknownPlaceholder} placeholderTextColor={theme.textDim} keyboardType="decimal-pad" editable={!busy} />
                          </View>
                        </View>
                        {!!(appliedSource ?? initial.source) && (
                          <Text style={[s.label, { fontSize: 11.5 }]}>Zdroj: {appliedSource ?? initial.source} {initial.barcode ?? ''}</Text>
                        )}
                      </SurfaceCard>

                      <SurfaceCard style={s.card} inModal>
                        <Pressable
                          onPress={() => setShowMicros((v) => !v)}
                          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 2 }}
                        >
                          <Text style={s.section}>{`Další mikroživiny na 100 ${unit}`}</Text>
                          <AppIcon name={showMicros ? 'chevronUp' : 'chevronDown'} size={16} color={theme.textMuted} />
                        </Pressable>
                        {showMicros && micros.map(([key, label], i) => (
                          <Field
                            key={key}
                            label={label}
                            value={extra[i]}
                            onChangeText={(v) => setExtra((prev) => prev.map((old, j) => (j === i ? v : old)))}
                            placeholder={unknownPlaceholder}
                            theme={theme}
                            styles={s}
                          />
                        ))}
                      </SurfaceCard>
                    </>
                  )}
                </>
              ) : (
                <SurfaceCard style={s.card} inModal>
                  {!isMeasure && (
                    <Field
                      label="Název"
                      value={name}
                      onChangeText={setName}
                      placeholder={TITLES[initial.kind]}
                      keyboardType="default"
                      maxLength={96}
                      editable={!busy}
                      theme={theme}
                      styles={s}
                    />
                  )}
                  {initial.kind === 'set' && (
                    <>
                      <Text style={s.section}>Typ série</Text>
                      {(
                        [
                          [['normal', 'Pracovní'], ['warmup', 'Zahřívací'], ['drop', 'Drop set']],
                          [['failure', 'Do selhání'], ['cardio', 'Kardio'], ['timed', 'Na čas']],
                          [['left', 'Levá'], ['right', 'Pravá'], ['negative', 'Negativní']],
                        ] as const
                      ).map((row) => (
                        <Segment
                          key={row[0][0]}
                          options={row.map(([value, label]) => ({ value, label }))}
                          value={setType}
                          onChange={changeType}
                          disabled={busy}
                          styles={s}
                        />
                      ))}
                      {timed ? (
                        <View style={s.row}>
                          <View style={s.flex}>
                            <Field label="Trvání (s)" value={duration} onChangeText={setDuration} placeholder="300" editable={!busy} theme={theme} styles={s} />
                          </View>
                          {setType === 'cardio' && (
                            <View style={s.flex}>
                              <Field label="Vzdálenost (km)" value={distance} onChangeText={setDistance} placeholder="Volitelné" editable={!busy} theme={theme} styles={s} />
                            </View>
                          )}
                        </View>
                      ) : (
                        <View style={s.row}>
                          <View style={s.flex}>
                            <Field label="Váha (kg)" value={kg} onChangeText={setKg} placeholder="60" editable={!busy} theme={theme} styles={s} />
                          </View>
                          <View style={s.flex}>
                            <Field label="Opakování" value={reps} onChangeText={setReps} placeholder="8" keyboardType="number-pad" editable={!busy} theme={theme} styles={s} />
                          </View>
                        </View>
                      )}
                      <View style={s.row}>
                        <View style={s.flex}>
                          <Field label="RPE (1–10)" value={rpe} onChangeText={setRpe} placeholder="8,5" editable={!busy} theme={theme} styles={s} />
                        </View>
                        <View style={s.flex}>
                          <Field label="Pauza (s)" value={rest} onChangeText={setRest} placeholder="90" keyboardType="number-pad" editable={!busy} theme={theme} styles={s} />
                        </View>
                      </View>
                    </>
                  )}
                  {initial.kind === 'height' && (
                    <>
                      <Field label="Výška (cm)" value={value} onChangeText={setValue} placeholder="175" editable={!busy} theme={theme} styles={s} />
                      <Text style={s.label}>Doba měření</Text>
                      <Segment
                        options={[{ value: 'am', label: 'Ráno (AM)' }, { value: 'pm', label: 'Večer (PM)' }] as const}
                        value={period}
                        onChange={setPeriod}
                        disabled={busy}
                        styles={s}
                      />
                      <Field label="Minut od probuzení (volitelné)" value={minutesAwake} onChangeText={setMinutesAwake} placeholder="15" keyboardType="number-pad" editable={!busy} theme={theme} styles={s} />
                    </>
                  )}
                  {initial.kind === 'mass' && (
                    <Field label="Hmotnost (kg)" value={value} onChangeText={setValue} placeholder="72,5" editable={!busy} theme={theme} styles={s} />
                  )}
                  {initial.kind === 'sleep' && (
                    <Field label="Spánek (hodiny)" value={value} onChangeText={setValue} placeholder="7,5" editable={!busy} theme={theme} styles={s} />
                  )}
                </SurfaceCard>
              )}
              {error && (
                <Text style={s.error} accessibilityRole="alert">
                  {error}
                </Text>
              )}
              {isEdit && (
                <Pressable style={[s.delBtn, busy && s.disabled]} onPress={onRemove} disabled={busy} accessibilityRole="button">
                  <Text style={s.delTxt}>{t('deleteEntry')}</Text>
                </Pressable>
              )}
            </ScrollView>

            <View style={s.stickyFooter}>
              <SpringPressable style={[s.saveBtn, busy && s.disabled]} onPress={onSave} disabled={busy} accessibilityRole="button">
                <AppIcon name="check" size={18} color={theme.onAccent} strokeWidth={2.6} />
                <Text style={s.saveTxt}>{busy ? t('saving') : t('save')}</Text>
              </SpringPressable>
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </BlurTargetProvider>
      <Modal visible={camOpen} animationType="fade" onRequestClose={() => setCamOpen(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: '#000000' }} edges={['top', 'bottom']}>
          <CameraView ref={camRef} facing="back" style={{ flex: 1 }} onCameraReady={() => setCamReady(true)} />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingVertical: 18, backgroundColor: '#000000' }}>
            <Pressable onPress={() => setCamOpen(false)} style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: '#22262C', alignItems: 'center', justifyContent: 'center' }}>
              <AppIcon name="close" size={22} color="#FFFFFF" />
            </Pressable>
            <Pressable onPress={() => void snapFoodPhoto()} style={{ width: 70, height: 70, borderRadius: 35, borderWidth: 4, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: '#FFFFFF' }} />
            </Pressable>
            <View style={{ width: 48 }} />
          </View>
        </SafeAreaView>
      </Modal>
    </Modal>
  );
}

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: theme.bg },
    flex: { flex: 1 },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      backgroundColor: theme.useBlur ? 'rgba(10,14,20,0.52)' : theme.bg,
    },
    cancelBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 44, minWidth: 72 },
    cancelTxt: { color: theme.accent, fontSize: 15, fontWeight: '700' },
    titleBox: { flex: 1, alignItems: 'center' },
    title: { color: theme.text, fontSize: 17, fontWeight: '900' },
    subtitle: { color: theme.textMuted, fontSize: 11.5, marginTop: 1, fontWeight: '600' },
    headerSpacer: { width: 72 },
    scroll: { padding: 14, gap: 12, paddingBottom: 26 },
    card: { padding: 15, gap: 12 },
    heroPhotoRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    heroImg: { width: 66, height: 66, borderRadius: 16 },
    heroPlaceholder: {
      width: 66,
      height: 66,
      borderRadius: 16,
      backgroundColor: hexToRgba(theme.foodAccent, 0.14),
      borderWidth: 1,
      borderColor: hexToRgba(theme.foodAccent, 0.4),
      alignItems: 'center',
      justifyContent: 'center',
    },
    photoBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 38,
      borderRadius: 11,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.modalCardBg,
    },
    stickyFooter: {
      paddingHorizontal: 14,
      paddingTop: 10,
      paddingBottom: 12,
      borderTopWidth: 1,
      borderTopColor: theme.border,
      backgroundColor: theme.useBlur ? 'rgba(10,14,20,0.82)' : theme.bg,
    },
    row: { flexDirection: 'row', gap: 10 },
    unitCol: { width: 124, gap: 6 },
    field: { gap: 6 },
    label: { color: theme.textMuted, fontSize: 12.5, fontWeight: '700' },
    section: { color: theme.textMuted, fontSize: 11.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.7 },
    input: {
      minHeight: 46,
      backgroundColor: theme.modalCardBg,
      borderRadius: 13,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 14,
      color: theme.text,
      fontSize: 15.5,
      fontWeight: '600',
    },
    segRow: { flexDirection: 'row', gap: 8 },
    segBtn: {
      flex: 1,
      minHeight: 46,
      borderRadius: 12,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    segActive: { backgroundColor: theme.accent, borderColor: theme.accent },
    segTxt: { color: theme.textMuted, fontSize: 14, fontWeight: '600' },
    segTxtActive: { color: theme.onAccent, fontWeight: '700' },
    error: { color: theme.danger, backgroundColor: theme.dangerBg, borderRadius: 12, padding: 12, fontSize: 14, fontWeight: '600' },
    saveBtn: {
      minHeight: 50,
      borderRadius: 16,
      backgroundColor: theme.accent,
      flexDirection: 'row',
      gap: 7,
      alignItems: 'center',
      justifyContent: 'center',
    },
    saveTxt: { color: theme.onAccent, fontSize: 16, fontWeight: '900' },
    delBtn: {
      minHeight: 48,
      borderRadius: 14,
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.dangerBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    delTxt: { color: theme.danger, fontSize: 15, fontWeight: '700' },
    disabled: { opacity: 0.5 },
    predCard: {
      backgroundColor: theme.accentSoft,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.accentBorder,
      padding: 12,
      gap: 9,
    },
    predHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    predTitleRow: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
    predTitle: { color: theme.accent, fontSize: 12.5, fontWeight: '800', flexShrink: 1 },
    predSource: { color: theme.textMuted, fontSize: 10.5, fontWeight: '700', flexShrink: 0, backgroundColor: theme.card, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
    predChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    predChip: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 99,
      paddingHorizontal: 10,
      paddingVertical: 5,
      maxWidth: '100%',
    },
    predChipOn: { borderColor: theme.accent, backgroundColor: theme.surface },
    predChipTxt: { color: theme.textMuted, fontSize: 11.5, fontWeight: '600' },
    predChipTxtOn: { color: theme.accent, fontWeight: '700' },
    predBody: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    predStatsCol: { flex: 1, gap: 5 },
    predLabel: { color: theme.text, fontSize: 13.5, fontWeight: '700' },
    predBadgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
    predBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: theme.card,
      borderWidth: 1,
      borderRadius: 8,
      paddingHorizontal: 7,
      paddingVertical: 3,
    },
    predBadgeTxt: { color: theme.text, fontSize: 11.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
    predFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    predHint: { flex: 1, color: theme.textMuted, fontSize: 11, lineHeight: 15 },
    predApplyBtn: {
      backgroundColor: theme.accent,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    predApplyTxt: { color: theme.onAccent, fontSize: 12.5, fontWeight: '800' },
    macroBox: {
      flex: 1,
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 13,
      borderWidth: 1,
      padding: 10,
      gap: 4,
    },
    macroHead: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    macroLbl: { fontSize: 11.5, fontWeight: '800' },
    macroInput: {
      color: theme.text,
      fontSize: 18,
      fontWeight: '800',
      paddingVertical: 2,
      fontVariant: ['tabular-nums'],
    },
    catNewToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: theme.accentSoft,
      borderWidth: 1,
      borderColor: theme.accentBorder,
      borderRadius: 99,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    catNewToggleTxt: { color: theme.accent, fontSize: 11.5, fontWeight: '800' },
    catChipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
    catChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderWidth: 1.2,
      borderRadius: 99,
      paddingLeft: 5,
      paddingRight: 11,
      paddingVertical: 5,
      minHeight: 36,
    },
    catChipDot: {
      width: 24,
      height: 24,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    catChipTxt: { color: theme.text, fontSize: 12.5, fontWeight: '700' },
    catCreatorBox: {
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 12,
      gap: 9,
      marginTop: 2,
    },
    catPickerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    catIconPick: {
      width: 36,
      height: 36,
      borderRadius: 11,
      borderWidth: 1.2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    catColorPick: {
      width: 30,
      height: 30,
      borderRadius: 15,
      borderWidth: 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    catCreateBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 42,
      borderRadius: 12,
      marginTop: 2,
    },
    catCreateBtnTxt: { color: '#09110D', fontSize: 13.5, fontWeight: '900' },
  });
