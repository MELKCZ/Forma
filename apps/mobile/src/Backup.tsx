import { appAlert } from './DialogContext';
import React, { useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { BlurTargetView } from 'expo-blur';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Crypto from 'expo-crypto';
import * as Picker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { checkImport } from '@forma/domain/journal';
import { useApp } from './AppContext';
import { AppIcon } from './icons';
import { BlurTargetProvider, SpringPressable, SurfaceCard } from './Motion';
import ThemeBackdrop from './ThemeBackdrop';
import type { Journal } from './store';
import type { AppTheme } from './theme';

export default function Backup({
  store,
  close,
  refresh,
  empty,
}: {
  store: Journal;
  close: () => void;
  refresh: () => Promise<void>;
  empty: boolean;
}) {
  const { theme } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const blurRef = useRef<View | null>(null);
  const [key, setKey] = useState('');
  const [file, setFile] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch {
      appAlert(
        'Operace se nezdařila',
        'Zkontroluj soubor, obnovovací klíč a volné místo. Původní deník zůstává zachovaný.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function backup() {
    const entries = checkImport(await store.list());
    const secret = await Crypto.AESEncryptionKey.generate(256);
    const bytes = new TextEncoder().encode(JSON.stringify({ version: 1, entries }));
    const data = await Crypto.aesEncryptAsync(bytes, secret);
    const blob = await data.combined('base64');
    const verify = await Crypto.aesDecryptAsync(Crypto.AESSealedData.fromCombined(blob), secret);
    if (new TextDecoder().decode(verify) !== new TextDecoder().decode(bytes)) throw Error();
    const exported = new File(Paths.cache, 'forma-' + Date.now() + '.forma');
    exported.create();
    exported.write('FORMA1.' + blob);
    setFile(exported.uri);
    setKey(await secret.encoded('hex'));
  }

  async function restore() {
    const input = key.trim().replace(/\s/g, '');
    if (!/^[a-f0-9]{64}$/i.test(input))
      return appAlert('Zadej 64 znaků obnovovacího klíče.');
    const picked = await Picker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false });
    if (picked.canceled) return;
    const source = new File(picked.assets[0].uri);
    if (source.size > 32 * 1024 * 1024) throw Error();
    const text = await source.text();
    if (!text.startsWith('FORMA1.')) throw Error();
    const secret = await Crypto.AESEncryptionKey.import(input, 'hex');
    const bytes = await Crypto.aesDecryptAsync(
      Crypto.AESSealedData.fromCombined(text.slice(7)),
      secret,
    );
    const data = JSON.parse(new TextDecoder().decode(bytes));
    if (data.version !== 1) throw Error();
    await store.restore(checkImport(data.entries));
    await refresh();
    close();
    appAlert('Deník obnoven', 'Počet záznamů: ' + data.entries.length);
  }

  const button = (label: string, action: () => Promise<void>) => (
    <SpringPressable disabled={busy} style={s.btn} onPress={() => run(action)}>
      <Text style={s.cta}>{busy ? 'Pracuji…' : label}</Text>
    </SpringPressable>
  );

  return (
    <Modal onRequestClose={close} animationType="slide">
      <BlurTargetProvider value={blurRef}>
        <SafeAreaView style={s.root} edges={['top', 'bottom']}>
          <BlurTargetView ref={blurRef} style={StyleSheet.absoluteFill} pointerEvents="none">
            <ThemeBackdrop />
          </BlurTargetView>

          <View style={s.header}>
            <Pressable disabled={busy} onPress={close} style={s.backRow}>
              <AppIcon name="chevronLeft" size={20} color={theme.accent} />
              <Text style={s.backTxt}>Zpět</Text>
            </Pressable>
            <Text style={s.headerTitle}>Záloha deníku</Text>
            <View style={{ width: 64 }} />
          </View>

          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            <SurfaceCard style={s.card}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={s.iconWrap}>
                  <AppIcon name="shield" size={20} color={theme.accent} />
                </View>
                <Text style={s.cardTitle}>Šifrovaná záloha .forma</Text>
              </View>
              <Text style={s.body}>
                Data jsou uložená jen v tomto zařízení. Odinstalací o ně přijdeš. Záloha obsahuje
                aktuální zápisy včetně nastavení a je chráněná vlastním AES-256 klíčem.
              </Text>
            </SurfaceCard>

            {empty ? (
              <SurfaceCard style={s.card}>
                <Text style={s.body}>
                  Pro obnovu vlož klíč a vyber soubor .forma. Obnovit lze pouze prázdný deník.
                </Text>
                <TextInput
                  autoCapitalize="none"
                  autoCorrect={false}
                  secureTextEntry
                  value={key}
                  onChangeText={setKey}
                  style={s.input}
                  placeholder="Obnovovací klíč (64 znaků)"
                  placeholderTextColor={theme.textDim}
                />
                {button('Vybrat soubor a obnovit', restore)}
              </SurfaceCard>
            ) : file ? (
              <SurfaceCard style={s.card}>
                <Text style={s.body}>
                  Nejdřív si bezpečně ulož následující klíč odděleně od souboru. Podržením ho
                  zkopíruješ. Po zavření této obrazovky ho už nelze získat.
                </Text>
                <Text selectable style={s.input}>
                  {key}
                </Text>
                {button('Uložit nebo sdílet šifrovaný soubor', () =>
                  Sharing.shareAsync(file, {
                    mimeType: 'application/octet-stream',
                    dialogTitle: 'Uložit zálohu Forma',
                  }),
                )}
              </SurfaceCard>
            ) : (
              button('Připravit šifrovanou zálohu', backup)
            )}

            <SurfaceCard style={s.card}>
              <Text style={s.muted}>
                Každá záloha má jiný klíč. Nikomu ho neposílej. Historie smazaných záznamů se
                neexportuje.
              </Text>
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
      backgroundColor: theme.useBlur ? 'rgba(10,14,20,0.45)' : theme.bg,
    },
    headerTitle: { color: theme.text, fontSize: 17.5, fontWeight: '900' },
    content: { padding: 16, gap: 14, paddingBottom: 32 },
    backRow: { flexDirection: 'row', alignItems: 'center', gap: 2, minWidth: 64, minHeight: 40 },
    backTxt: { color: theme.accent, fontSize: 14.5, fontWeight: '700' },
    card: { padding: 16, gap: 12 },
    iconWrap: {
      width: 38,
      height: 38,
      borderRadius: 12,
      backgroundColor: theme.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cardTitle: { color: theme.text, fontSize: 16, fontWeight: '900' },
    body: { color: theme.textMuted, fontSize: 14, lineHeight: 20 },
    muted: { color: theme.textMuted, fontSize: 12.5, lineHeight: 18 },
    input: {
      backgroundColor: theme.modalCardBg,
      borderWidth: 1,
      borderColor: theme.border,
      color: theme.text,
      padding: 14,
      borderRadius: 13,
      fontFamily: 'monospace',
      fontSize: 14,
    },
    btn: { backgroundColor: theme.accent, padding: 15, borderRadius: 15 },
    cta: { fontSize: 15, fontWeight: '900', color: theme.onAccent, textAlign: 'center' },
  });
