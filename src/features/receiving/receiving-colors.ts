import type { ReceivingCoilStatus } from '@/src/features/receiving/models/receiving-draft';

/** Design tokens from User Flow Design/receiving-flow.html, aligned with src/theme/app-theme.ts. */
export const receivingColors = {
  screen: '#F4F6F8', surface: '#FFFFFF', fg: '#17252D', body: '#1D1B20', muted: '#52616B',
  line: '#D7E0E4', soft: '#E1E7EA', outline: '#77858D',
  primary: '#155E75', onPrimary: '#FFFFFF', tonal: '#D8E4E8', onTonal: '#083344',
  ok: '#18794E', okBg: '#E3F1E8', warnBg: '#FCE8C3', warnFg: '#6B4500', newBg: '#E5F1F4', err: '#BA1A1A', errBg: '#FBE3E1',
} as const;

export const receivingStatusDisplay: Record<ReceivingCoilStatus, { label: string; dot: string }> = {
  available: { label: 'Available', dot: receivingColors.ok },
  reserved: { label: 'In slitting', dot: receivingColors.primary },
  consumed: { label: 'Used up', dot: receivingColors.outline },
  unposted: { label: 'Not finished', dot: receivingColors.warnFg },
};
