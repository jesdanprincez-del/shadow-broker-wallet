import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, IconName } from '../components/Icon';
import { fonts } from '../theme';
import { useTheme } from '../state/ThemeProvider';

type ToastTone = 'default' | 'success' | 'danger';

interface ToastState {
  message: string;
  tone: ToastTone;
  key: number;
}

interface ToastContextValue {
  showToast: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastContextValue>({ showToast: () => undefined });

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<ToastState | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string, tone: ToastTone = 'default') => {
    if (timer.current) {
      clearTimeout(timer.current);
    }
    setToast({ message, tone, key: Date.now() });
    timer.current = setTimeout(() => setToast(null), 2800);
  }, []);

  const value = useMemo(() => ({ showToast }), [showToast]);

  const icon: IconName = toast?.tone === 'success' ? 'checkCircle' : toast?.tone === 'danger' ? 'warning' : 'info';
  const iconColor = toast?.tone === 'success' ? colors.success : toast?.tone === 'danger' ? colors.danger : colors.accent;

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast ? (
        <View pointerEvents="none" style={[styles.wrap, { bottom: insets.bottom + 92 }]}>
          <View
            key={toast.key}
            style={[styles.toast, { backgroundColor: colors.surfaceHigh, borderColor: colors.borderStrong }]}
          >
            <Icon name={icon} size={17} color={iconColor} />
            <Text style={[styles.text, { color: colors.text }]} numberOfLines={3}>
              {toast.message}
            </Text>
          </View>
        </View>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: 20, zIndex: 999 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1,
    maxWidth: 420,
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
  },
  text: { fontFamily: fonts.medium, fontSize: 13.5, flexShrink: 1, lineHeight: 19 },
});
