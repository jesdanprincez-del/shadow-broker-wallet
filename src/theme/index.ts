export type PaletteId = 'gold' | 'ocean' | 'violet' | 'emerald' | 'sunset' | 'mono';
export type DashboardDesign = 'classic' | 'aurora' | 'grid' | 'minimal';
export type LogoStyle = 'circle' | 'rounded' | 'squircle' | 'ring' | 'glass';

export const DEFAULT_PALETTE: PaletteId = 'gold';
export const DEFAULT_DASHBOARD_DESIGN: DashboardDesign = 'classic';
export const DEFAULT_LOGO_STYLE: LogoStyle = 'circle';

export const PALETTE_IDS: PaletteId[] = ['gold', 'ocean', 'violet', 'emerald', 'sunset', 'mono'];

export const PALETTES: Array<{
  id: PaletteId;
  name: string;
  description: string;
  swatches: [string, string, string];
}> = [
  {
    id: 'gold',
    name: 'Shadow Gold',
    description: 'Original obsidian and gold',
    swatches: ['#E8B44A', '#0C131D', '#4CC9F0'],
  },
  {
    id: 'ocean',
    name: 'Lynx Ocean',
    description: 'Cool blue and cyan',
    swatches: ['#4CC9F0', '#071521', '#7C8CFF'],
  },
  {
    id: 'violet',
    name: 'Royal Violet',
    description: 'Purple with soft magenta',
    swatches: ['#B392F0', '#120C20', '#FF6EC7'],
  },
  {
    id: 'emerald',
    name: 'Emerald',
    description: 'Green and teal',
    swatches: ['#34D399', '#081712', '#4CC9F0'],
  },
  {
    id: 'sunset',
    name: 'Sunset Ember',
    description: 'Warm orange and coral',
    swatches: ['#FF9F5A', '#1B0F0A', '#FF6B7A'],
  },
  {
    id: 'mono',
    name: 'Graphite Mono',
    description: 'Neutral silver and slate',
    swatches: ['#D5DDE8', '#111418', '#334155'],
  },
];

export const DASHBOARD_DESIGNS: Array<{
  id: DashboardDesign;
  name: string;
  description: string;
}> = [
  { id: 'classic', name: 'Classic', description: 'Orbs and shield watermark' },
  { id: 'aurora', name: 'Aurora', description: 'Larger glowing colour wash' },
  { id: 'grid', name: 'Grid', description: 'Subtle technical grid lines' },
  { id: 'minimal', name: 'Minimal', description: 'Clean card, no backdrop art' },
];

export const LOGO_STYLES: Array<{
  id: LogoStyle;
  name: string;
  description: string;
}> = [
  { id: 'circle', name: 'Circle', description: 'Round coin badge' },
  { id: 'rounded', name: 'Rounded', description: 'Soft rounded square' },
  { id: 'squircle', name: 'Squircle', description: 'Deep rounded square' },
  { id: 'ring', name: 'Ring', description: 'Coin colour outer ring' },
  { id: 'glass', name: 'Glass', description: 'Frosted framed tile' },
];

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
  /** Dashboard hero card palette (kept deep for contrast in both light and dark modes). */
  heroBg: string;
  heroBorder: string;
  heroText: string;
  heroSubtext: string;
  heroMuted: string;
  heroLabel: string;
  heroChip: string;
  heroOrbA: string;
  heroOrbB: string;
  heroOrbC: string;
}

interface PaletteSurfaces {
  bg: string;
  bgElevated: string;
  surface: string;
  surfaceAlt: string;
  surfaceHigh: string;
  border: string;
  borderStrong: string;
  inputBg: string;
  shield: string;
  accent: string;
  accentText: string;
  heroBg: string;
  heroBorder: string;
  heroOrbA: string;
  heroOrbB: string;
  heroOrbC: string;
}

interface PaletteSpec {
  id: PaletteId;
  dark: PaletteSurfaces;
  light: PaletteSurfaces;
}

