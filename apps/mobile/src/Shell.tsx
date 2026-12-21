import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  LayoutAnimation,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  UIManager,
  View,
} from 'react-native';
import { BlurTargetView } from 'expo-blur';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { dayKey, shiftDay } from '@forma/domain/journal';
import { encodeMovesWithPhoto } from '@forma/domain/cloudMedia';
import type { Draft, Entry, ScreenProps } from '@forma/domain';
import { appAlert, DialogProvider } from './DialogContext';
import { AppProvider, useApp } from './AppContext';
import {
  deleteCloudWorkout,
  deleteCloudWorkoutsByMatch,
  handleOAuthCallbackUrl,
  isCloudConfigured,
  isCloudMediaUri,
  parseFriendInviteHandle,
  publishWorkoutToCloud,
  queuePendingCloudDelete,
  sendFriendRequestByHandle,
  sendLiveSessionSignal,
  uploadPhotoToCloud,
  type IncomingWorkoutInvite,
} from './cloud';
import { compressPhotoForCloud } from './photoCache';
import { AppIcon, type IconName } from './icons';
import type { I18nKey } from './i18n';
import type { AppTheme } from './theme';
import { AnimatedScene, BlurTargetProvider, LiquidSegmentControl, LiquidTabBar, SpringPressable } from './Motion';
import ThemeBackdrop from './ThemeBackdrop';
import ActiveWorkoutModal from './ActiveWorkoutModal';
import { requestNotificationPermissionOnce, syncWorkoutNotification } from './workoutNotification';
import { openJournal, type Journal } from './store';
import Catalog from './Catalog';
import Weekly from './Weekly';
import Food from './Food';
import Gym from './Gym';
import Progress from './Progress';
import Today from './Today';
import Editor from './Editor';
import Backup from './Backup';
import Growth from './Growth';
import Scanner from './Scanner';
import Settings from './Settings';
import CalendarModal from './CalendarModal';
import NotificationsModal from './NotificationsModal';
import Onboarding from './Onboarding';

type NavTab = {
  id: number;
  labelKey: I18nKey;
  icon: IconName;
};

const ALL_TABS: readonly NavTab[] = [
  { id: 0, labelKey: 'navToday', icon: 'home' },
  { id: 1, labelKey: 'navFood', icon: 'utensils' },
  { id: 2, labelKey: 'navGym', icon: 'dumbbell' },
  { id: 3, labelKey: 'navProgress', icon: 'trendUp' },
  { id: 4, labelKey: 'navGrowth', icon: 'ruler' },
];

function Timer({ entry, stop }: { entry: Entry; stop: () => void }) {
  const { theme, t } = useApp();
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  const seconds = Math.max(0, Math.ceil(((entry.deadline ?? 0) - now) / 1000));
  if (!seconds) return null;
  return (
    <Pressable
      onPress={stop}
      style={{
        backgroundColor: theme.accent,
        paddingHorizontal: 18,
        paddingVertical: 13,
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <AppIcon name="timer" size={18} color={theme.onAccent} strokeWidth={2.2} />
        <Text style={{ fontWeight: '900', color: theme.onAccent, fontSize: 15.5, fontVariant: ['tabular-nums'] }}>
          {t('restLabel')}  {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
        <Text style={{ fontWeight: '900', color: theme.onAccent, fontSize: 14.5 }}>{t('endRest')}</Text>
        <AppIcon name="close" size={16} color={theme.onAccent} strokeWidth={2.4} />
      </View>
    </Pressable>
  );
}

function WorkoutBubble({
  workout,
  setsCount,
  onPress,
}: {
  workout: Entry;
  setsCount: number;
  onPress: () => void;
}) {
  const { theme } = useApp();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const elapsed = Math.max(0, Math.floor((now - workout.created) / 1000));
  const h = Math.floor(elapsed / 3600);
  const m = Math.floor((elapsed % 3600) / 60);
  const r = String(elapsed % 60).padStart(2, '0');
  const clock = h > 0 ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${String(m).padStart(2, '0')}:${r}`;

  return (
    <SpringPressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Otevřít probíhající trénink ${workout.name}`}
      style={{
        position: 'absolute',
        right: 14,
        bottom: 82,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: theme.modalSurface,
        borderColor: theme.accent,
        borderWidth: 1.5,
        borderRadius: 999,
        paddingVertical: 10,
        paddingHorizontal: 14,
        elevation: 10,
        shadowColor: '#000',
        shadowOpacity: 0.45,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
      }}
    >
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: theme.recoveryFresh }} />
      <Text style={{ color: theme.text, fontSize: 13.5, fontWeight: '800' }}>Trénink</Text>
      <Text style={{ color: theme.accent, fontSize: 13.5, fontWeight: '900', fontVariant: ['tabular-nums'] }}>
        {clock}
      </Text>
      {setsCount > 0 && (
        <View style={{ backgroundColor: theme.accentSoft, borderRadius: 99, paddingHorizontal: 7, paddingVertical: 1 }}>
          <Text style={{ color: theme.accent, fontSize: 11, fontWeight: '800', fontVariant: ['tabular-nums'] }}>
            {setsCount}
          </Text>
        </View>
      )}
    </SpringPressable>
  );
}

