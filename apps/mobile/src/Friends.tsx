import { appAlert } from './DialogContext';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { BlurTargetView } from 'expo-blur';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Entry } from '@forma/domain';
import { extractAvatarFromRarity } from '@forma/domain/cloudMedia';
import { useApp } from './AppContext';
import {
  buildFriendInviteUrl,
  findProfileByExactHandle,
  getCloudEnvHint,
  getProfilesByIds,
  isCloudConfigured,
  isCloudMediaUri,
  listFriendships,
  parseFriendInviteHandle,
  removeFriendship,
  respondFriendRequest,
  searchProfilesByHandle,
  sendFriendRequest,
  sendFriendRequestByHandle,
  type CloudFriendship,
  type PublicProfile,
} from './cloud';
import { AppIcon } from './icons';
import { BlurTargetProvider, SpringPressable, SurfaceCard } from './Motion';
import { materializeFriendPhoto } from './photoCache';
import ThemeBackdrop from './ThemeBackdrop';
import type { AppTheme } from './theme';

function getLocalHandle(all?: readonly Entry[]): string {
  const stored = all?.find((e) => e.kind === 'planner' && e.name === 'Profil v1');
  if (!stored?.settings) return '';
  try {
    const o = JSON.parse(stored.settings) as { handle?: unknown };
    return typeof o.handle === 'string' ? o.handle.trim().toLowerCase() : '';
  } catch {
    return '';
  }
}