const PALETTE_SPECS: Record<PaletteId, PaletteSpec> = {
  gold: {
    id: 'gold',
    dark: {
      bg: '#070A0F',
      bgElevated: '#0B1018',
      surface: '#0F1621',
      surfaceAlt: '#151E2C',
      surfaceHigh: '#1B2637',
      border: '#1E2A3B',
      borderStrong: '#2C3A50',
      inputBg: '#0C121C',
      shield: '#121C2B',
      accent: '#E8B44A',
      accentText: '#1A1205',
      heroBg: '#0C131D',
      heroBorder: 'rgba(232,180,74,0.34)',
      heroOrbA: 'rgba(232,180,74,0.13)',
      heroOrbB: 'rgba(76,201,240,0.07)',
      heroOrbC: 'rgba(255,255,255,0.03)',
    },
    light: {
      bg: '#F3F5F9',
      bgElevated: '#FFFFFF',
      surface: '#FFFFFF',
      surfaceAlt: '#EEF2F7',
      surfaceHigh: '#E4EAF2',
      border: '#DCE3ED',
      borderStrong: '#C3CEDA',
      inputBg: '#F5F7FB',
      shield: '#0E1724',
      accent: '#B07A1C',
      accentText: '#FFFFFF',
      heroBg: '#101824',
      heroBorder: 'rgba(232,180,74,0.42)',
      heroOrbA: 'rgba(232,180,74,0.16)',
      heroOrbB: 'rgba(76,201,240,0.08)',
      heroOrbC: 'rgba(255,255,255,0.04)',
    },
  },
  ocean: {
    id: 'ocean',
    dark: {
      bg: '#061018',
      bgElevated: '#091722',
      surface: '#0C1C2A',
      surfaceAlt: '#112536',
      surfaceHigh: '#173045',
      border: '#163044',
      borderStrong: '#234760',
      inputBg: '#0A1824',
      shield: '#0D2031',
      accent: '#4CC9F0',
      accentText: '#04161F',
      heroBg: '#071521',
      heroBorder: 'rgba(76,201,240,0.36)',
      heroOrbA: 'rgba(76,201,240,0.18)',
      heroOrbB: 'rgba(124,140,255,0.12)',
      heroOrbC: 'rgba(52,211,166,0.06)',
    },
    light: {
      bg: '#F1F7FB',
      bgElevated: '#FFFFFF',
      surface: '#FFFFFF',
      surfaceAlt: '#EAF3FA',
      surfaceHigh: '#DDEBF5',
      border: '#D3E2EE',
      borderStrong: '#B6CCDD',
      inputBg: '#F3F8FC',
      shield: '#0E2637',
      accent: '#0A7EA4',
      accentText: '#FFFFFF',
      heroBg: '#082030',
      heroBorder: 'rgba(76,201,240,0.42)',
      heroOrbA: 'rgba(76,201,240,0.20)',
      heroOrbB: 'rgba(124,140,255,0.12)',
      heroOrbC: 'rgba(52,211,166,0.07)',
    },
  },
  violet: {
    id: 'violet',
    dark: {
      bg: '#0A0712',
      bgElevated: '#0F0B1A',
      surface: '#151022',
      surfaceAlt: '#1D1630',
      surfaceHigh: '#261C3D',
      border: '#2A2140',
      borderStrong: '#3D315B',
      inputBg: '#110D1C',
      shield: '#201734',
      accent: '#B392F0',
      accentText: '#160B2B',
      heroBg: '#120C20',
      heroBorder: 'rgba(179,146,240,0.36)',
      heroOrbA: 'rgba(179,146,240,0.18)',
      heroOrbB: 'rgba(255,110,199,0.10)',
      heroOrbC: 'rgba(88,166,255,0.06)',
    },
    light: {
      bg: '#F7F4FD',
      bgElevated: '#FFFFFF',
      surface: '#FFFFFF',
      surfaceAlt: '#F0EAFB',
      surfaceHigh: '#E6DDF7',
      border: '#E0D6F2',
      borderStrong: '#C8B8E6',
      inputBg: '#F9F6FE',
      shield: '#221638',
      accent: '#7048C8',
      accentText: '#FFFFFF',
      heroBg: '#170E2A',
      heroBorder: 'rgba(179,146,240,0.42)',
      heroOrbA: 'rgba(179,146,240,0.20)',
      heroOrbB: 'rgba(255,110,199,0.11)',
      heroOrbC: 'rgba(88,166,255,0.07)',
    },
  },
  emerald: {
    id: 'emerald',
    dark: {
      bg: '#05100C',
      bgElevated: '#081712',
      surface: '#0B1D17',
      surfaceAlt: '#10271F',
      surfaceHigh: '#163329',
      border: '#19382D',
      borderStrong: '#285544',
      inputBg: '#091611',
      shield: '#0D241C',
      accent: '#34D399',
      accentText: '#04150E',
      heroBg: '#081712',
      heroBorder: 'rgba(52,211,153,0.36)',
      heroOrbA: 'rgba(52,211,153,0.16)',
      heroOrbB: 'rgba(76,201,240,0.08)',
      heroOrbC: 'rgba(232,180,74,0.05)',
    },
    light: {
      bg: '#F1FAF6',
      bgElevated: '#FFFFFF',
      surface: '#FFFFFF',
      surfaceAlt: '#E8F6EF',
      surfaceHigh: '#DAEEE4',
      border: '#CFE8DC',
      borderStrong: '#AFD5C3',
      inputBg: '#F3FBF7',
      shield: '#0C2A20',
      accent: '#0B8F6A',
      accentText: '#FFFFFF',
      heroBg: '#081E17',
      heroBorder: 'rgba(52,211,153,0.42)',
      heroOrbA: 'rgba(52,211,153,0.20)',
      heroOrbB: 'rgba(76,201,240,0.09)',
      heroOrbC: 'rgba(232,180,74,0.06)',
    },
  },
  sunset: {
    id: 'sunset',
    dark: {
      bg: '#120B08',
      bgElevated: '#1A100C',
      surface: '#211510',
      surfaceAlt: '#2C1C15',
      surfaceHigh: '#38241B',
      border: '#3A261C',
      borderStrong: '#583A2B',
      inputBg: '#180E0A',
      shield: '#2A1A13',
      accent: '#FF9F5A',
      accentText: '#1F0D00',
      heroBg: '#1B0F0A',
      heroBorder: 'rgba(255,159,90,0.38)',
      heroOrbA: 'rgba(255,159,90,0.18)',
      heroOrbB: 'rgba(255,107,122,0.10)',
      heroOrbC: 'rgba(255,209,102,0.07)',
    },
    light: {
      bg: '#FDF6F0',
      bgElevated: '#FFFFFF',
      surface: '#FFFFFF',
      surfaceAlt: '#FBEDE2',
      surfaceHigh: '#F7DFCE',
      border: '#F2DAC9',
      borderStrong: '#E4BFA5',
      inputBg: '#FEF8F3',
      shield: '#3B2216',
      accent: '#C25A0F',
      accentText: '#FFFFFF',
      heroBg: '#2A160D',
      heroBorder: 'rgba(255,159,90,0.44)',
      heroOrbA: 'rgba(255,159,90,0.20)',
      heroOrbB: 'rgba(255,107,122,0.12)',
      heroOrbC: 'rgba(255,209,102,0.08)',
    },
  },
  mono: {
    id: 'mono',
    dark: {
      bg: '#080A0D',
      bgElevated: '#0C0F13',
      surface: '#11151A',
      surfaceAlt: '#181D24',
      surfaceHigh: '#20262F',
      border: '#222932',
      borderStrong: '#343E4B',
      inputBg: '#0D1116',
      shield: '#1A2028',
      accent: '#D5DDE8',
      accentText: '#0B0F14',
      heroBg: '#111418',
      heroBorder: 'rgba(213,221,232,0.28)',
      heroOrbA: 'rgba(213,221,232,0.10)',
      heroOrbB: 'rgba(255,255,255,0.05)',
      heroOrbC: 'rgba(255,255,255,0.03)',
    },
    light: {
      bg: '#F4F6F8',
      bgElevated: '#FFFFFF',
      surface: '#FFFFFF',
      surfaceAlt: '#EDF0F3',
      surfaceHigh: '#E2E7EC',
      border: '#DCE2E8',
      borderStrong: '#C1CAD4',
      inputBg: '#F6F8FA',
      shield: '#1B222B',
      accent: '#334155',
      accentText: '#FFFFFF',
      heroBg: '#151A20',
      heroBorder: 'rgba(213,221,232,0.30)',
      heroOrbA: 'rgba(213,221,232,0.12)',
      heroOrbB: 'rgba(255,255,255,0.06)',
      heroOrbC: 'rgba(255,255,255,0.04)',
    },
  },
};

