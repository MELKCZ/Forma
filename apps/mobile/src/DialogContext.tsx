import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useApp } from './AppContext';
import { AppIcon } from './icons';
import type { AppTheme } from './theme';

export type DialogButton = {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void;
};

type DialogPayload = {
  title: string;
  message?: string;
  buttons: DialogButton[];
};

let activeHandler: ((payload: DialogPayload) => void) | null = null;

export function appAlert(title: string, message?: string, buttons?: DialogButton[]): void {
  const safeButtons: DialogButton[] =
    buttons && buttons.length > 0 ? buttons : [{ text: 'OK', style: 'default' }];
  if (activeHandler) {
    activeHandler({ title, message, buttons: safeButtons });
  }
}

export function DialogProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const { theme } = useApp();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const [queue, setQueue] = useState<DialogPayload[]>([]);
  const current = queue[0] ?? null;

  useEffect(() => {
    const handler = (payload: DialogPayload) => {
      setQueue((prev) => [...prev, payload]);
    };
    activeHandler = handler;
    return () => {
      if (activeHandler === handler) activeHandler = null;
    };
  }, []);

  const dismiss = (btn?: DialogButton) => {
    setQueue((prev) => prev.slice(1));
    if (btn?.onPress) {
      setTimeout(() => {
        btn.onPress?.();
      }, 40);
    }
  };

  const hasDestructive = current?.buttons.some((b) => b.style === 'destructive') ?? false;
  const cancelBtn = current?.buttons.find((b) => b.style === 'cancel');
  const useRow = current ? current.buttons.length === 2 : false;

  return (
    <>
      {children}
      <Modal
        visible={Boolean(current)}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => dismiss(cancelBtn)}
      >
        <Pressable style={s.backdrop} onPress={() => (cancelBtn ? dismiss(cancelBtn) : undefined)}>
          <Pressable style={s.card} onPress={() => {}}>
            <View
              style={[
                s.iconRing,
                hasDestructive
                  ? { backgroundColor: theme.dangerBg, borderColor: theme.dangerBorder }
                  : { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder },
              ]}
            >
              <AppIcon
                name={hasDestructive ? 'trash' : 'alert'}
                size={22}
                color={hasDestructive ? theme.danger : theme.accent}
              />
            </View>

            <Text style={s.title}>{current?.title}</Text>
            {current?.message ? <Text style={s.message}>{current.message}</Text> : null}

            <View style={[s.btnGroup, useRow && s.btnRow]}>
              {current?.buttons.map((btn, idx) => {
                const isDestructive = btn.style === 'destructive';
                const isCancel = btn.style === 'cancel';
                const isPrimary = !isDestructive && !isCancel;
                return (
                  <Pressable
                    key={`${btn.text}-${idx}`}
                    onPress={() => dismiss(btn)}
                    style={({ pressed }) => [
                      s.btn,
                      useRow && { flex: 1 },
                      isDestructive && s.btnDestructive,
                      isCancel && s.btnCancel,
                      isPrimary && s.btnPrimary,
                      pressed && { opacity: 0.8 },
                    ]}
                  >
                    <Text
                      style={[
                        s.btnTxt,
                        isDestructive && { color: '#FFFFFF' },
                        isCancel && { color: theme.text },
                        isPrimary && { color: theme.onAccent },
                      ]}
                      numberOfLines={1}
                    >
                      {btn.text}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: theme.overlay,
      justifyContent: 'center',
      alignItems: 'center',
      padding: 24,
    },
    card: {
      width: '100%',
      maxWidth: 340,
      backgroundColor: theme.modalSurface,
      borderRadius: 26,
      borderWidth: 1.2,
      borderColor: theme.glassRimTop,
      padding: 22,
      alignItems: 'center',
      gap: 10,
    },
    iconRing: {
      width: 50,
      height: 50,
      borderRadius: 25,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 4,
    },
    title: {
      color: theme.text,
      fontSize: 18,
      fontWeight: '800',
      textAlign: 'center',
      letterSpacing: -0.2,
    },
    message: {
      color: theme.textMuted,
      fontSize: 14,
      lineHeight: 20,
      textAlign: 'center',
      marginBottom: 4,
    },
    btnGroup: {
      width: '100%',
      gap: 8,
      marginTop: 8,
    },
    btnRow: {
      flexDirection: 'row',
      gap: 10,
    },
    btn: {
      minHeight: 48,
      borderRadius: 15,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 16,
    },
    btnCancel: {
      backgroundColor: theme.modalCardBg,
      borderWidth: 1,
      borderColor: theme.border,
    },
    btnPrimary: {
      backgroundColor: theme.accent,
    },
    btnDestructive: {
      backgroundColor: '#EF4444',
    },
    btnTxt: {
      fontSize: 14.5,
      fontWeight: '800',
    },
  });
