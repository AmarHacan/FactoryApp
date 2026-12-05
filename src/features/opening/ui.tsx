import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { useText } from '@/src/i18n/language';

/** FR-OPN-011: the grey Opening tag, shown where the parent coil (or received date) would be. */
export function OpeningTag() {
  const { t } = useText();
  return <Text style={s.tag} accessibilityLabel={t('opening.tagLabel')}>{t('opening.tag')}</Text>;
}

/** A row's status line with the Opening tag in front of it for an opening item (FR-OPN-011). */
export function WithOpeningTag({ opening, children }: { opening: boolean; children: ReactNode }) {
  if (!opening) return <>{children}</>;
  return <View style={s.line}><OpeningTag /><View style={s.fill}>{children}</View></View>;
}

const s = StyleSheet.create({
  tag: {
    alignSelf: 'flex-start', backgroundColor: c.soft, borderRadius: 6, color: c.muted, fontSize: 11, fontWeight: '700',
    overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 1,
  },
  line: { alignItems: 'center', flexDirection: 'row', gap: 6 },
  fill: { flexShrink: 1 },
});