export default function Friends({
  all,
  onClose,
}: {
  all?: readonly Entry[];
  onClose: () => void;
}) {
  const {
    theme,
    cloudSession,
    cloudProfileHandle,
    cloudProfileError,
    cloudProfileSyncing,
    syncOwnProfileNow,
  } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const blurRef = useRef<View | null>(null);

  const [query, setQuery] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invitePaste, setInvitePaste] = useState('');
  const [ownHandle, setOwnHandle] = useState(() => cloudProfileHandle || getLocalHandle(all));
  const [busy, setBusy] = useState(false);
  const [searchedOnce, setSearchedOnce] = useState(false);
  const [results, setResults] = useState<PublicProfile[]>([]);
  const [friendships, setFriendships] = useState<CloudFriendship[]>([]);
  const [profilesMap, setProfilesMap] = useState<Record<string, PublicProfile>>({});
  const [avatarsMap, setAvatarsMap] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState('');
  const configured = isCloudConfigured();

  const hydrateAvatars = async (profs: PublicProfile[]) => {
    const next: Record<string, string> = {};
    for (const p of profs) {
      if (typeof p.avatar_url === 'string' && isCloudMediaUri(p.avatar_url)) {
        next[p.id] = p.avatar_url;
        continue;
      }
      const b64 = extractAvatarFromRarity(p.rarity_summary);
      if (!b64) continue;
      const uri = await materializeFriendPhoto(`avatar_${p.id}_${b64.slice(0, 10)}`, b64);
      if (uri) next[p.id] = uri;
    }
    if (Object.keys(next).length > 0) {
      setAvatarsMap((prev) => ({ ...prev, ...next }));
    }
  };

  const loadFriends = async () => {
    if (!configured || !cloudSession) return;
    try {
      const synced = await syncOwnProfileNow().catch(() => null);
      if (synced) setOwnHandle(synced);
      const [list, ownList] = await Promise.all([
        listFriendships(),
        getProfilesByIds([cloudSession.user_id]).catch(() => [] as PublicProfile[]),
      ]);
      if (ownList[0]?.handle) setOwnHandle(ownList[0].handle);
      setFriendships(list);
      const ids = Array.from(
        new Set(
          list.map((f) =>
            f.requester_id === cloudSession.user_id ? f.addressee_id : f.requester_id,
          ),
        ),
      );
      if (ids.length > 0) {
        const profs = await getProfilesByIds(ids);
        const map: Record<string, PublicProfile> = {};
        for (const p of profs) map[p.id] = p;
        setProfilesMap(map);
        void hydrateAvatars(profs);
      }
    } catch {
      // keep local view
    }
  };

  useEffect(() => {
    void loadFriends();
  }, [configured, cloudSession?.user_id]);

  const onSearch = async () => {
    if (!configured) {
      setNotice(`Cloud není připojen. Nastav ${getCloudEnvHint()} pro vyhledávání přátel.`);
      return;
    }
    const raw = query.trim();
    if (!raw) return;

    const extracted = parseFriendInviteHandle(raw);
    const cleaned = (extracted ?? raw).toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_]/g, '');
    if (cleaned.length < 2) {
      setResults([]);
      setSearchedOnce(true);
      setNotice('Zadej alespoň 2 znaky přezdívky nebo vlož pozvánkový odkaz.');
      return;
    }

    setBusy(true);
    setNotice('');
    setSearchedOnce(true);
    try {
      if (extracted) {
        const exact = await findProfileByExactHandle(extracted);
        setResults(exact ? [exact] : []);
        if (exact) void hydrateAvatars([exact]);
        if (!exact) {
          setNotice(`Uživatel @${extracted} neexistuje — účet nebyl nalezen a nebyl přidán.`);
        }
      } else {
        const hits = await searchProfilesByHandle(cleaned);
        setResults(hits);
        if (hits.length > 0) void hydrateAvatars(hits);
        if (hits.length === 0) {
          setNotice(`Žádný uživatel s přezdívkou „${cleaned}“ neexistuje.`);
        }
      }
    } catch {
      setResults([]);
      setNotice('Vyhledávání se nezdařilo. Zkontroluj připojení.');
    } finally {
      setBusy(false);
    }
  };

  const onShareInvite = async () => {
    if (!configured || !cloudSession) {
      appAlert('Přihlášení', 'Nejprve se přihlas ke cloudu v Nastavení → Účet, aby byl tvůj profil viditelný.');
      return;
    }
    let handleToShare = ownHandle;
    try {
      const synced = await syncOwnProfileNow();
      if (synced) {
        handleToShare = synced;
        setOwnHandle(synced);
      }
    } catch {
      // continue with local handle if offline
    }
    if (!handleToShare) {
      appAlert('Chybí přezdívka', 'Nejprve si nastav svůj @handle v profilu.');
      return;
    }
    const link = buildFriendInviteUrl(handleToShare);
    await Share.share({
      title: 'Pozvánka do aplikace Forma',
      message: `Přidej si mě ve Formě bez opisování jména! Stačí klepnout na odkaz nebo ho vložit v Přátelích:\n${link}\n(@${handleToShare})`,
    }).catch(() => {});
  };

  const onRedeemInvite = async () => {
    const invited = parseFriendInviteHandle(invitePaste);
    if (!invited) {
      appAlert('Neplatný odkaz', 'Vlož odkaz ve tvaru forma://friend/add?handle=... nebo @přezdívku.');
      return;
    }
    setBusy(true);
    try {
      await syncOwnProfileNow().catch((err) => {
        throw Error(
          err instanceof Error
            ? `Nejprve se nepodařilo zveřejnit tvůj profil: ${err.message}`
            : 'Nejprve zveřejni svůj profil do cloudu.',
        );
      });
      const prof = await sendFriendRequestByHandle(invited);
      setInvitePaste('');
      setInviteOpen(false);
      appAlert('Žádost odeslána', `Uživateli @${prof.handle} (${prof.display_name}) byla odeslána žádost.`);
      await loadFriends();
    } catch (e) {
      appAlert('Nelze přidat', e instanceof Error ? e.message : 'Uživatel nebyl nalezen.');
    } finally {
      setBusy(false);
    }
  };

  const onAdd = async (p: PublicProfile) => {
    if (!configured || !cloudSession) {
      appAlert('Přihlášení', 'Nejprve se přihlas ke cloudu v Nastavení → Účet.');
      return;
    }
    if (p.id === cloudSession.user_id) {
      appAlert('Nelze přidat', 'Nemůžeš si přidat do přátel sám sebe.');
      return;
    }
    setBusy(true);
    try {
      await syncOwnProfileNow().catch((err) => {
        throw Error(
          err instanceof Error
            ? `Tvůj profil ještě není v cloudu: ${err.message}`
            : 'Tvůj profil ještě není v cloudu — zkus to znovu.',
        );
      });
      // Double-check existence strictly on Supabase before creating friendship row
      const verified = await findProfileByExactHandle(p.handle);
      if (!verified) {
        appAlert('Uživatel neexistuje', `Účet @${p.handle} už neexistuje a nebyl přidán.`);
        setResults((prev) => prev.filter((x) => x.id !== p.id));
        return;
      }
      await sendFriendRequest(verified.id);
      appAlert('Odesláno', `Žádost o přátelství pro @${verified.handle} byla odeslána.`);
      await loadFriends();
    } catch (e) {
      appAlert('Nelze odeslat', e instanceof Error ? e.message : 'Žádost se nepodařilo odeslat.');
    } finally {
      setBusy(false);
    }
  };

  const onRespond = async (id: string, status: 'accepted' | 'declined') => {
    try {
      await respondFriendRequest(id, status);
      await loadFriends();
    } catch {
      appAlert('Nepodařilo se aktualizovat žádost.');
    }
  };

  const onRemove = async (id: string) => {
    try {
      await removeFriendship(id);
      await loadFriends();
    } catch {
      appAlert('Nepodařilo se odebrat přítele.');
    }
  };

  const incoming = friendships.filter(
    (f) => f.status === 'pending' && cloudSession && f.addressee_id === cloudSession.user_id,
  );
  const outgoing = friendships.filter(
    (f) => f.status === 'pending' && cloudSession && f.requester_id === cloudSession.user_id,
  );
  const accepted = friendships.filter((f) => f.status === 'accepted');

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <BlurTargetProvider value={blurRef}>
        <SafeAreaView style={s.root} edges={['top', 'bottom']}>
          <BlurTargetView ref={blurRef} style={StyleSheet.absoluteFill} pointerEvents="none">
            <ThemeBackdrop />
          </BlurTargetView>

          <View style={s.header}>
            <Pressable onPress={onClose} style={s.backBtn}>
              <AppIcon name="chevronLeft" size={20} color={theme.accent} />
              <Text style={s.backTxt}>Zpět</Text>
            </Pressable>
            <Text style={s.title}>Přátelé</Text>
            <View style={{ width: 64 }} />
          </View>

          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
            {/* Live Cloud Profile Sync Status */}
            {configured && cloudSession && (
              <SurfaceCard
                style={[
                  s.infoCard,
                  cloudProfileHandle && !cloudProfileError
                    ? { borderColor: theme.recoveryFresh + '55', backgroundColor: theme.recoveryFresh + '12' }
                    : { borderColor: theme.warn + '66', backgroundColor: theme.warn + '14' },
                ]}
              >
                <AppIcon
                  name={cloudProfileHandle && !cloudProfileError ? 'check' : 'alert'}
                  size={17}
                  color={cloudProfileHandle && !cloudProfileError ? theme.recoveryFresh : theme.warn}
                />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.infoTitle}>
                    {cloudProfileHandle
                      ? `Tvůj profil v cloudu: @${cloudProfileHandle}`
                      : 'Tvůj profil ještě není v cloudu'}
                  </Text>
                  <Text style={s.muted}>
                    {cloudProfileError
                      ? cloudProfileError
                      : cloudProfileHandle
                        ? 'Ostatní tě najdou podle @přezdívky i přes pozvánku.'
                        : 'Klepni pro okamžité zveřejnění, aby tě ostatní mohli vyhledat.'}
                  </Text>
                </View>
                {(!cloudProfileHandle || Boolean(cloudProfileError)) && (
                  <Pressable
                    disabled={cloudProfileSyncing}
                    onPress={() =>
                      void syncOwnProfileNow()
                        .then((h) => {
                          if (h) {
                            setOwnHandle(h);
                            appAlert('Hotovo', `Profil @${h} je zveřejněný v cloudu.`);
                          }
                        })
                        .catch((err) =>
                          appAlert('Synchronizace selhala', err instanceof Error ? err.message : 'Zkus to znovu.'),
                        )
                    }
                    style={[s.addBtn, cloudProfileSyncing && { opacity: 0.5 }]}
                  >
                    <Text style={s.addTxt}>{cloudProfileSyncing ? '…' : 'Zveřejnit'}</Text>
                  </Pressable>
                )}
              </SurfaceCard>
            )}

            {/* 1-tap Shareable Invite Link (no typing username!) */}
            <SurfaceCard style={s.card}>
              <View style={s.rowBetween}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.kicker}>POZVAT BEZ OPISOVÁNÍ</Text>
                  <Text style={s.infoTitle}>
                    {ownHandle ? `Tvůj odkaz · @${ownHandle}` : 'Sdílej pozvánkový odkaz'}
                  </Text>
                </View>
                <View style={[s.avatar, { backgroundColor: theme.accentSoft, borderWidth: 1, borderColor: theme.accentBorder }]}>
                  <AppIcon name="share" size={18} color={theme.accent} />
                </View>
              </View>
              <Text style={s.muted}>
                Pošli kamarádovi odkaz zprávou — po klepnutí se mu rovnou otevře žádost o přátelství bez ručního opisování jména.
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <SpringPressable
                  style={[s.primBtn, { flex: 1.35 }]}
                  onPress={() => void onShareInvite()}
                >
                  <AppIcon name="share" size={15} color={theme.onAccent} />
                  <Text style={s.primBtnTxt}>Sdílet pozvánku</Text>
                </SpringPressable>
                <SpringPressable
                  style={[s.secBtn, { flex: 1 }]}
                  onPress={() => setInviteOpen((v) => !v)}
                >
                  <AppIcon name="link" size={14} color={theme.text} />
                  <Text style={s.secBtnTxt}>Mám odkaz</Text>
                </SpringPressable>
              </View>

              {inviteOpen && (
                <View style={{ gap: 8, paddingTop: 4 }}>
                  <TextInput
                    value={invitePaste}
                    onChangeText={setInvitePaste}
                    placeholder="Vlož forma://friend/add?handle=… nebo @jméno"
                    placeholderTextColor={theme.textDim}
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={s.input}
                  />
                  <SpringPressable
                    disabled={busy || !invitePaste.trim()}
                    onPress={() => void onRedeemInvite()}
                    style={[s.primBtn, (!invitePaste.trim() || busy) && { opacity: 0.45 }]}
                  >
                    <AppIcon name="userPlus" size={15} color={theme.onAccent} />
                    <Text style={s.primBtnTxt}>Ověřit a poslat žádost</Text>
                  </SpringPressable>
                </View>
              )}
            </SurfaceCard>

            {/* Strict Search */}
            <SurfaceCard style={s.card}>
              <Text style={s.kicker}>VYHLEDAT PODLE @HANDLE NEBO ODKAZU</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput
                  value={query}
                  onChangeText={(v) => {
                    setQuery(v);
                    setNotice('');
                  }}
                  onSubmitEditing={() => void onSearch()}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[s.input, { flex: 1 }]}
                  placeholder="např. tomas_cz nebo pozvánka"
                  placeholderTextColor={theme.textDim}
                />
                <Pressable onPress={() => void onSearch()} disabled={busy} style={s.searchBtn}>
                  <AppIcon name="search" size={16} color={theme.onAccent} />
                </Pressable>
              </View>
              {Boolean(notice) && (
                <Text style={[s.muted, searchedOnce && results.length === 0 && { color: theme.danger, fontWeight: '700' }]}>
                  {notice}
                </Text>
              )}
            </SurfaceCard>

            {results.map((p) => {
              const avB64 = extractAvatarFromRarity(p.rarity_summary);
              const avUri = avatarsMap[p.id] || (avB64 ? `data:image/jpeg;base64,${avB64}` : undefined);
              return (
              <SurfaceCard key={p.id} style={s.rowCard}>
                <View style={[s.avatar, { overflow: 'hidden' }]}>
                  {avUri ? (
                    <Image source={{ uri: avUri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                  ) : (
                    <AppIcon name="user" size={20} color={theme.accent} />
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.name}>{p.display_name}</Text>
                  <Text style={s.muted}>@{p.handle} · Level {p.level}</Text>
                </View>
                <SpringPressable disabled={busy} onPress={() => void onAdd(p)} style={s.addBtn}>
                  <AppIcon name="userPlus" size={15} color={theme.onAccent} />
                  <Text style={s.addTxt}>Přidat</Text>
                </SpringPressable>
              </SurfaceCard>
              );
            })}

            {!configured && (
              <SurfaceCard style={s.infoCard}>
                <AppIcon name="globe" size={18} color={theme.info} />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={s.infoTitle}>Cloud Supabase EU čeká na připojení</Text>
                  <Text style={s.muted}>
                    Bez připojení aplikace funguje dál 100 % offline.
                  </Text>
                </View>
              </SurfaceCard>
            )}

            {incoming.length > 0 && (
              <SurfaceCard style={s.card}>
                <Text style={s.kicker}>PŘÍCHOZÍ ŽÁDOSTI ({incoming.length})</Text>
                {incoming.map((req) => {
                  const prof = profilesMap[req.requester_id];
                  return (
                    <View key={req.id} style={s.innerRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={s.name}>{prof?.display_name || 'Žádost o přátelství'}</Text>
                        <Text style={s.muted}>
                          {prof ? `@${prof.handle} · Level ${prof.level}` : `ID: ${req.requester_id.slice(0, 8)}…`}
                        </Text>
                      </View>
                      <Pressable onPress={() => void onRespond(req.id, 'accepted')} style={s.addBtn}>
                        <Text style={s.addTxt}>Přijmout</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => void onRespond(req.id, 'declined')}
                        style={[s.addBtn, { backgroundColor: theme.dangerBg }]}
                      >
                        <Text style={[s.addTxt, { color: theme.danger }]}>Odmítnout</Text>
                      </Pressable>
                    </View>
                  );
                })}
              </SurfaceCard>
            )}

            {outgoing.length > 0 && (
              <SurfaceCard style={s.card}>
                <Text style={s.kicker}>ODESLANÉ ŽÁDOSTI ({outgoing.length})</Text>
                {outgoing.map((req) => {
                  const prof = profilesMap[req.addressee_id];
                  return (
                    <View key={req.id} style={s.innerRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={s.name}>{prof?.display_name || 'Čeká na potvrzení'}</Text>
                        <Text style={s.muted}>
                          {prof ? `@${prof.handle}` : `ID: ${req.addressee_id.slice(0, 8)}…`} · čeká na přijetí
                        </Text>
                      </View>
                      <Pressable onPress={() => void onRemove(req.id)} hitSlop={8}>
                        <AppIcon name="close" size={16} color={theme.textMuted} />
                      </Pressable>
                    </View>
                  );
                })}
              </SurfaceCard>
            )}

            {accepted.length > 0 && (
              <SurfaceCard style={s.card}>
                <Text style={s.kicker}>MOJI PŘÁTELÉ ({accepted.length})</Text>
                {accepted.map((f) => {
                  const otherId =
                    cloudSession && f.requester_id === cloudSession.user_id ? f.addressee_id : f.requester_id;
                  const prof = profilesMap[otherId];
                  return (
                    <View key={f.id} style={s.innerRow}>
                      <View style={[s.avatar, { overflow: 'hidden' }]}>
                        {(() => {
                          const avB64 = extractAvatarFromRarity(prof?.rarity_summary);
                          const avUri = avatarsMap[otherId] || (avB64 ? `data:image/jpeg;base64,${avB64}` : undefined);
                          return avUri ? (
                            <Image source={{ uri: avUri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                          ) : (
                            <AppIcon name="user" size={18} color={theme.accent} />
                          );
                        })()}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.name}>{prof?.display_name || 'Přítel'}</Text>
                        <Text style={s.muted}>
                          {prof ? `@${prof.handle} · Level ${prof.level}` : `ID: ${otherId.slice(0, 8)}…`}
                        </Text>
                      </View>
                      <Pressable onPress={() => void onRemove(f.id)} hitSlop={8}>
                        <AppIcon name="trash" size={16} color={theme.danger} />
                      </Pressable>
                    </View>
                  );
                })}
              </SurfaceCard>
            )}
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
    backBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, minWidth: 64, minHeight: 40 },
    backTxt: { color: theme.accent, fontSize: 14, fontWeight: '700' },
    title: { color: theme.text, fontSize: 18, fontWeight: '900' },
    body: { padding: 16, gap: 12, paddingBottom: 32 },
    card: { padding: 15, gap: 10 },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    kicker: { color: theme.accent, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.8 },
    input: {
      backgroundColor: theme.modalCardBg,
      color: theme.text,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 14,
    },
    searchBtn: { width: 46, borderRadius: 12, backgroundColor: theme.accent, alignItems: 'center', justifyContent: 'center' },
    primBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 44,
      borderRadius: 13,
      backgroundColor: theme.accent,
      paddingHorizontal: 12,
    },
    primBtnTxt: { color: theme.onAccent, fontSize: 13.5, fontWeight: '900' },
    secBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 44,
      borderRadius: 13,
      backgroundColor: theme.modalCardBg,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 12,
    },
    secBtnTxt: { color: theme.text, fontSize: 13, fontWeight: '800' },
    muted: { color: theme.textMuted, fontSize: 12, lineHeight: 17 },
    infoCard: { flexDirection: 'row', gap: 10, padding: 14, alignItems: 'center' },
    infoTitle: { color: theme.text, fontSize: 15, fontWeight: '800' },
    rowCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 },
    innerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      padding: 10,
      borderRadius: 13,
      backgroundColor: theme.modalCardBg,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
    },
    avatar: {
      width: 42,
      height: 42,
      borderRadius: 21,
      backgroundColor: theme.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    name: { color: theme.text, fontSize: 14.5, fontWeight: '800' },
    addBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: theme.accent,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    addTxt: { color: theme.onAccent, fontSize: 12.5, fontWeight: '800' },
  });
