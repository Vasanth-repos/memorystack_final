import { useStore } from '../store/useStore';

export const LIGHT_COLORS = {
  bg: '#F7F7F8',
  card: '#FFFFFF',
  ink: '#161A23',
  muted: '#737784',
  line: '#E8E8EC',
  primary: '#6C4EF5',
  soft: '#EEEAFE',
  success: '#18A873',
  warning: '#F29339',
  danger: '#E45353',
  inputBg: '#FBFBFC',
  inputBorder: '#DFDFE4',
  track: '#ECECF0',
  dangerSoft: '#FEF2F2',
  pillRedBg: '#FDEAEA',
  pillGreenBg: '#E7F8F1',
  pillOrangeBg: '#FFF1E3',
  pillGrayBg: '#EFEFF2',
} as const;

export const DARK_COLORS = {
  bg: '#0B0F19',
  card: '#131926',
  ink: '#F1F5F9',
  muted: '#94A3B8',
  line: '#232B3E',
  primary: '#8B74FF',
  soft: '#221C42',
  success: '#10B981',
  warning: '#F59E0B',
  danger: '#F87171',
  inputBg: '#1A2233',
  inputBorder: '#2C364E',
  track: '#1E293B',
  dangerSoft: '#3B181E',
  pillRedBg: '#3B181E',
  pillGreenBg: '#113328',
  pillOrangeBg: '#3A2812',
  pillGrayBg: '#1E293B',
} as const;

export type ThemeColors = typeof LIGHT_COLORS | typeof DARK_COLORS;

export function useThemeColors() {
  const dark = useStore(s => s.darkMode);
  return {
    dark,
    C: dark ? DARK_COLORS : LIGHT_COLORS,
  };
}
