import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, AppState, KeyboardAvoidingView, Linking, Modal, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, scanFromURLAsync, type BarcodeType, useCameraPermissions } from 'expo-camera';
import type { Draft } from '@forma/domain';
import * as ImagePicker from 'expo-image-picker';
import { File, Paths } from 'expo-file-system';
import { useApp } from './AppContext';
import { AppIcon } from './icons';
import { fixedFood } from './Portion';
import { lookup } from './lookup';
import type { AppTheme } from './theme';
const formats: BarcodeType[] = ['ean8', 'ean13', 'upc_a', 'upc_e'];

export default function Scanner({ close, choose }: { close: () => void; choose: (draft: Draft) => void }) {
  const { prefs, theme } = useApp();
  const s = React.useMemo(() => makeStyles(theme), [theme]);
  const [permission, requestPermission, refreshPermission] = useCameraPermissions();
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  const [ready, setReady] = useState(false);
  const [modalShown, setModalShown] = useState(false);
  const [generation, restart] = useState(0);
  const [torch, setTorch] = useState(false);
  const [scanning, setScanning] = useState(true);

  const [loading, setLoading] = useState(false);
  const [loadingHint, setLoadingHint] = useState('Načítám údaje o produktu…');
  const [manualCode, setManualCode] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');
  const mountedRef = useRef(true);
  const busyRef = useRef(false);
  const scanLockRef = useRef(false);
  const autoRetriesRef = useRef(0);
  const reqIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    let innerTimer: ReturnType<typeof setTimeout> | undefined;
    const raf = requestAnimationFrame(() => {
      innerTimer = setTimeout(() => {
        if (mountedRef.current) setModalShown(true);
      }, 150);
    });
    const safety = setTimeout(() => {
      if (mountedRef.current) setModalShown(true);
    }, 220);
    const sub = AppState.addEventListener('change', (state) => {
      setForeground(state === 'active');
      if (state === 'active') void refreshPermission();
      else {
        setReady(false);
        setTorch(false);
      }
    });
    return () => {
      mountedRef.current = false;
      cancelAnimationFrame(raf);
      if (innerTimer) clearTimeout(innerTimer);
      clearTimeout(safety);
      sub.remove();
    };
  }, []);

  const runLookup = async (raw: string, type: string, forceRefresh = false) => {
    if (busyRef.current) return;
    busyRef.current = true;
    const reqId = ++reqIdRef.current;
    setScanning(false);
    setLoading(true);
    setLoadingHint('Načítám údaje o produktu…');
    setError('');
    setDraft(null);
    try {
      const result = await lookup(raw, type, {
        forceRefresh,
        onRetry: () => {
          if (mountedRef.current && reqIdRef.current === reqId) {
            setLoadingHint('Databáze odpovídá pomaleji, zkouším znovu…');
          }
        },
      });
      if (!mountedRef.current || reqIdRef.current !== reqId) return;
      if (fixedFood(result)) {
        choose({ ...result, name: result.name || 'Výrobek ' + result.barcode });
        return;
      }
      setDraft(result);
    } catch (err) {
      if (!mountedRef.current || reqIdRef.current !== reqId) return;
      setError(err instanceof Error ? err.message : 'Kód se nepodařilo načíst.');
    } finally {
      if (reqIdRef.current === reqId) {
        busyRef.current = false;
        if (mountedRef.current) setLoading(false);
      }
    }
  };

  const cancelLookup = () => {
    reqIdRef.current += 1;
    busyRef.current = false;
    setLoading(false);
    retry();
  };

  const handleScan = (e: { data: string; type: string }) => {
    if (scanLockRef.current || busyRef.current) return;
    scanLockRef.current = true;
    void runLookup(e.data, e.type);
  };

  const photo = async () => {
    if (busyRef.current) return;
    setScanning(false);
    setError('');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.9,
      });
      if (result.canceled || !result.assets?.[0]) { retry(); return; }
      const uri = result.assets[0].uri;
      try {
        const hits = await scanFromURLAsync(uri, formats);
        if (!mountedRef.current) return;
        if (hits.length !== 1) {
          setError('Vyber fotku z galerie s jedním dobře čitelným kódem EAN nebo UPC.');
          return;
        }
        await runLookup(hits[0].data, hits[0].type);
      } finally {
        if (uri.startsWith(Paths.cache.uri)) { try { new File(uri).delete(); } catch {} }
      }
    } catch { if (mountedRef.current) setError('Fotku se nepodařilo načíst.'); }
  };

  const retry = () => {
    autoRetriesRef.current = 0;
    setReady(false);
    restart((i) => i + 1);
    scanLockRef.current = false;
    setDraft(null);
    setError('');
    setScanning(true);
  };

  const cameraActive = Boolean(modalShown && permission?.granted && foreground && scanning && !loading && !draft && !error);
  const offUrl = draft ? `https://world.openfoodfacts.org/product/${encodeURIComponent(draft.barcode ?? '')}` : '';

  useEffect(() => {
    if (!cameraActive || ready || autoRetriesRef.current >= 2) return;
    const id = setTimeout(() => {
      if (!mountedRef.current) return;
      autoRetriesRef.current += 1;
      restart((i) => i + 1);
    }, 1100);
    return () => clearTimeout(id);
  }, [cameraActive, ready, generation]);

  return (
    <Modal visible hardwareAccelerated animationType="none" statusBarTranslucent onShow={() => setModalShown(true)} onRequestClose={close}>
      <SafeAreaView style={s.root} edges={['top', 'bottom']}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={s.header}>
            <Text style={s.title}>Skenovat kód</Text>
            <Pressable onPress={close} style={s.closeBtn} accessibilityLabel="Zavřít">
              <AppIcon name="close" size={18} color={theme.text} />
            </Pressable>
          </View>

        <View style={s.centerArea}>
          {scanning && !permission?.granted && !draft ? (
            <View style={s.card}>
              <Text style={s.cardTitle}>Přístup ke kameře</Text>
              <Text style={s.muted}>Pro skenování čárového kódu povol kameru.</Text>
              <View style={s.row}>
                {permission?.canAskAgain !== false && (
                  <Pressable onPress={() => { void requestPermission(); }} style={s.limeBtn}>
                    <Text style={s.limeText}>Povolit kameru</Text>
                  </Pressable>
                )}
                <Pressable onPress={() => { void Linking.openSettings(); }} style={s.ghostBtn}>
                  <Text style={s.ghostText}>Nastavení</Text>
                </Pressable>
              </View>
            </View>
          ) : cameraActive ? (
            <View style={s.camBox} collapsable={false}>
              <CameraView
                key={generation}
                facing="back"
                onCameraReady={() => {
                  autoRetriesRef.current = 0;
                  setReady(true);
                }}
                onMountError={() =>
                  setError('Kamera se nespustila. Zavři ostatní aplikace používající fotoaparát.')
                }
                style={s.cam}
                enableTorch={torch}
                barcodeScannerSettings={{ barcodeTypes: formats }}
                onBarcodeScanned={handleScan}
              />
              <View pointerEvents="none" style={s.viewfinderFrame} />
              <View style={s.camBottomControls}>
                <Pressable onPress={() => { void photo(); }} style={s.camPill} accessibilityLabel="Vybrat z galerie">
                  <AppIcon name="archive" size={18} color="#FFFFFF" />
                  <Text style={s.camPillTxt}>Galerie</Text>
                </Pressable>
                <Pressable onPress={() => setTorch((v) => !v)} style={[s.camPill, torch && { backgroundColor: theme.accent }]}>
                  <AppIcon name="flashlight" size={18} color={torch ? theme.onAccent : '#FFFFFF'} />
                  <Text style={[s.camPillTxt, torch && { color: theme.onAccent }]}>Svítilna</Text>
                </Pressable>
              </View>
            </View>
          ) : loading ? (
            <View style={s.card}>
              <ActivityIndicator color={theme.accent} size="large" />
              <Text style={[s.muted, { textAlign: 'center' }]}>{loadingHint}</Text>
              <Pressable onPress={cancelLookup} style={[s.ghostBtn, { alignSelf: 'center' }]}>
                <Text style={s.ghostText}>Zrušit načítání</Text>
              </Pressable>
            </View>
          ) : Boolean(error) ? (
            <View style={s.card}>
              <Text style={s.errText}>{error}</Text>
              <View style={s.row}>
                <Pressable onPress={retry} style={s.limeBtn}><Text style={s.limeText}>Zkusit znovu</Text></Pressable>
                <Pressable onPress={() => { void photo(); }} style={s.ghostBtn}><Text style={s.ghostText}>Z galerie</Text></Pressable>
              </View>
            </View>
          ) : draft ? (
            <ScrollView contentContainerStyle={{ gap: 12 }}>
              <View style={s.card}>
                <Text style={s.code}>{draft.barcode}</Text>
                <Text style={s.cardTitle}>{draft.name || draft.source || 'Produkt nenalezen v databázi'}</Text>
                {draft.name !== '' && (
                  <>
                    <Text style={s.value}>{draft.unit ? 'Na 100 ' + draft.unit : 'Základ neuveden'} · {draft.kcal ?? '—'} kcal · {draft.protein ?? '—'} g bílkovin</Text>
                    <Text style={s.muted}>NOVA: {draft.nova ?? 'neuvedeno'} · Zdroj: {draft.source ?? 'Open Food Facts'}</Text>
                    {prefs.visibility.primalAlerts && draft.nova === 4 && <Text style={s.errText}>NOVA 4 · Vysoce zpracovaný výrobek</Text>}
                    <Text style={s.muted}>Složení: {draft.ingredients || 'neuvedeno'}</Text>
                  </>
                )}
                <Pressable onPress={() => { void Linking.openURL(offUrl); }}>
                  <Text style={s.link}>{offUrl}</Text>
                </Pressable>
                <View style={s.row}>
                  {draft.name === '' && Boolean(draft.barcode) && (
                    <Pressable onPress={() => { void runLookup(draft.barcode ?? '', 'manual', true); }} style={s.limeBtn}>
                      <Text style={s.limeText}>Zkusit znovu</Text>
                    </Pressable>
                  )}
                  <Pressable onPress={() => choose({ ...draft, barcode: undefined, source: 'Ruční opis etikety · ' + draft.barcode })} style={draft.name === '' ? s.ghostBtn : s.limeBtn}>
                    <Text style={draft.name === '' ? s.ghostText : s.limeText}>Doplnit ručně</Text>
                  </Pressable>
                  <Pressable onPress={retry} style={s.ghostBtn}><Text style={s.ghostText}>Jiný kód</Text></Pressable>
                </View>
              </View>
            </ScrollView>
          ) : null}
        </View>

        <View style={s.bottomManual}>
          <TextInput
            style={s.input}
            value={manualCode}
            onChangeText={(t) => setManualCode(t.replace(/\D/g, ''))}
            keyboardType="number-pad"
            placeholder="Zadat EAN kód ručně…"
            placeholderTextColor={theme.textDim}
          />
          <Pressable
            onPress={() => { void runLookup(manualCode, 'manual'); }}
            disabled={!manualCode.trim()}
            style={[s.limeBtn, !manualCode.trim() && { opacity: 0.45 }]}
          >
            <Text style={s.limeText}>Hledat</Text>
          </Pressable>
        </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const makeStyles = (theme: AppTheme) => StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.bg },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  title: { color: theme.text, fontSize: 20, fontWeight: '900' },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerArea: { flex: 1, paddingHorizontal: 14, paddingBottom: 10, justifyContent: 'center' },
  camBox: { flex: 1, borderRadius: 22, overflow: 'hidden', backgroundColor: '#000000', position: 'relative' },
  cam: { flex: 1, width: '100%' },
  viewfinderFrame: {
    position: 'absolute',
    top: '28%',
    left: '10%',
    right: '10%',
    height: 150,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.65)',
  },
  camBottomControls: {
    position: 'absolute',
    bottom: 16,
    left: 14,
    right: 14,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10,
  },
  camPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(11, 14, 20, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    borderRadius: 99,
    paddingHorizontal: 15,
    paddingVertical: 10,
  },
  camPillTxt: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  bottomManual: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: theme.border,
    backgroundColor: theme.navBg,
  },
  card: { backgroundColor: theme.card, borderRadius: 18, padding: 16, gap: 10, borderWidth: 1, borderColor: theme.border },
  cardTitle: { color: theme.text, fontSize: 16, fontWeight: '800' },
  code: { color: theme.accent, fontSize: 12, fontWeight: '700' },
  value: { color: theme.text, fontSize: 14, fontWeight: '600' },
  muted: { color: theme.textMuted, fontSize: 13 },
  errText: { color: theme.danger, fontSize: 14, fontWeight: '600' },
  link: { color: theme.accent, fontSize: 12, textDecorationLine: 'underline' },
  row: { flexDirection: 'row', gap: 10, alignItems: 'center', flexWrap: 'wrap' },
  input: {
    flex: 1,
    backgroundColor: theme.surfaceSubtle,
    color: theme.text,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderWidth: 1,
    borderColor: theme.border,
    fontSize: 14.5,
  },
  limeBtn: { backgroundColor: theme.accent, paddingHorizontal: 16, paddingVertical: 11, borderRadius: 12, justifyContent: 'center' },
  limeText: { color: theme.onAccent, fontWeight: '800', fontSize: 14 },
  ghostBtn: { borderWidth: 1, borderColor: theme.border, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12 },
  ghostText: { color: theme.text, fontWeight: '700', fontSize: 14 },
});
