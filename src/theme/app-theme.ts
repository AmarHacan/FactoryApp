import { MD3LightTheme } from 'react-native-paper';

/** Forest Steel brand (BRD-001; User Flow Design/branding/branding-frd.md §3, FR-BRD-007). Light only for now. */
export const appTheme = {
  ...MD3LightTheme,
  roundness: 3,
  colors: {
    ...MD3LightTheme.colors,
    primary: '#1C5228',
    onPrimary: '#FFFFFF',
    primaryContainer: '#C3E3C9',
    onPrimaryContainer: '#0F2F17',
    secondary: '#52616B',
    secondaryContainer: '#DCE8DE',
    onSecondaryContainer: '#0F2F17',
    background: '#F4F6F8',
    surface: '#FFFFFF',
    surfaceVariant: '#E8EDF0',
    outline: '#77858D',
    error: '#BA1A1A',
  },
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
} as const;
