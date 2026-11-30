import { StyleSheet, Text } from 'react-native';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';

/** FR-OPN-011: the grey Opening tag, shown where the parent coil (or received date) would be. */
export function OpeningTag() {
  return <Text style={s.tag} accessibilityLabel="Opening stock">Opening</Text>;
}

const s = StyleSheet.create({
  tag: {
    alignSelf: 'flex-start', backgroundColor: c.soft, borderRadius: 6, color: c.muted, fontSize: 11, fontWeight: '700',
    overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 1,
  },
});
