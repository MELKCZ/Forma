import React, { useMemo, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { BlurTargetView } from 'expo-blur';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp } from './AppContext';
import {
  isCloudConfigured,
  respondFriendRequest,
  sendLiveSessionSignal,
  type IncomingWorkoutInvite,
} from './cloud';
import { appAlert } from './DialogContext';
import { AppIcon } from './icons';
import { BlurTargetProvider, hexToRgba, SpringPressable, SurfaceCard } from './Motion';
import ThemeBackdrop from './ThemeBackdrop';
import type { AppTheme } from './theme';

const initialsOf = (name?: string): string => {
  const clean = (name ?? '').trim();
  if (!clean) return 'AT';
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
};

export default function NotificationsModal({
  onJoinWorkoutInvite,
  onOpenFriends,
  onClose,
}: {
  onJoinWorkoutInvite: (invite: IncomingWorkoutInvite) => Promise<void>;
  onOpenFriends: () => void;
  onClose: () => void;
}): React.ReactElement {
  const {
    theme,
    cloudSession,
    incomingFriendRequests,
    incomingWorkoutInvites,
    inboxLoading,
    refreshInbox,
  } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const blurRef = useRef<View | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleAcceptFriend = async (friendshipId: string, name: string) => {
    if (busyId) return;
    setBusyId(friendshipId);
    try {
      await respondFriendRequest(friendshipId, 'accepted');
      await refreshInbox();
      appAlert('Přátelství přijato', `${name} je teď v tvých přátelích.`);
    } catch {
      appAlert('Chyba', 'Žádost o přátelství se nepodařilo přijmout.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeclineFriend = async (friendshipId: string) => {
    if (busyId) return;
    setBusyId(friendshipId);
    try {
      await respondFriendRequest(friendshipId, 'declined');
      await refreshInbox();
    } catch {
      appAlert('Chyba', 'Žádost se nepodařilo odmítnout.');
    } finally {
      setBusyId(null);
    }
  };

  const handleJoinInvite = async (invite: IncomingWorkoutInvite) => {
    if (busyId) return;
    setBusyId(invite.workout.id);
    try {
      await onJoinWorkoutInvite(invite);
    } catch (err) {
      appAlert('Nelze se připojit', err instanceof Error ? err.message : 'Zkus to prosím znovu.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeclineInvite = async (invite: IncomingWorkoutInvite) => {
    if (busyId) return;
    setBusyId(invite.workout.id);
    try {
      await sendLiveSessionSignal(invite.workout.id, { t: 'decline' });
      await refreshInbox();
    } catch {
      appAlert('Chyba', 'Pozvánku se nepodařilo odmítnout.');
    } finally {
      setBusyId(null);
    }
  };

  const empty =
    incomingWorkoutInvites.length === 0 && incomingFriendRequests.length === 0;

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
            <Text style={s.title}>Oznámení</Text>
            <Pressable
              onPress={() => void refreshInbox()}
              style={s.refreshBtn}
              hitSlop={8}
              accessibilityLabel="Obnovit oznámení"
            >
              <AppIcon name="refresh" size={18} color={theme.accent} />
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={s.body}
            refreshControl={
              <RefreshControl
                refreshing={inboxLoading}
                onRefresh={() => void refreshInbox()}
                tintColor={theme.accent}
                colors={[theme.accent]}
              />
            }
          >
            {!isCloudConfigured() || !cloudSession ? (
              <SurfaceCard style={s.emptyCard}>
                <View style={[s.emptyIcon, { backgroundColor: theme.accentSoft }]}>
                  <AppIcon name="bell" size={26} color={theme.accent} />
                </View>
                <Text style={s.emptyTitle}>Přihlas se pro pozvánky</Text>
                <Text style={s.mutedCenter}>
                  Pozvánky do společného tréninku a žádosti o přátelství vyžadují přihlášení v Nastavení → Účet.
                </Text>
              </SurfaceCard>
            ) : empty ? (
              <SurfaceCard style={s.emptyCard}>
                <View style={[s.emptyIcon, { backgroundColor: theme.surfaceSubtle }]}>
                  <AppIcon name="bell" size={26} color={theme.textMuted} />
                </View>
                <Text style={s.emptyTitle}>Žádná nová oznámení</Text>
                <Text style={s.mutedCenter}>
                  Pozvánky do živého tréninku i nové žádosti o přátelství se ti automaticky objeví tady.
                </Text>
                <SpringPressable
                  onPress={() => {
                    onClose();
                    onOpenFriends();
                  }}
                  style={[s.primBtn, { paddingHorizontal: 20, marginTop: 4 }]}
                >
                  <AppIcon name="users" size={15} color={theme.onAccent} />
                  <Text style={s.primTxt}>Otevřít Přátele</Text>
                </SpringPressable>
              </SurfaceCard>
            ) : (
              <>
                {incomingWorkoutInvites.length > 0 && (
                  <View style={{ gap: 10 }}>
                    <Text style={s.sectionLbl}>
                      POZVÁNKY DO TRÉNINKU ({incomingWorkoutInvites.length})
                    </Text>
                    {incomingWorkoutInvites.map((inv) => {
                      const hostName = inv.hostProfile?.display_name ?? 'Přítel';
                      const hostHandle = inv.hostProfile?.handle;
                      const isBusy = busyId === inv.workout.id;
                      return (
                        <SurfaceCard
                          key={inv.workout.id}
                          style={[s.card, { borderColor: hexToRgba(theme.recoveryFresh, 0.55) }]}
                        >
                          <View style={s.row}>
                            <View
                              style={[
                                s.avatar,
                                {
                                  backgroundColor: hexToRgba(theme.recoveryFresh, 0.18),
                                  borderColor: hexToRgba(theme.recoveryFresh, 0.55),
                                },
                              ]}
                            >
                              <Text style={[s.avatarTxt, { color: theme.recoveryFresh }]}>
                                {initialsOf(hostName)}
                              </Text>
                            </View>
                            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                              <View style={s.liveBadgeRow}>
                                <View style={[s.liveDot, { backgroundColor: theme.recoveryFresh }]} />
                                <Text style={[s.liveBadgeTxt, { color: theme.recoveryFresh }]}>
                                  ŽIVÁ POZVÁNKA
                                </Text>
                              </View>
                              <Text style={s.cardTitle} numberOfLines={1}>
                                {inv.workout.title}
                              </Text>
                              <Text style={s.muted} numberOfLines={1}>
                                Zve tě {hostName}{hostHandle ? ` (@${hostHandle})` : ''}
                              </Text>
                            </View>
                          </View>

                          {inv.cleanMoves.length > 0 && (
                            <View style={s.chipWrap}>
                              {inv.cleanMoves.slice(0, 4).map((mv, idx) => (
                                <View key={`${inv.workout.id}-${idx}`} style={s.moveChip}>
                                  <Text style={s.moveChipTxt} numberOfLines={1}>{mv}</Text>
                                </View>
                              ))}
                              {inv.cleanMoves.length > 4 && (
                                <View style={s.moveChip}>
                                  <Text style={s.moveChipTxt}>+{inv.cleanMoves.length - 4}</Text>
                                </View>
                              )}
                            </View>
                          )}

                          <View style={s.btnRow}>
                            <SpringPressable
                              disabled={isBusy}
                              onPress={() => void handleJoinInvite(inv)}
                              style={[
                                s.primBtn,
                                { flex: 1.5, backgroundColor: theme.recoveryFresh },
                                isBusy && { opacity: 0.55 },
                              ]}
                            >
                              <AppIcon name="dumbbell" size={15} color="#06130B" />
                              <Text style={[s.primTxt, { color: '#06130B' }]}>
                                {isBusy ? 'Připojuji…' : 'Připojit se k tréninku'}
                              </Text>
                            </SpringPressable>
                            <SpringPressable
                              disabled={isBusy}
                              onPress={() => void handleDeclineInvite(inv)}
                              style={[s.secBtn, { flex: 0.8 }, isBusy && { opacity: 0.55 }]}
                            >
                              <Text style={s.secTxt}>Odmítnout</Text>
                            </SpringPressable>
                          </View>
                        </SurfaceCard>
                      );
                    })}
                  </View>
                )}

                {incomingFriendRequests.length > 0 && (
                  <View style={{ gap: 10 }}>
                    <Text style={s.sectionLbl}>
                      ŽÁDOSTI O PŘÁTELSTVÍ ({incomingFriendRequests.length})
                    </Text>
                    {incomingFriendRequests.map(({ friendship, profile }) => {
                      const name = profile?.display_name ?? 'Uživatel';
                      const isBusy = busyId === friendship.id;
                      return (
                        <SurfaceCard key={friendship.id} style={s.card}>
                          <View style={s.row}>
                            <View
                              style={[
                                s.avatar,
                                {
                                  backgroundColor: theme.accentSoft,
                                  borderColor: theme.accentBorder,
                                },
                              ]}
                            >
                              <Text style={[s.avatarTxt, { color: theme.accent }]}>
                                {initialsOf(name)}
                              </Text>
                            </View>
                            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                              <Text style={s.cardTitle} numberOfLines={1}>{name}</Text>
                              <Text style={s.muted} numberOfLines={1}>
                                {profile ? `@${profile.handle} · Level ${profile.level}` : 'Žádost o přátelství'}
                              </Text>
                            </View>
                          </View>
                          <View style={s.btnRow}>
                            <SpringPressable
                              disabled={isBusy}
                              onPress={() => void handleAcceptFriend(friendship.id, name)}
                              style={[s.primBtn, { flex: 1.2 }, isBusy && { opacity: 0.55 }]}
                            >
                              <AppIcon name="check" size={15} color={theme.onAccent} strokeWidth={2.5} />
                              <Text style={s.primTxt}>Přijmout</Text>
                            </SpringPressable>
                            <SpringPressable
                              disabled={isBusy}
                              onPress={() => void handleDeclineFriend(friendship.id)}
                              style={[s.secBtn, { flex: 1 }, isBusy && { opacity: 0.55 }]}
                            >
                              <Text style={s.secTxt}>Odmítnout</Text>
                            </SpringPressable>
                          </View>
                        </SurfaceCard>
                      );
                    })}
                  </View>
                )}
              </>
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
      backgroundColor: theme.useBlur ? 'rgba(10,14,20,0.48)' : theme.bg,
    },
    backBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, minWidth: 64, minHeight: 38 },
    backTxt: { color: theme.accent, fontSize: 14.5, fontWeight: '700' },
    title: { color: theme.text, fontSize: 17, fontWeight: '900' },
    refreshBtn: {
      width: 38,
      height: 38,
      borderRadius: 19,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    body: { padding: 14, gap: 16, paddingBottom: 34 },
    sectionLbl: {
      color: theme.accent,
      fontSize: 11,
      fontWeight: '900',
      letterSpacing: 0.8,
      paddingHorizontal: 2,
    },
    card: { padding: 15, gap: 11 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 11 },
    avatar: {
      width: 44,
      height: 44,
      borderRadius: 22,
      borderWidth: 1.5,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarTxt: { fontSize: 14, fontWeight: '900' },
    liveBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    liveDot: { width: 7, height: 7, borderRadius: 4 },
    liveBadgeTxt: { fontSize: 10, fontWeight: '900', letterSpacing: 0.6 },
    cardTitle: { color: theme.text, fontSize: 15.5, fontWeight: '900' },
    muted: { color: theme.textMuted, fontSize: 12.5 },
    mutedCenter: { color: theme.textMuted, fontSize: 13, textAlign: 'center', lineHeight: 19 },
    chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    moveChip: {
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.borderSubtle,
      borderRadius: 8,
      paddingHorizontal: 9,
      paddingVertical: 4,
      maxWidth: '48%',
    },
    moveChipTxt: { color: theme.text, fontSize: 11.5, fontWeight: '700' },
    btnRow: { flexDirection: 'row', gap: 8 },
    primBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 44,
      borderRadius: 13,
      backgroundColor: theme.accent,
    },
    primTxt: { color: theme.onAccent, fontSize: 13.5, fontWeight: '900' },
    secBtn: {
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 44,
      borderRadius: 13,
      backgroundColor: theme.surfaceSubtle,
      borderWidth: 1,
      borderColor: theme.border,
    },
    secTxt: { color: theme.text, fontSize: 13, fontWeight: '800' },
    emptyCard: { padding: 26, alignItems: 'center', gap: 10, marginTop: 24 },
    emptyTitle: { color: theme.text, fontSize: 16.5, fontWeight: '900', textAlign: 'center' },
    emptyIcon: {
      width: 58,
      height: 58,
      borderRadius: 29,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
