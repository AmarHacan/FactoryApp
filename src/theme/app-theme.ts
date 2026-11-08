import { MD3LightTheme } from 'react-native-paper';

export const appTheme = {
  ...MD3LightTheme,
  roundness: 3,
  colors: {
    ...MD3LightTheme.colors,
    primary: '#155E75',
    onPrimary: '#FFFFFF',
    primaryContainer: '#C6E7EF',
    onPrimaryContainer: '#083344',
    secondary: '#52616B',
    secondaryContainer: '#D8E4E8',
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
