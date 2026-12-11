import { StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AccessKey } from '@/src/features/access/catalog';
import { useCan } from '@/src/features/access/hooks';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { useText } from '@/src/i18n/language';

/** The record's Delete button: the live DEL-002 state (allowed, can delete or grey In use) and the reason when it can't. */
export interface FooterDelete { allowed: boolean; canDelete: boolean; label: string; onPress: () => void; reason?: string | null }

/**
 * A record screen's footer (design PE-BS-REC; P-29): one row of equal buttons, Edit | Delete (or grey In use), 52 high,
 * labels centred; one button alone takes the full width. The In-use reason is one full-width muted line below the row,
 * never inside it, so a long reason (en or zh) can't stretch a button. Nothing shows without either key.
 */
export function RecordFooter({ editOp, onEdit, del }: { editOp: AccessKey; onEdit: () => void; del: FooterDelete | null }) {
  const { t } = useText();
  const insets = useSafeAreaInsets();
  const canEdit = useCan(editOp);
  const showDelete = Boolean(del?.allowed);
  if (!canEdit && !showDelete) return null;
  return (
    <View style={[s.foot, { paddingBottom: 12 + insets.bottom }]}>
      <View style={s.row}>
        {canEdit ? (
          <Button mode="contained" icon="pencil-outline" style={[s.btn, s.flex]} contentStyle={s.content} labelStyle={s.label}
            onPress={onEdit}>{t('recEdit.edit')}</Button>
        ) : null}
        {showDelete && del ? (
          <Button mode="outlined" icon="trash-can-outline" style={[s.btn, s.flex, del.canDelete ? s.danger : null]} contentStyle={s.content}
            labelStyle={s.label} textColor={del.canDelete ? c.err : undefined} disabled={!del.canDelete} onPress={del.onPress}>
            {del.canDelete ? del.label : t('recEdit.inUse')}
          </Button>
        ) : null}
      </View>
      {showDelete && del?.reason && !del.canDelete ? <Text style={s.reason}>{del.reason}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  foot: { backgroundColor: c.surface, borderTopColor: c.soft, borderTopWidth: 1, gap: 8, paddingHorizontal: 14, paddingTop: 10 },
  row: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
  btn: { borderRadius: 13 },
  content: { height: 52, justifyContent: 'center' },
  label: { textAlign: 'center' },
  danger: { borderColor: c.err },
  reason: { color: c.muted, fontSize: 12.5, lineHeight: 17 },
});