function ShellInner({
  store,
  all,
  loaded,
  refresh,
}: {
  store: Journal;
  all: Entry[];
  loaded: boolean;
  refresh: () => Promise<void>;
}) {
  const { prefs, theme, profile, reloadCloudSession, inboxCount, refreshInbox, cloudProfileHandle, t } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const blurTargetRef = useRef<View | null>(null);

  const [tab, go] = useState(0);
  const [chosen, pick] = useState<string>();
  const [today, setToday] = useState(dayKey());
  const [draft, setDraft] = useState<Draft>();
  const [backup, setBackup] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  const [scan, setScan] = useState(false);
  const [recipes, showRecipes] = useState(0);
  const [workoutModalOpen, setWorkoutModalOpen] = useState(false);
  const [workoutInitialMove, setWorkoutInitialMove] = useState<string | null>(null);
  const [workoutAutoFinish, setWorkoutAutoFinish] = useState(false);
  const { cloudSession } = useApp();

  const day = chosen ?? today;

  const activeWorkout = useMemo(
    () =>
      all
        .filter((e) => e.kind === 'workout' && !e.ended)
        .sort((a, b) => b.created - a.created)[0],
    [all],
  );
  const activeWorkoutSets = useMemo(
    () => (activeWorkout ? all.filter((e) => e.kind === 'set' && e.session === activeWorkout.id) : []),
    [all, activeWorkout],
  );
  const activeWorkoutMovesCount = useMemo(() => {
    if (!activeWorkout) return 0;
    const seen = new Set<string>();
    for (const m of activeWorkout.moves ?? []) seen.add(m.trim().toLowerCase());
    for (const st of activeWorkoutSets) seen.add(st.name.trim().toLowerCase());
    return seen.size;
  }, [activeWorkout, activeWorkoutSets]);

  useEffect(() => {
    if (!loaded) return;
    if (activeWorkout) {
      syncWorkoutNotification({
        name: activeWorkout.name,
        created: activeWorkout.created,
        setsCount: activeWorkoutSets.length,
        movesCount: activeWorkoutMovesCount,
      });
    } else {
      syncWorkoutNotification(null);
      setWorkoutModalOpen(false);
    }
  }, [loaded, activeWorkout?.id, activeWorkout?.name, activeWorkout?.created, activeWorkoutSets.length, activeWorkoutMovesCount]);

  const openActiveWorkout = useCallback((moveName?: string | null, autoFin = false) => {
    setWorkoutInitialMove(moveName ?? null);
    setWorkoutAutoFinish(autoFin);
    setWorkoutModalOpen(true);
    void requestNotificationPermissionOnce();
  }, []);

  const handleJoinWorkoutInvite = useCallback(
    async (invite: IncomingWorkoutInvite) => {
      const hostName = invite.hostProfile?.display_name ?? 'Přítel';
      const myName = profile.displayName || cloudSession?.email?.split('@')[0] || 'Atlet';
      const myHandle = cloudProfileHandle || profile.handle || undefined;

      const joinWithSettings = async (targetWorkout?: Entry) => {
        await sendLiveSessionSignal(invite.workout.id, {
          t: 'join',
          name: myName,
          handle: myHandle,
        });
        let prevSettings: Record<string, unknown> = {};
        if (targetWorkout?.settings) {
          try {
            const p = JSON.parse(targetWorkout.settings);
            if (p && typeof p === 'object') prevSettings = p as Record<string, unknown>;
          } catch {
            // ignore
          }
        }
        const liveSettings = JSON.stringify({
          ...prevSettings,
          liveRoomId: invite.roomId,
          liveHostWorkoutId: invite.workout.id,
          liveHostId: invite.workout.author_id,
          liveHostName: hostName,
          liveRole: 'guest',
        });

        if (targetWorkout) {
          const { day: _d, created: _c, updated: _u, zone: _z, offset: _o, ...base } = targetWorkout;
          const seen = new Set<string>();
          const mergedMoves: string[] = [];
          for (const mv of [...(targetWorkout.moves ?? []), ...invite.cleanMoves]) {
            const k = mv.trim().toLowerCase();
            if (mv.trim() && !seen.has(k)) {
              seen.add(k);
              mergedMoves.push(mv.trim());
            }
          }
          await store.save(targetWorkout.day, {
            ...base,
            kind: 'workout',
            moves: mergedMoves,
            settings: liveSettings,
          });
        } else {
          await store.save(dayKey(), {
            kind: 'workout',
            name: invite.workout.title || 'Společný trénink',
            moves: invite.cleanMoves,
            settings: liveSettings,
          });
        }
        await refresh();
        await refreshInbox();
        setNotificationsOpen(false);
        go(2);
        openActiveWorkout(null);
      };

      if (activeWorkout) {
        appAlert(
          'Připojit probíhající trénink?',
          `Už máš spuštěný trénink „${activeWorkout.name}“. Chceš ho propojit se společným tréninkem od ${hostName} a doplnit chybějící cviky?`,
          [
            { text: 'Zrušit', style: 'cancel' },
            { text: 'Propojit', onPress: () => void joinWithSettings(activeWorkout) },
          ],
        );
        return;
      }
      await joinWithSettings();
    },
    [activeWorkout, cloudProfileHandle, cloudSession?.email, openActiveWorkout, profile.displayName, profile.handle, refresh, refreshInbox, store],
  );

  const deleteWorkoutWithSets = async (workoutId: string) => {
    const target = all.find((e) => e.id === workoutId);
    const linkedSets = all.filter((e) => e.kind === 'set' && e.session === workoutId);
    for (const st of linkedSets) {
      await store.remove(st.id);
    }
    await store.remove(workoutId);
    await refresh();
    if (target && target.kind === 'workout' && isCloudConfigured() && cloudSession) {
      let cloudId: string | undefined;
      if (target.settings) {
        try {
          const cfg = JSON.parse(target.settings) as { cloudId?: unknown };
          if (typeof cfg.cloudId === 'string' && cfg.cloudId.trim()) cloudId = cfg.cloudId.trim();
        } catch {
          // ignore
        }
      }
      try {
        if (cloudId) {
          await deleteCloudWorkout(cloudId);
        } else {
          await deleteCloudWorkoutsByMatch(target.day, target.name);
        }
      } catch {
        await queuePendingCloudDelete({ cloudId, day: target.day, title: target.name });
      }
    }
  };

  // Handle Google OAuth & Workout Notification deep-links
  useEffect(() => {
    const onUrl = (url: string | null) => {
      if (!url) return;
      if (url.startsWith('forma://workout/finish')) {
        setWorkoutAutoFinish(true);
        setWorkoutModalOpen(true);
        return;
      }
      if (url.startsWith('forma://workout/open')) {
        setWorkoutAutoFinish(false);
        setWorkoutModalOpen(true);
        return;
      }
      if (url.startsWith('forma://friend/add')) {
        const invitedHandle = parseFriendInviteHandle(url);
        if (!invitedHandle) {
          appAlert('Neplatná pozvánka', 'Pozvánkový odkaz neobsahuje platnou přezdívku.');
          return;
        }
        appAlert(
          'Pozvánka od přítele',
          `Chceš poslat žádost o přátelství uživateli @${invitedHandle}? Systém nejdřív ověří, že účet opravdu existuje.`,
          [
            { text: 'Zrušit', style: 'cancel' },
            {
              text: 'Poslat žádost',
              onPress: () => {
                void sendFriendRequestByHandle(invitedHandle)
                  .then((prof) => {
                    appAlert('Žádost odeslána', `Uživateli @${prof.handle} (${prof.display_name}) byla odeslána žádost.`);
                  })
                  .catch((err) => {
                    appAlert(
                      'Nelze přidat',
                      err instanceof Error ? err.message : 'Uživatel nebyl nalezen nebo nejsi přihlášen.',
                    );
                  });
              },
            },
          ],
        );
        return;
      }
      void handleOAuthCallbackUrl(url)
        .then(async (session) => {
          if (session) {
            await reloadCloudSession();
            appAlert('Přihlášeno přes Google', `Vítej zpět (${session.email ?? 'účet připojen'}).`);
          }
        })
        .catch(() => {
          appAlert('Přihlášení přes Google', 'Nepodařilo se dokončit přihlášení.');
        });
    };
    void Linking.getInitialURL().then(onUrl);
    const sub = Linking.addEventListener('url', (ev) => onUrl(ev.url));
    return () => sub.remove();
  }, [reloadCloudSession]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', () => setToday(dayKey()));
    const timer = setInterval(() => setToday(dayKey()), 30000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (tab === 1 && !prefs.visibility.foodTab) go(0);
    if (tab === 2 && !prefs.visibility.gymTab) go(0);
    if (tab === 3 && !prefs.visibility.progressTab) go(0);
    if (tab === 4 && !prefs.visibility.growthTab) go(0);
  }, [tab, prefs.visibility.foodTab, prefs.visibility.gymTab, prefs.visibility.progressTab, prefs.visibility.growthTab]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tab) {
        go(0);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [tab]);

  const dayEntries = useMemo(() => all.filter((e) => e.day === day), [all, day]);
  const saveEntry = useCallback(async (input: Draft) => {
    const e = await store.save(day, input);
    await refresh();
    return e;
  }, [store, day, refresh]);
  const removeEntry = useCallback(async (id: string) => {
    await store.remove(id);
    await refresh();
  }, [store, refresh]);
  const addEntry = useCallback<ScreenProps['add']>(
    (kind, preset) => setDraft({ name: '', ...preset, kind, id: undefined }),
    [],
  );

  const props = useMemo<ScreenProps>(() => ({
    day,
    all,
    entries: dayEntries,
    add: addEntry,
    edit: setDraft,
    save: saveEntry,
    remove: removeEntry,
  }), [day, all, dayEntries, addEntry, saveEntry, removeEntry]);

  const recent = all.find((e) => e.kind === 'set');
  const running =
    recent?.deadline &&
    recent.deadline > Date.now() &&
    !all.find((e) => e.id === recent.session)?.ended;

  const visibleTabs = useMemo(
    () =>
      ALL_TABS.filter((item) => {
        if (item.id === 1 && !prefs.visibility.foodTab) return false;
        if (item.id === 2 && !prefs.visibility.gymTab) return false;
        if (item.id === 3 && !prefs.visibility.progressTab) return false;
        if (item.id === 4 && !prefs.visibility.growthTab) return false;
        return true;
      }),
    [prefs.visibility.foodTab, prefs.visibility.gymTab, prefs.visibility.progressTab, prefs.visibility.growthTab],
  );

  const foodSubTabs: readonly I18nKey[] = [
    'foodTabDiary',
    'foodTabCatalog',
    'foodTabWeekly',
  ];

  const localeTag = prefs.locale === 'cs' ? 'cs-CZ' : 'en-US';
  const dateLabel = new Date(day + 'T12:00:00').toLocaleDateString(localeTag, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(day.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' } : {}),
  });

  const activeTabMeta = ALL_TABS.find((item) => item.id === tab) ?? ALL_TABS[0];
  const heading = tab === 0 && day !== today ? t('diaryTitle') : t(activeTabMeta.labelKey);

  // Show onboarding automatically on brand-new launch (only if not yet completed and not manually dismissed)
  const shouldAutoShowOnboarding = loaded && !profile.completed && !onboardingDismissed;

  return (
    <BlurTargetProvider value={blurTargetRef}>
    <SafeAreaView style={s.page}>
      <BlurTargetView ref={blurTargetRef} style={StyleSheet.absoluteFill} pointerEvents="none">
        <ThemeBackdrop />
      </BlurTargetView>
      <StatusBar style={theme.statusBar} />
      <View style={s.head}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.logo}>F O R M A</Text>
          <Text style={s.title} numberOfLines={1} adjustsFontSizeToFit>
            {heading}
          </Text>
        </View>

        <View style={s.datePill}>
          <Pressable
            style={s.dateStep}
            accessibilityLabel={prefs.locale === 'cs' ? 'Předchozí den' : 'Previous day'}
            onPress={() => pick(shiftDay(day, -1))}
          >
            <AppIcon name="chevronLeft" size={18} color={theme.text} />
          </Pressable>
          <Pressable
            style={s.dateCenter}
            accessibilityLabel={prefs.locale === 'cs' ? 'Otevřít kalendář dnů' : 'Open calendar'}
            onPress={() => setCalendarOpen(true)}
          >
            <AppIcon name="calendar" size={13} color={day === today ? theme.textMuted : theme.accent} />
            <Text
              style={{ color: day === today ? theme.text : theme.accent, fontWeight: '800', fontSize: 12.5 }}
              numberOfLines={1}
            >
              {dateLabel}
            </Text>
          </Pressable>
          <Pressable
            style={s.dateStep}
            accessibilityLabel={prefs.locale === 'cs' ? 'Další den' : 'Next day'}
            disabled={day >= today}
            onPress={() => pick(shiftDay(day, 1))}
          >
            <AppIcon name="chevronRight" size={18} color={day >= today ? theme.textDim : theme.text} />
          </Pressable>
        </View>

        {prefs.visibility.social && (
          <Pressable
            style={s.settingsBtn}
            accessibilityLabel="Oznámení a pozvánky"
            onPress={() => {
              void refreshInbox();
              setNotificationsOpen(true);
            }}
          >
            <AppIcon name="bell" size={19} color={inboxCount > 0 ? theme.accent : theme.text} />
            {inboxCount > 0 && (
              <View style={[s.bellBadge, { backgroundColor: theme.danger }]}>
                <Text style={s.bellBadgeTxt}>{inboxCount > 9 ? '9+' : inboxCount}</Text>
              </View>
            )}
          </Pressable>
        )}

        <Pressable
          style={s.settingsBtn}
          accessibilityLabel={t('settingsTitle')}
          onPress={() => setSettingsOpen(true)}
        >
          <AppIcon name="settings" size={19} color={theme.text} />
        </Pressable>
      </View>

      {tab === 1 && (
        <View style={s.subTabRow}>
          <LiquidSegmentControl
            items={foodSubTabs.map((labelKey, i) => ({
              key: String(i),
              label: t(labelKey),
              color: i === 0 ? theme.foodAccent : i === 1 ? theme.accent : theme.recipeAccent,
            }))}
            activeKey={String(recipes)}
            onChange={(k) => {
              LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
              showRecipes(Number(k));
            }}
            compact
          />
        </View>
      )}

      <View style={{ flex: 1 }}>
        <AnimatedScene key={tab === 1 ? `1-${recipes}` : String(tab)} axis="y">
          {tab === 0 ? (
            <Today
              {...props}
              go={(i, foodSub) => {
                showRecipes(foodSub ?? 0);
                go(i);
              }}
              openScan={() => setScan(true)}
              openWorkout={() => openActiveWorkout(null)}
            />
          ) : tab === 1 ? (
            recipes === 2 ? (
              <Weekly key={day} {...props} />
            ) : recipes === 1 ? (
              <Catalog {...props} />
            ) : (
              <Food {...props} openScan={() => setScan(true)} />
            )
          ) : tab === 2 ? (
            <Gym
              {...props}
              openActiveWorkout={openActiveWorkout}
              onOpenNotifications={() => {
                void refreshInbox();
                setNotificationsOpen(true);
              }}
            />
          ) : tab === 3 ? (
            <Progress {...props} />
          ) : (
            <Growth {...props} />
          )}
        </AnimatedScene>
      </View>

      {activeWorkout && !workoutModalOpen && (
        <WorkoutBubble
          workout={activeWorkout}
          setsCount={activeWorkoutSets.length}
          onPress={() => openActiveWorkout(null)}
        />
      )}

      {activeWorkout && (
        <ActiveWorkoutModal
          visible={workoutModalOpen}
          workout={activeWorkout}
          all={all}
          day={day}
          initialMove={workoutInitialMove}
          autoFinish={workoutAutoFinish}
          save={props.save}
          edit={props.edit}
          remove={props.remove}
          onMinimize={() => {
            setWorkoutAutoFinish(false);
            setWorkoutModalOpen(false);
          }}
          onDiscard={async () => {
            await deleteWorkoutWithSets(activeWorkout.id);
            setWorkoutModalOpen(false);
          }}
          onFinish={async (name, settings) => {
            const endedTs = Date.now();
            const { day: _d, created: _c, updated: _u, zone: _z, offset: _o, ...base } = activeWorkout;
            await props.save({ ...base, kind: 'workout', name, ended: endedTs, settings });
            setWorkoutModalOpen(false);
            go(2);
            if (isCloudConfigured() && cloudSession) {
              try {
                const cfg = JSON.parse(settings) as {
                  visibility?: string;
                  durationMin?: number;
                  volumeKg?: number;
                  setsCount?: number;
                  category?: string;
                  difficulty?: string;
                  difficultyNum?: number;
                  text?: string;
                  photo?: string;
                  moves?: string[];
                  cloudId?: string;
                };
                if (cfg.visibility === 'friends' || cfg.visibility === 'public') {
                  let photoUrl: string | undefined;
                  if (cfg.photo) {
                    if (isCloudMediaUri(cfg.photo)) {
                      photoUrl = cfg.photo;
                    } else if (cfg.photo.startsWith('file://')) {
                      photoUrl = await uploadPhotoToCloud(cfg.photo, 'workout', cfg.visibility).catch(() => undefined);
                    }
                  }
                  const cleanMoves = cfg.moves ?? activeWorkout.moves ?? [];
                  const cloudMoves = photoUrl
                    ? cleanMoves
                    : encodeMovesWithPhoto(
                        cleanMoves,
                        cfg.photo ? await compressPhotoForCloud(cfg.photo, 640, 68) : undefined,
                        72,
                      );
                  const cloudId = await publishWorkoutToCloud({
                    title: name,
                    day: activeWorkout.day,
                    duration_min: cfg.durationMin,
                    volume_kg: cfg.volumeKg ?? 0,
                    sets_count: cfg.setsCount ?? activeWorkoutSets.length,
                    category: cfg.category,
                    difficulty: cfg.difficulty,
                    difficulty_num: cfg.difficultyNum,
                    public_text: cfg.text,
                    moves_json: cloudMoves,
                    photo_url: photoUrl ?? null,
                    visibility: cfg.visibility,
                  });
                  if (cloudId) {
                    await props.save({
                      ...base,
                      kind: 'workout',
                      name,
                      ended: endedTs,
                      settings: JSON.stringify({ ...cfg, ...(photoUrl ? { photo: photoUrl } : {}), cloudId }),
                    });
                  }
                }
              } catch {
                appAlert(
                  'Uloženo v telefonu',
                  'Trénink je bezpečně uložen lokálně. Na feed přátel se nahraje automaticky při dalším připojení k internetu.',
                );
              }
            }
          }}
        />
      )}

      {scan && (
        <Scanner
          close={() => setScan(false)}
          choose={(food) => {
            setScan(false);
            setDraft(food);
          }}
        />
      )}

      {!!running && recent && (
        <Timer
          key={recent.id}
          entry={recent}
          stop={() =>
            props
              .save({ ...recent, deadline: undefined })
              .catch(() => appAlert(t('restLabel'), 'Pauzu nelze ukončit.'))
          }
        />
      )}

      <LiquidTabBar
        tabs={visibleTabs.map((item) => ({
          id: item.id,
          label: t(item.labelKey),
          icon: item.icon,
          color:
            item.id === 0
              ? theme.accent
              : item.id === 1
                ? theme.foodAccent
                : item.id === 2
                  ? theme.gymAccent
                  : item.id === 3
                    ? theme.info
                    : theme.growthAccent,
        }))}
        activeId={tab}
        onSelect={go}
      />

      {draft && (
        <Editor
          initial={draft}
          day={draft.id ? all.find((e) => e.id === draft.id)?.day ?? day : day}
          history={all}
          save={props.save}
          remove={props.remove}
          close={() => setDraft(undefined)}
        />
      )}

      {backup && (
        <Backup
          store={store}
          empty={!all.length}
          refresh={refresh}
          close={() => setBackup(false)}
        />
      )}

      {settingsOpen && (
        <Settings
          close={() => setSettingsOpen(false)}
          openBackup={() => setBackup(true)}
          openOnboarding={() => setOnboardingOpen(true)}
          save={props.save}
          all={all}
        />
      )}

      {calendarOpen && (
        <CalendarModal
          all={all}
          selectedDay={day}
          today={today}
          onPickDay={pick}
          onClose={() => setCalendarOpen(false)}
        />
      )}

      {notificationsOpen && (
        <NotificationsModal
          onJoinWorkoutInvite={handleJoinWorkoutInvite}
          onOpenFriends={() => go(2)}
          onClose={() => setNotificationsOpen(false)}
        />
      )}

      {(onboardingOpen || shouldAutoShowOnboarding) && (
        <Onboarding
          all={all}
          day={day}
          save={props.save}
          canDismiss={onboardingOpen && profile.completed}
          onDone={() => {
            setOnboardingOpen(false);
            setOnboardingDismissed(true);
          }}
        />
      )}
    </SafeAreaView>
    </BlurTargetProvider>
  );
}

