import React, { createContext, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import type { AppTheme } from '../theme';
import { darkColors, lightColors } from '../theme';
import { useSettings } from './SettingsContext';

const ThemeContext = createContext<AppTheme>({ colors: darkColors });

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { settings } = useSettings();
  const systemScheme = useColorScheme();

  const theme = useMemo<AppTheme>(() => {
    const mode = settings.appearance;
    const dark =
      mode === 'dark' || (mode === 'system' && systemScheme !== 'light');
    return { colors: dark ? darkColors : lightColors };
  }, [settings.appearance, systemScheme]);

  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): AppTheme {
  return useContext(ThemeContext);
}
