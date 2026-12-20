import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { isDualDumbbellExercise, weightMultiplier } from '@forma/domain/prediction';
import { useApp } from './AppContext';
import { AppIcon } from './icons';
import { hexToRgba, LiquidGlassSheen, SpringPressable } from './Motion';
import type { AppTheme } from './theme';
import type { Draft, Entry, ScreenProps } from '@forma/domain';

type Mode = 'strength' | 'timed' | 'cardio';
type SetType = NonNullable<Entry['setType']> | 'left' | 'right' | 'negative';
type DraftRow = { key: string; setType: SetType; a: string; b: string };
type SheetTarget = { kind: 'draft'; key: string; setType: SetType } | { kind: 'saved'; entry: Entry } | null;

const modeOf = (t: SetType): Mode => (t === 'cardio' || t === 'timed' ? t : 'strength');
const TYPES: { type: SetType; badge: string; label: string; color: string }[] = [
  { type: 'normal', badge: '#', label: 'Normální série', color: '#A0ABB5' },
  { type: 'warmup', badge: 'W', label: 'Rozcvička (W)', color: '#64B5F6' },
  { type: 'failure', badge: 'F', label: 'Do selhání', color: '#FF7070' },
  { type: 'left', badge: 'L', label: 'Levá strana', color: '#7CE0F4' },
  { type: 'right', badge: 'P', label: 'Pravá strana', color: '#F4A261' },
  { type: 'drop', badge: 'D', label: 'Drop série', color: '#C58AF9' },
  { type: 'negative', badge: 'N', label: 'Negativní opakování', color: '#FF9EBB' },
  { type: 'timed', badge: 'Č', label: 'Na čas (sekundy)', color: '#FFD166' },
  { type: 'cardio', badge: 'K', label: 'Kardio (km / čas)', color: '#4DD0E1' },
];
const TYPE_MAP = new Map(TYPES.map((t) => [t.type, t]));
const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ','));
const fmtInt = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const fmtClock = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${String(m).padStart(2, '0')}:${r}`;
};
const parseNum = (raw: string, decimal: boolean, max: number): { ok: boolean; val?: number } => {
  const t = raw.trim().replace(',', '.');
  if (!t) return { ok: true };
  if (!(decimal ? /^\d+(\.\d+)?$/ : /^\d+$/).test(t)) return { ok: false };
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n <= max ? { ok: true, val: n } : { ok: false };
};
const fmtPrev = (p: Entry | undefined, mode: Mode, dual: boolean) => {
  if (!p) return '—';
  if (mode === 'cardio') {
    const parts = [typeof p.km === 'number' ? `${fmtNum(p.km)} km` : '', typeof p.seconds === 'number' ? `${p.seconds} s` : ''].filter(Boolean);
    return parts.length ? parts.join(' · ') : '—';
  }
  if (mode === 'timed') return `${typeof p.kg === 'number' ? `${fmtNum(p.kg)} kg · ` : ''}${p.seconds ?? 0} s`;
  if (typeof p.kg === 'number' && typeof p.reps === 'number') {
    return dual ? `${fmtNum(p.kg)}×2 × ${p.reps}` : `${fmtNum(p.kg)}×${p.reps}`;
  }
  return typeof p.reps === 'number' ? `${p.reps} op.` : '—';
};
const CheckIcon = ({ color }: { color: string }) => <AppIcon name="check" size={15} color={color} strokeWidth={2.6} />;

function SetDoneRow({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: any;
}) {
  const scale = useRef(new Animated.Value(0.94)).current;
  const opacity = useRef(new Animated.Value(0.4)).current;
  useEffect(() => {
    Animated.parallel([
      Animated.spring(scale, {
        toValue: 1,
        damping: 14,
        stiffness: 260,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start();
  }, [scale, opacity]);
  return (
    <Animated.View style={[style, { opacity, transform: [{ scale }] }]}>
      {children}
    </Animated.View>
  );
}

export function LiveStats({
  workout,
  sets,
  doneMoves,
  totalMoves,
}: {
  workout: Entry;
  sets: Entry[];
  doneMoves?: number;
  totalMoves?: number;
}) {
  const { theme } = useApp();
  const st = useMemo(() => makeStyles(theme), [theme]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (workout.ended) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [workout.ended]);
  const { volume, sec } = useMemo(() => {
    let vol = 0;
    for (const s of sets) {
      if (s.setType !== 'warmup' && typeof s.kg === 'number' && typeof s.reps === 'number') {
        vol += s.kg * weightMultiplier(s.name) * s.reps;
      }
    }
    return { volume: vol, sec: ((workout.ended ?? now) - workout.created) / 1000 };
  }, [sets, workout.created, workout.ended, now]);

  const showMoveCount = typeof totalMoves === 'number' && totalMoves > 0;
  const allMovesDone = showMoveCount && (doneMoves ?? 0) >= totalMoves;

  return (
    <View style={st.statsRow}>
      <View style={st.statCell}>
        <Text style={st.statLbl}>ČAS</Text>
        <Text style={[st.statVal, { color: theme.accent }]}>{fmtClock(sec)}</Text>
      </View>
      <View style={st.statDiv} />
      <View style={st.statCell}>
        <Text style={st.statLbl}>OBJEM</Text>
        <Text style={st.statVal} numberOfLines={1}>{fmtInt(volume)} kg</Text>
      </View>
      <View style={st.statDiv} />
      <View style={st.statCell}>
        <Text style={st.statLbl}>SÉRIE</Text>
        <Text style={st.statVal}>{sets.length}</Text>
      </View>
      {showMoveCount && (
        <>
          <View style={st.statDiv} />
          <View style={st.statCell}>
            <Text style={st.statLbl}>CVIK</Text>
            <Text style={[st.statVal, allMovesDone && { color: theme.recoveryFresh }]}>
              {doneMoves ?? 0}/{totalMoves}
            </Text>
          </View>
        </>
      )}
    </View>
  );
}

export default function LiveSets({ name, session, sets, previous, save, edit, remove, mode, onDraftCountChange }: {
  name: string; session: string; sets: Entry[]; previous: Entry[];
  save: ScreenProps['save']; edit: ScreenProps['edit']; remove?: ScreenProps['remove']; mode: Mode;
  onDraftCountChange?: (count: number) => void;
}) {
  const { theme } = useApp();
  const st = useMemo(() => makeStyles(theme), [theme]);
  const defaultType: SetType = mode === 'cardio' ? 'cardio' : mode === 'timed' ? 'timed' : 'normal';
  const dual = mode === 'strength' && isDualDumbbellExercise(name);
  const [drafts, setDrafts] = useState<DraftRow[]>([]);
  const [note, setNote] = useState(() => sets[sets.length - 1]?.settings ?? previous[0]?.settings ?? '');
  const [restStr, setRestStr] = useState(() => {
    const r = sets[sets.length - 1]?.rest ?? previous[0]?.rest;
    return typeof r === 'number' && r > 0 ? String(r) : '';
  });
  const [sheet, setSheet] = useState<SheetTarget>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lockRef = useRef(false);
  const seqRef = useRef(0);

  useEffect(() => {
    onDraftCountChange?.(drafts.length);
  }, [drafts.length, onDraftCountChange]);

  const addRow = () => {
    setError(null);
    const idx = sets.length + drafts.length;
    const src = previous[idx] ?? sets[sets.length - 1] ?? previous[previous.length - 1];
    const t = (src?.setType as SetType | undefined) ?? defaultType;
    const a = mode === 'cardio' ? (typeof src?.km === 'number' ? String(src.km) : '') : (typeof src?.kg === 'number' ? String(src.kg) : '');
    const b = mode === 'strength' ? (typeof src?.reps === 'number' ? String(src.reps) : '') : (typeof src?.seconds === 'number' ? String(src.seconds) : '');
    seqRef.current += 1;
    setDrafts((p) => [...p, { key: `d-${seqRef.current}`, setType: t, a, b }]);
  };

  const updateDraft = (key: string, patch: Partial<DraftRow>) =>
    setDrafts((p) => p.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const commitDraft = async (row: DraftRow) => {
    if (lockRef.current) return;
    const rowMode = modeOf(row.setType);
    const pA = parseNum(row.a, true, rowMode === 'cardio' ? 1000 : 2000);
    const pB = parseNum(row.b, false, rowMode === 'strength' ? 1000 : 86400);
    const pRest = parseNum(restStr, false, 3600);
    if (!pA.ok || !pB.ok) { setError('Zadej platné nezáporné číslo.'); return; }
    if (!pRest.ok) { setError('Pauza musí být celé číslo v sekundách.'); return; }
    if (rowMode === 'strength' && (!pB.val || pB.val < 1)) { setError('Vyplň počet opakování (min. 1).'); return; }
    if (rowMode === 'timed' && (!pB.val || pB.val < 1)) { setError('Vyplň čas v sekundách (min. 1).'); return; }
    if (rowMode === 'cardio' && !(pB.val && pB.val > 0)) { setError('Vyplň čas v sekundách.'); return; }
    lockRef.current = true;
    setSavingKey(row.key);
    setError(null);
    const cleanNote = note.trim();
    const draft: Draft = {
      kind: 'set', name, session, setType: row.setType as Entry['setType'],
      ...(rowMode === 'cardio' ? { km: pA.val, seconds: pB.val } : rowMode === 'timed' ? { kg: pA.val, seconds: pB.val } : { kg: pA.val ?? 0, reps: pB.val }),
      ...(pRest.val && pRest.val > 0 ? { rest: pRest.val, deadline: Date.now() + pRest.val * 1000 } : {}),
      ...(cleanNote ? { settings: cleanNote } : {}),
    };
    try {
      await save(draft);
      setDrafts((p) => p.filter((r) => r.key !== row.key));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nepodařilo se uložit sérii.');
    } finally {
      lockRef.current = false;
      setSavingKey(null);
    }
  };

  const applyType = async (nextType: SetType) => {
    const target = sheet;
    setSheet(null);
    if (!target) return;
    if (target.kind === 'draft') { updateDraft(target.key, { setType: nextType, ...(modeOf(nextType) !== modeOf(target.setType) ? { a: '', b: '' } : {}) }); return; }
    if (modeOf(nextType) !== modeOf(target.entry.setType ?? defaultType)) { edit({ ...target.entry, setType: nextType }); return; }
    if (lockRef.current || target.entry.setType === nextType) return;
    lockRef.current = true;
    setSavingKey(target.entry.id);
    setError(null);
    try {
      const { day: _d, created: _c, updated: _u, zone: _z, offset: _o, ...base } = target.entry;
      await save({ ...base, kind: 'set', setType: nextType as Entry['setType'] });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nepodařilo se upravit typ série.');
    } finally {
      lockRef.current = false;
      setSavingKey(null);
    }
  };

  const badgeText = (t: SetType, idx: number) => (t === 'normal' ? String(idx + 1) : (TYPE_MAP.get(t)?.badge ?? String(idx + 1)));
  const mixed = [...drafts, ...sets].some((r) => modeOf(r.setType ?? defaultType) !== mode);
  const colA = mixed ? 'KG/KM' : mode === 'cardio' ? 'KM' : dual ? 'KG ×2' : 'KG';
  const colB = mixed ? 'OP./s' : mode === 'strength' ? 'OPAK.' : 'ČAS (s)';

  return (
    <View style={st.wrap}>
      {dual && (
        <View style={st.dualPill}>
          <AppIcon name="dumbbell" size={13} color={theme.accent} />
          <Text style={st.dualTxt}>
            2 činky najednou · zadej váhu 1 činky, celkový objem se počítá ×2 kg
          </Text>
        </View>
      )}

      <View style={st.metaRow}>
        <TextInput value={note} onChangeText={setNote} placeholder="Poznámka ke cviku..." placeholderTextColor="#6B7682" style={[st.metaInput, { flex: 1 }]} maxLength={120} />
        <TextInput value={restStr} onChangeText={setRestStr} placeholder="Pauza (s)" placeholderTextColor="#6B7682" keyboardType="number-pad" style={[st.metaInput, st.restInput]} maxLength={4} />
      </View>

      <View style={st.table}>
        <View style={st.thead}>
          <Text style={[st.th, st.cSeries]}>SÉRIE</Text>
          <Text style={[st.th, st.cPrev]}>MINULE</Text>
          <Text style={[st.th, st.cVal]}>{colA}</Text>
          <Text style={[st.th, st.cVal]}>{colB}</Text>
          <View style={st.cAct}><CheckIcon color={theme.textMuted} /></View>
        </View>

        {sets.map((item, i) => {
          const t = (item.setType as SetType | undefined) ?? defaultType;
          const color = TYPE_MAP.get(t)?.color ?? '#A0ABB5';
          const rowMode = modeOf(t);
          const vA =
            rowMode === 'cardio'
              ? typeof item.km === 'number' ? fmtNum(item.km) : '—'
              : typeof item.kg === 'number'
                ? dual && rowMode === 'strength'
                  ? `${fmtNum(item.kg)} ×2`
                  : fmtNum(item.kg)
                : '—';
          const vB = rowMode === 'strength' ? (typeof item.reps === 'number' ? String(item.reps) : '—') : (typeof item.seconds === 'number' ? String(item.seconds) : '—');
          return (
            <SetDoneRow
              key={item.id}
              style={[
                st.trow,
                st.trowDone,
                { backgroundColor: hexToRgba(theme.recoveryFresh, 0.12) },
              ]}
            >
              <Pressable style={st.cSeries} onPress={() => setSheet({ kind: 'saved', entry: item })} hitSlop={6}>
                <View style={[st.badge, { borderColor: color }]}>
                  <Text style={[st.badgeTxt, { color }]}>{badgeText(t, i)}</Text>
                </View>
              </Pressable>
              <Pressable style={st.rowTap} onPress={() => edit(item)}>
                <Text style={[st.prevCell, st.cPrev]} numberOfLines={1}>{fmtPrev(previous[i], rowMode, dual && rowMode === 'strength')}</Text>
                <View style={[st.cVal, { alignItems: 'center' }]}>
                  <Text style={st.valTxt}>{vA}</Text>
                  {dual && rowMode === 'strength' && typeof item.kg === 'number' && item.kg > 0 && (
                    <Text style={st.dualSub}>{fmtNum(item.kg * 2)} kg</Text>
                  )}
                </View>
                <Text style={[st.valTxt, st.cVal]}>{vB}</Text>
                <View style={[st.checkBtn, st.checkDone, { backgroundColor: theme.recoveryFresh, borderColor: theme.recoveryFresh }]}>
                  <CheckIcon color="#07130C" />
                </View>
              </Pressable>
            </SetDoneRow>
          );
        })}

        {drafts.map((row, j) => {
          const rowMode = modeOf(row.setType);
          const idx = sets.length + j;
          const color = TYPE_MAP.get(row.setType)?.color ?? '#A0ABB5';
          const busy = savingKey !== null;
          const rowDual = dual && rowMode === 'strength';
          return (
            <View key={row.key} style={st.trow}>
              <Pressable style={st.cSeries} onPress={() => setSheet({ kind: 'draft', key: row.key, setType: row.setType })} hitSlop={6}>
                <View style={[st.badge, { borderColor: color }]}>
                  <Text style={[st.badgeTxt, { color }]}>{badgeText(row.setType, idx)}</Text>
                </View>
              </Pressable>
              <Text style={[st.prevCell, st.cPrev]} numberOfLines={1}>{fmtPrev(previous[idx], rowMode, rowDual)}</Text>
              <View style={[st.cVal, { flexDirection: 'row', alignItems: 'center', gap: 3 }]}>
                <TextInput
                  value={row.a}
                  onChangeText={(v) => updateDraft(row.key, { a: v })}
                  keyboardType="decimal-pad"
                  placeholder={rowMode === 'cardio' ? 'km' : 'kg'}
                  placeholderTextColor="#55606C"
                  style={[st.cellInput, { flex: 1 }]}
                  selectTextOnFocus
                />
                {rowDual && (
                  <View style={st.x2Tag}>
                    <Text style={st.x2Txt}>×2</Text>
                  </View>
                )}
              </View>
              <TextInput value={row.b} onChangeText={(v) => updateDraft(row.key, { b: v })} keyboardType="number-pad" placeholder={rowMode === 'strength' ? 'op.' : 's'} placeholderTextColor="#55606C" style={[st.cellInput, st.cVal]} selectTextOnFocus />
              <Pressable style={[st.checkBtn, busy && st.dim]} disabled={busy} onPress={() => void commitDraft(row)}>
                <CheckIcon color={savingKey === row.key ? theme.textDim : theme.accent} />
              </Pressable>
            </View>
          );
        })}
      </View>

      {error ? <Text style={st.err}>{error}</Text> : null}

      <SpringPressable style={st.addBtn} onPress={addRow}>
        <Text style={st.addTxt}>+ Přidat sérii</Text>
      </SpringPressable>

      <Modal visible={Boolean(sheet)} transparent animationType="slide" onRequestClose={() => setSheet(null)}>
        <Pressable style={st.modalBg} onPress={() => setSheet(null)}>
          <Pressable style={st.sheet} onPress={() => {}}>
            <LiquidGlassSheen
              radius={28}
              tint={theme.accent}
              rimTop="rgba(255,255,255,0.44)"
              rimSide="rgba(255,255,255,0.16)"
              strength={0.65}
            />
            <View style={st.handle} />
            <View style={st.sheetHead}>
              <Text style={st.sheetTitle}>Typ série</Text>
              <Pressable onPress={() => setSheet(null)} hitSlop={8}><Text style={st.closeTxt}>Zavřít</Text></Pressable>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
              {TYPES.map((t) => {
                const active = sheet?.kind === 'draft' ? sheet.setType === t.type : (sheet?.entry.setType ?? defaultType) === t.type;
                return (
                  <SpringPressable
                    key={t.type}
                    style={[
                      st.typeOpt,
                      active && { borderWidth: 1.5, borderColor: t.color, backgroundColor: hexToRgba(t.color, 0.18) },
                    ]}
                    onPress={() => void applyType(t.type)}
                  >
                    <View style={[st.badge, { borderColor: t.color, backgroundColor: hexToRgba(t.color, 0.14) }]}>
                      <Text style={[st.badgeTxt, { color: t.color }]}>{t.badge}</Text>
                    </View>
                    <Text style={st.typeLbl}>{t.label}</Text>
                    {active ? <CheckIcon color={t.color} /> : null}
                  </SpringPressable>
                );
              })}
            </View>
            {sheet?.kind === 'draft' ? (
              <Pressable style={st.delBtn} onPress={() => { setDrafts((p) => p.filter((r) => r.key !== sheet.key)); setSheet(null); }}>
                <Text style={st.delTxt}>Odebrat sérii</Text>
              </Pressable>
            ) : sheet?.kind === 'saved' && remove ? (
              <Pressable style={st.delBtn} onPress={() => { const id = sheet.entry.id; setSheet(null); void remove(id); }}>
                <Text style={st.delTxt}>Odebrat sérii</Text>
              </Pressable>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const makeStyles = (theme: AppTheme) => StyleSheet.create({
  statsRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: theme.surfaceSubtle, borderRadius: 18, borderWidth: 1, borderColor: theme.border, paddingVertical: 10, paddingHorizontal: 12 },
  statCell: { flex: 1, alignItems: 'center', gap: 2 },
  statDiv: { width: 1, height: 24, backgroundColor: theme.borderSubtle },
  statLbl: { color: theme.textMuted, fontSize: 10, fontWeight: '700', letterSpacing: 0.8 },
  statVal: { color: theme.text, fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  wrap: { gap: 8 },
  dualPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: theme.accentSoft,
    borderWidth: 1,
    borderColor: theme.accentBorder,
    borderRadius: 11,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  dualTxt: { flex: 1, color: theme.text, fontSize: 11.5, fontWeight: '700' },
  dualSub: { color: theme.textMuted, fontSize: 9.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  x2Tag: {
    backgroundColor: theme.accentSoft,
    borderWidth: 1,
    borderColor: theme.accentBorder,
    borderRadius: 7,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  x2Txt: { color: theme.accent, fontSize: 10, fontWeight: '900' },
  metaRow: { flexDirection: 'row', gap: 6 },
  metaInput: { backgroundColor: theme.surfaceSubtle, borderWidth: 1, borderColor: theme.border, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7, color: theme.text, fontSize: 12 },
  restInput: { width: 84, textAlign: 'center', fontVariant: ['tabular-nums'] },
  table: { backgroundColor: theme.surfaceSubtle, borderRadius: 14, borderWidth: 1, borderColor: theme.border, overflow: 'hidden' },
  thead: { flexDirection: 'row', alignItems: 'center', paddingVertical: 7, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: theme.borderSubtle },
  th: { color: theme.textMuted, fontSize: 10, fontWeight: '700', letterSpacing: 0.6, textAlign: 'center' },
  trow: { flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingVertical: 8, paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: theme.borderSubtle, gap: 8 },
  trowDone: { backgroundColor: theme.accentSoft },
  rowTap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  cSeries: { width: 42, alignItems: 'center' },
  cPrev: { flex: 1.05 },
  cVal: { flex: 1.05 },
  cAct: { width: 38, alignItems: 'center' },
  badge: { minWidth: 30, height: 28, borderRadius: 9, borderWidth: 1.2, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5, backgroundColor: theme.modalSurface },
  badgeTxt: { fontSize: 12.5, fontWeight: '900', fontVariant: ['tabular-nums'] },
  prevCell: { color: theme.textMuted, fontSize: 12, textAlign: 'center', fontVariant: ['tabular-nums'] },
  valTxt: { color: theme.text, fontSize: 15, fontWeight: '800', textAlign: 'center', fontVariant: ['tabular-nums'] },
  cellInput: { backgroundColor: theme.modalSurface, borderWidth: 1, borderColor: theme.border, borderRadius: 10, paddingVertical: 7, paddingHorizontal: 5, color: theme.text, fontSize: 15, fontWeight: '800', textAlign: 'center', fontVariant: ['tabular-nums'] },
  checkBtn: { width: 38, height: 34, borderRadius: 10, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.modalSurface, alignItems: 'center', justifyContent: 'center' },
  checkDone: { backgroundColor: theme.accent, borderColor: theme.accent },
  err: { color: theme.danger, fontSize: 12, fontWeight: '600', paddingHorizontal: 4 },
  addBtn: { backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border, borderRadius: 14, paddingVertical: 13, alignItems: 'center' },
  addTxt: { color: theme.accent, fontSize: 14.5, fontWeight: '800' },
  modalBg: { flex: 1, backgroundColor: 'rgba(2, 5, 11, 0.84)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: hexToRgba(theme.modalSurface, 0.93),
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 18,
    paddingTop: 10,
    gap: 8,
    overflow: 'hidden',
    borderTopWidth: 1.2,
    borderTopColor: 'rgba(255,255,255,0.42)',
  },
  handle: { width: 38, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.28)', alignSelf: 'center', marginBottom: 4 },
  sheetHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  sheetTitle: { color: theme.text, fontSize: 17, fontWeight: '800' },
  closeTxt: { color: theme.accent, fontSize: 14, fontWeight: '700' },
  typeOpt: {
    width: '48.5%',
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.065)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  typeLbl: { flexShrink: 1, color: theme.text, fontSize: 13.5, fontWeight: '700', flex: 1 },
  delBtn: { marginTop: 6, backgroundColor: theme.dangerBg, borderWidth: 1, borderColor: theme.dangerBorder, borderRadius: 14, paddingVertical: 13, alignItems: 'center' },
  delTxt: { color: theme.danger, fontSize: 14, fontWeight: '800' },
  dim: { opacity: 0.45 },
});