function Body({ store }: { store: Journal }) {
  const [all, setAll] = useState<Entry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const refresh = async () => setAll(await store.list());

  useEffect(() => {
    void refresh()
      .then(() => setLoaded(true))
      .catch(() => {
        setLoaded(true);
        appAlert('Deník nelze načíst.');
      });
  }, []);

  const saveForProvider = async (draft: Draft) => {
    const e = await store.save(dayKey(), draft);
    await refresh();
    return e;
  };

  return (
    <AppProvider
      all={all}
      save={saveForProvider}
      listRawForSync={store.listRawForSync}
      applyRemoteRows={store.applyRemoteRows}
      onAfterSync={refresh}
    >
      <DialogProvider>
        <ShellInner store={store} all={all} loaded={loaded} refresh={refresh} />
      </DialogProvider>
    </AppProvider>
  );
}

export default function Shell() {
  const [store, setStore] = useState<Journal>();
  const [error, fail] = useState(false);

  useEffect(() => {
    openJournal().then(setStore).catch(() => fail(true));
  }, []);

  return (
    <SafeAreaProvider>
      {store ? (
        <Body store={store} />
      ) : (
        <SafeAreaView style={bootStyles.page}>
          <StatusBar style="light" />
          {error ? (
            <Text style={bootStyles.err}>
              Šifrovaný deník se nepodařilo otevřít. Zkus aplikaci spustit znovu. Data nemaž.
            </Text>
          ) : (
            <ActivityIndicator color="#4F8CFF" size="large" />
          )}
        </SafeAreaView>
      )}
    </SafeAreaProvider>
  );
}

