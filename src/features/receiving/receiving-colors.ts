import type { ReceivingCoilStatus } from '@/src/features/receiving/models/receiving-draft';
import type { TextKey } from '@/src/i18n/text';
import { appTheme } from '@/src/theme/app-theme';

/**
 * Design tokens from User Flow Design/receiving-flow.html. The brand colours come from src/theme/app-theme.ts (BRD-001);
 * newBg is the just-saved row tint of the brand (branding-frd.md §3).
 */
export const receivingColors = {
  screen: '#F4F6F8', surface: '#FFFFFF', fg: '#17252D', body: '#1D1B20', muted: '#52616B',
  line: '#D7E0E4', soft: '#E1E7EA', outline: '#77858D',
  primary: appTheme.colors.primary, onPrimary: appTheme.colors.onPrimary, tonal: appTheme.colors.secondaryContainer,
  onTonal: appTheme.colors.onSecondaryContainer,
  ok: '#18794E', okBg: '#E3F1E8', warnBg: '#FCE8C3', warnFg: '#6B4500', newBg: '#E8F2EA', err: '#BA1A1A', errBg: '#FBE3E1',
  /** Away, active earlier today (users-flow step 16, USR-010). */
  away: '#F2B705',
} as const;

/** `label`: the status name in the text files (LNG-001). */
export const receivingStatusDisplay: Record<ReceivingCoilStatus, { label: TextKey; dot: string }> = {
  available: { label: 'receiving.status.available', dot: receivingColors.ok },
  reserved: { label: 'receiving.status.reserved', dot: receivingColors.primary },
  consumed: { label: 'receiving.status.consumed', dot: receivingColors.outline },
  unposted: { label: 'receiving.status.unposted', dot: receivingColors.warnFg },
};
