export interface ThemeColors {
  dark: boolean;
  bg: string;
  bgElevated: string;
  surface: string;
  surfaceAlt: string;
  surfaceHigh: string;
  border: string;
  borderStrong: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentText: string;
  accentSoft: string;
  accentBorder: string;
  gold: string;
  success: string;
  successSoft: string;
  danger: string;
  dangerSoft: string;
  warning: string;
  warningSoft: string;
  info: string;
  infoSoft: string;
  testnet: string;
  testnetSoft: string;
  overlay: string;
  inputBg: string;
  shield: string;
}

export const darkColors: ThemeColors = {
  dark: true,
  bg: '#070A0F',
  bgElevated: '#0B1018',
  surface: '#0F1621',
  surfaceAlt: '#151E2C',
  surfaceHigh: '#1B2637',
  border: '#1E2A3B',
  borderStrong: '#2C3A50',
  text: '#F3F6FA',
  textSecondary: '#A7B4C7',
  textMuted: '#6E7E95',
  accent: '#E8B44A',
  accentText: '#1A1205',
  accentSoft: 'rgba(232, 180, 74, 0.13)',
  accentBorder: 'rgba(232, 180, 74, 0.38)',
  gold: '#E8B44A',
  success: '#34D3A6',
  successSoft: 'rgba(52, 211, 166, 0.13)',
  danger: '#FF6B7A',
  dangerSoft: 'rgba(255, 107, 122, 0.13)',
  warning: '#F5A524',
  warningSoft: 'rgba(245, 165, 36, 0.13)',
  info: '#66B2FF',
  infoSoft: 'rgba(102, 178, 255, 0.13)',
  testnet: '#FFB020',
  testnetSoft: 'rgba(255, 176, 32, 0.14)',
  overlay: 'rgba(2, 4, 8, 0.72)',
  inputBg: '#0C121C',
  shield: '#121C2B',
};

export const lightColors: ThemeColors = {
  dark: false,
  bg: '#F3F5F9',
  bgElevated: '#FFFFFF',
  surface: '#FFFFFF',
  surfaceAlt: '#EEF2F7',
  surfaceHigh: '#E4EAF2',
  border: '#DCE3ED',
  borderStrong: '#C3CEDA',
  text: '#0B1220',
  textSecondary: '#4A5A70',
  textMuted: '#7A899D',
  accent: '#B07A1C',
  accentText: '#FFFFFF',
  accentSoft: 'rgba(176, 122, 28, 0.11)',
  accentBorder: 'rgba(176, 122, 28, 0.35)',
  gold: '#B07A1C',
  success: '#0C9B7A',
  successSoft: 'rgba(12, 155, 122, 0.11)',
  danger: '#D93B4C',
  dangerSoft: 'rgba(217, 59, 76, 0.1)',
  warning: '#B26A00',
  warningSoft: 'rgba(178, 106, 0, 0.11)',
  info: '#2563EB',
  infoSoft: 'rgba(37, 99, 235, 0.1)',
  testnet: '#B26A00',
  testnetSoft: 'rgba(178, 106, 0, 0.12)',
  overlay: 'rgba(10, 16, 26, 0.5)',
  inputBg: '#F5F7FB',
  shield: '#0E1724',
};

export interface AppTheme {
  colors: ThemeColors;
}

export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  displayMedium: 'SpaceGrotesk_500Medium',
  display: 'SpaceGrotesk_600SemiBold',
  displayBold: 'SpaceGrotesk_700Bold',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  xxl: 28,
  pill: 999,
} as const;

export const fontSize = {
  xs: 11,
  sm: 13,
  md: 15,
  lg: 17,
  xl: 20,
  xxl: 26,
  display: 34,
  hero: 40,
} as const;