const bootStyles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#0B0E14', justifyContent: 'center', alignItems: 'center' },
  err: { color: '#F3F6FB', padding: 30, fontSize: 16, textAlign: 'center', lineHeight: 23 },
});

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    page: { flex: 1, backgroundColor: theme.bg },
    head: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingTop: 8,
      paddingBottom: 10,
      gap: 8,
    },
    logo: { color: theme.accent, fontSize: 10, fontWeight: '900', letterSpacing: 1.6 },
    title: { color: theme.text, fontSize: 25, fontWeight: '900', letterSpacing: -0.6 },
    datePill: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 14,
      height: 44,
      paddingHorizontal: 2,
    },
    dateStep: { width: 28, height: 42, alignItems: 'center', justifyContent: 'center' },
    dateCenter: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 4,
      height: 42,
      maxWidth: 108,
    },
    settingsBtn: {
      width: 40,
      height: 40,
      borderRadius: 13,
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    bellBadge: {
      position: 'absolute',
      top: -4,
      right: -4,
      minWidth: 18,
      height: 18,
      borderRadius: 9,
      paddingHorizontal: 4,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1.5,
      borderColor: theme.bg,
    },
    bellBadgeTxt: { color: '#FFFFFF', fontSize: 10, fontWeight: '900' },
    subTabRow: {
      marginHorizontal: 14,
      marginBottom: 8,
    },
    subTab: {
      flex: 1,
      minHeight: 40,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.card,
      alignItems: 'center',
      justifyContent: 'center',
    },
    nav: {
      flexDirection: 'row',
      backgroundColor: theme.navBg,
      borderTopColor: theme.border,
      borderTopWidth: 1,
      paddingTop: 4,
      paddingBottom: 4,
    },
    navItem: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 3,
      minHeight: 58,
    },
    navPill: {
      width: 52,
      height: 30,
      borderRadius: 15,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
  });