function hexToRgb(hex: string): [number, number, number] {
  const raw = hex.replace('#', '');
  const full = raw.length === 3 ? raw.split('').map(c => c + c).join('') : raw;
  return [
    parseInt(full.slice(0, 2), 16) || 0,
    parseInt(full.slice(2, 4), 16) || 0,
    parseInt(full.slice(4, 6), 16) || 0,
  ];
}

export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function buildColors(dark: boolean, palette: PaletteId = DEFAULT_PALETTE): ThemeColors {
  const spec = PALETTE_SPECS[palette] ?? PALETTE_SPECS.gold;
  const s = dark ? spec.dark : spec.light;
  return {
    dark,
    bg: s.bg,
    bgElevated: s.bgElevated,
    surface: s.surface,
    surfaceAlt: s.surfaceAlt,
    surfaceHigh: s.surfaceHigh,
    border: s.border,
    borderStrong: s.borderStrong,
    text: dark ? '#F3F6FA' : '#0B1220',
    textSecondary: dark ? '#A7B4C7' : '#4A5A70',
    textMuted: dark ? '#6E7E95' : '#7A899D',
    accent: s.accent,
    accentText: s.accentText,
    accentSoft: withAlpha(s.accent, dark ? 0.14 : 0.11),
    accentBorder: withAlpha(s.accent, dark ? 0.4 : 0.36),
    gold: s.accent,
    success: dark ? '#34D3A6' : '#0C9B7A',
    successSoft: dark ? 'rgba(52, 211, 166, 0.13)' : 'rgba(12, 155, 122, 0.11)',
    danger: dark ? '#FF6B7A' : '#D93B4C',
    dangerSoft: dark ? 'rgba(255, 107, 122, 0.13)' : 'rgba(217, 59, 76, 0.1)',
    warning: dark ? '#F5A524' : '#B26A00',
    warningSoft: dark ? 'rgba(245, 165, 36, 0.13)' : 'rgba(178, 106, 0, 0.11)',
    info: dark ? '#66B2FF' : '#2563EB',
    infoSoft: dark ? 'rgba(102, 178, 255, 0.13)' : 'rgba(37, 99, 235, 0.1)',
    testnet: dark ? '#FFB020' : '#B26A00',
    testnetSoft: dark ? 'rgba(255, 176, 32, 0.14)' : 'rgba(178, 106, 0, 0.12)',
    overlay: dark ? 'rgba(2, 4, 8, 0.72)' : 'rgba(10, 16, 26, 0.5)',
    inputBg: s.inputBg,
    shield: s.shield,
    heroBg: s.heroBg,
    heroBorder: s.heroBorder,
    heroText: '#F6F8FC',
    heroSubtext: '#C4D0E0',
    heroMuted: '#8FA1B8',
    heroLabel: '#9FB0C6',
    heroChip: 'rgba(255,255,255,0.07)',
    heroOrbA: s.heroOrbA,
    heroOrbB: s.heroOrbB,
    heroOrbC: s.heroOrbC,
  };
}

export const darkColors: ThemeColors = buildColors(true, 'gold');
export const lightColors: ThemeColors = buildColors(false, 'gold');

export interface AppTheme {
  colors: ThemeColors;
  palette: PaletteId;
  dashboardDesign: DashboardDesign;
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
