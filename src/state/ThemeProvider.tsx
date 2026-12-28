import React, { createContext, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import type { AppTheme } from '../theme';
import { buildColors, DEFAULT_DASHBOARD_DESIGN, DEFAULT_PALETTE } from '../theme';
import { useSettings } from './SettingsContext';

const ThemeContext = createContext<AppTheme>({
  colors: buildColors(true, 'gold'),
  palette: 'gold',
  dashboardDesign: 'classic',
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { settings } = useSettings();
  const systemScheme = useColorScheme();

  const theme = useMemo<AppTheme>(() => {
    const mode = settings.appearance;
    const dark =
      mode === 'dark' || (mode === 'system' && systemScheme !== 'light');
    const palette = settings.palette ?? DEFAULT_PALETTE;
    const dashboardDesign = settings.dashboardDesign ?? DEFAULT_DASHBOARD_DESIGN;
    return {
      colors: buildColors(dark, palette),
      palette,
      dashboardDesign,
    };
  }, [settings.appearance, settings.palette, settings.dashboardDesign, systemScheme]);

  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): AppTheme {
  return useContext(ThemeContext);
}
