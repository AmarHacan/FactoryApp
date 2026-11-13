import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Card, Chip, Divider, IconButton, Portal, Snackbar, Text, TextInput } from 'react-native-paper';
import { useCreateReceivingDraft, useReceivingDraftAudit, useReceivingDrafts } from '@/src/features/receiving/hooks/use-receiving-drafts';
import type { ReceivingDraft } from '@/src/features/receiving/models/receiving-draft';
import { SupabaseReceivingRepository } from '@/src/features/receiving/repositories/supabase-receiving.repository';
import { ReceivingService } from '@/src/features/receiving/services/receiving.service';
import { SlittingRepository } from '@/src/features/slitting/repository';
import { useInventoryCoils, usePostReceivingDraft } from '@/src/features/slitting/hooks';

function isValidCalendarDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const date = new Date(0); date.setUTCHours(0, 0, 0, 0); date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
function createDraftReference() {
  return `DRAFT-COIL-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}
function DraftActivity({ service, draft }: { service: ReceivingService; draft: ReceivingDraft }) {
  const [expanded, setExpanded] = useState(false);
  const { data: events = [], isLoading, isError, refetch } = useReceivingDraftAudit(service, expanded ? draft.id : '');
  return <View style={styles.activity}>
    <IconButton icon="history" accessibilityLabel={expanded ? 'Hide activity' : 'View activity'} accessibilityHint="Opens the read-only audit timeline for this coil" onPress={() => setExpanded((value) => !value)} size={22} />
    {expanded && (isLoading ? <ActivityIndicator /> : isError ? <View><Text variant="bodySmall">Could not load activity history. Check your connection and retry.</Text><Button compact onPress={() => void refetch()}>Retry</Button></View> : events.length === 0 ? <Text variant="bodySmall">No activity yet.</Text> : events.map((event) =>
      <View key={event.id} style={styles.event}>
        <Text variant="labelMedium">{event.action === 'created' ? 'Created' : event.action === 'deleted' ? 'Deleted' : 'Updated'} by {event.actorName || event.actorEmail || 'Authenticated user'}</Text>
        <Text variant="bodySmall" style={styles.helper}>{new Date(event.occurredAt).toLocaleString()}</Text>
        {event.action === 'updated' && event.oldValues && event.newValues ? <Text variant="bodySmall">{Object.keys(event.newValues).filter((key) => JSON.stringify(event.oldValues?.[key]) !== JSON.stringify(event.newValues?.[key])).map((key) => `${key.replace(/_/g, ' ')}: ${String(event.oldValues?.[key] ?? 'Not set')} → ${String(event.newValues?.[key] ?? 'Not set')}`).join('\n')}</Text> : null}
      </View>
    ))}
  </View>;
}
export default function ReceivingScreen() {
  const service = useMemo(() => new ReceivingService(new SupabaseReceivingRepository()), []);
  const inventoryRepository = useMemo(() => new SlittingRepository(), []);
  const { data: inventoryCoils = [], isLoading: inventoryLoading } = useInventoryCoils(inventoryRepository);
  const postToInventory = usePostReceivingDraft(inventoryRepository);
  const { data: drafts = [], isLoading, isError, refetch } = useReceivingDrafts(service);
  const createMutation = useCreateReceivingDraft(service);
  const [coilReference, setCoilReference] = useState(createDraftReference);
  const [isCustomCoilReference, setIsCustomCoilReference] = useState(false);
  const [thicknessMm, setThicknessMm] = useState('');
  const [widthMm, setWidthMm] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [source, setSource] = useState('');
  const [biltyNumber, setBiltyNumber] = useState('');
  const [certificationReference, setCertificationReference] = useState('');
  const [notice, setNotice] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);
  const [serverDuplicateError, setServerDuplicateError] = useState(false);
  const duplicateCoilId = useMemo(() => coilReference.trim().length > 0
    && drafts.some((draft) => draft.coilId.trim().toLowerCase() === coilReference.trim().toLowerCase()), [coilReference, drafts]);
  const canSubmit = useMemo(() => {
    return [thicknessMm, widthMm, weightKg].every((value) => value.trim() !== '' && Number.isFinite(Number(value)) && Number(value) > 0)
      && isValidCalendarDate(entryDate) && coilReference.trim().length > 0 && !duplicateCoilId;
  }, [coilReference, duplicateCoilId, entryDate, thicknessMm, weightKg, widthMm]);
  function resetForm() {
    setCoilReference(createDraftReference()); setIsCustomCoilReference(false);
    setThicknessMm(''); setWidthMm(''); setWeightKg(''); setEntryDate(new Date().toISOString().slice(0, 10));
    setSource(''); setBiltyNumber(''); setCertificationReference('');
  }
  async function saveDraft() {
    if (duplicateCoilId) { setNotice({ message: 'This Coil ID already exists. Enter a unique ID.', tone: 'error' }); return; }
    if (!canSubmit) { setNotice({ message: 'Enter a coil ID, positive measurements and a valid calendar date.', tone: 'error' }); return; }
    const values = {
      coilId: coilReference.trim(), coilIdSource: isCustomCoilReference ? 'user' as const : 'system' as const,
      thicknessMm, widthMm, weightKg, entryDate, source: source.trim() || null,
      biltyNumber: biltyNumber.trim() || null, certificationReference: certificationReference.trim() || null,
    };
    try {
      const saved = await createMutation.mutateAsync(values);
      setNotice({ message: `${saved.coilId} saved to shared receiving drafts.`, tone: 'success' });
      resetForm();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to save this receiving draft.';
      const isDuplicate = /23505|receiving_drafts_coil_id_ci_uidx|duplicate key/i.test(message);
      setServerDuplicateError(isDuplicate);
      setNotice({ message: isDuplicate ? 'This Coil ID already exists. Enter a unique ID.' : message, tone: 'error' });
    }
  }
  const saving = createMutation.isPending;
  return <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <View style={styles.intro}>
      <Text variant="titleLarge" style={styles.heading}>Raw coil receiving</Text>
      <Text variant="bodyMedium" style={styles.subtitle}>Shared receiving register. All authenticated users can view records. Coil entries cannot be edited or deleted.</Text>
    </View>
    <Card mode="outlined" style={styles.referenceCard}><Card.Content style={styles.referenceContent}>
      <View style={styles.referenceHeading}><Text variant="labelLarge">Coil unique ID *</Text><Chip compact>{isCustomCoilReference ? 'User-defined' : 'Auto-generated'}</Chip></View>
      <TextInput accessibilityLabel="Coil unique ID" autoCapitalize="characters" autoCorrect={false} error={duplicateCoilId || serverDuplicateError} label="Coil ID" mode="outlined" onChangeText={(value) => { setCoilReference(value); setServerDuplicateError(false); setIsCustomCoilReference(true); }} style={styles.input} value={coilReference} />
      {duplicateCoilId || serverDuplicateError ? <Text accessibilityRole="alert" variant="bodySmall" style={styles.validation}>This Coil ID already exists. Enter a unique ID.</Text> : null}
      <Button compact icon="autorenew" mode="outlined" onPress={() => { setCoilReference(createDraftReference()); setIsCustomCoilReference(false); }} style={styles.generateButton}>Generate ID</Button>
    </Card.Content></Card>
    <View style={styles.section}>
      <Text variant="titleMedium" style={styles.sectionTitle}>Required measurements</Text>
      <TextInput label="Thickness (mm) *" keyboardType="decimal-pad" mode="outlined" value={thicknessMm} onChangeText={setThicknessMm} style={styles.input} />
      <TextInput label="Width (mm) *" keyboardType="decimal-pad" mode="outlined" value={widthMm} onChangeText={setWidthMm} style={styles.input} />
      <TextInput label="Coil weight (kg) *" keyboardType="decimal-pad" mode="outlined" value={weightKg} onChangeText={setWeightKg} style={styles.input} />
      <TextInput label="Entry date (YYYY-MM-DD) *" mode="outlined" value={entryDate} onChangeText={setEntryDate} style={styles.input} />
      {!isValidCalendarDate(entryDate) ? <Text variant="bodySmall" style={styles.validation}>Enter a real date in YYYY-MM-DD format.</Text> : null}
    </View>
    <Divider />
    <View style={styles.section}>
      <Text variant="titleMedium" style={styles.sectionTitle}>Optional references</Text>
      <TextInput label="Source" mode="outlined" value={source} onChangeText={setSource} style={styles.input} />
      <TextInput label="Bilty / delivery document number" mode="outlined" value={biltyNumber} onChangeText={setBiltyNumber} style={styles.input} />
      <TextInput label="Coil certification reference" mode="outlined" value={certificationReference} onChangeText={setCertificationReference} style={styles.input} />
    </View>
    <Button disabled={!canSubmit || saving} icon="plus-circle-outline" mode="contained" onPress={() => void saveDraft()} style={styles.submitButton} contentStyle={styles.submitContent}>{saving ? 'Saving…' : 'Save receiving draft'}</Button>
    <View style={styles.draftsHeader}><Text variant="titleMedium" style={styles.sectionTitle}>Shared receiving drafts</Text><Chip compact>{drafts.length}</Chip></View>
    {isLoading ? <ActivityIndicator accessibilityLabel="Loading receiving drafts" /> : isError ?
      <Card mode="outlined"><Card.Content><Text>Unable to load receiving drafts.</Text><Button onPress={() => void refetch()}>Retry</Button></Card.Content></Card> :
      drafts.length === 0 ? <Card mode="outlined"><Card.Content><Text style={styles.empty}>No receiving drafts saved yet.</Text></Card.Content></Card> :
      <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.tableScroll}>
        <View style={styles.table}>
          <View style={[styles.tableRow, styles.tableHeader]}>
            <Text style={[styles.tableCell, styles.serialCell, styles.headerText]}>Serial number</Text>
            <Text style={[styles.tableCell, styles.numberCell, styles.headerText]}>Thickness</Text>
            <Text style={[styles.tableCell, styles.numberCell, styles.headerText]}>Width</Text>
            <Text style={[styles.tableCell, styles.numberCell, styles.headerText]}>Weight</Text>
            <Text style={[styles.tableCell, styles.dateCell, styles.headerText]}>Date</Text>
            <View style={[styles.tableCell, styles.actionCell]}><Text style={styles.headerText}>Activity</Text></View>
          </View>
          {drafts.map((draft, index) => {
            return <View key={draft.id} style={[styles.tableRow, index % 2 === 1 ? styles.alternateRow : null]}>
              <View style={[styles.tableCell, styles.serialCell]}>
                <Text variant="bodyMedium" style={styles.serialText}>{draft.coilId}</Text>
                              </View>
              <Text style={[styles.tableCell, styles.numberCell]}>{draft.thicknessMm} mm</Text>
              <Text style={[styles.tableCell, styles.numberCell]}>{draft.widthMm} mm</Text>
              <Text style={[styles.tableCell, styles.numberCell]}>{draft.weightKg} kg</Text>
              <Text style={[styles.tableCell, styles.dateCell]}>{draft.entryDate}</Text>
              <View style={[styles.tableCell, styles.actionCell]}>
                {inventoryCoils.find((coil) => coil.sourceReceivingDraftId === draft.id) ? <Chip compact icon={inventoryCoils.find((coil) => coil.sourceReceivingDraftId === draft.id)?.status === 'available' ? 'check-circle' : 'lock'}>{inventoryCoils.find((coil) => coil.sourceReceivingDraftId === draft.id)?.status === 'available' ? 'Available' : inventoryCoils.find((coil) => coil.sourceReceivingDraftId === draft.id)?.status === 'reserved' ? 'Reserved' : 'Consumed'}</Chip> :
                  <Button compact mode="outlined" loading={postToInventory.isPending && postToInventory.variables === draft.id}
                    disabled={postToInventory.isPending || inventoryLoading}
                    onPress={() => postToInventory.mutate(draft.id, {
                      onSuccess: () => setNotice({ message: `${draft.coilId} posted as a parent coil.`, tone: 'success' }),
                      onError: (error) => setNotice({ message: error instanceof Error ? error.message : 'Unable to post parent coil.', tone: 'error' }),
                    })}>Post Parent Coil</Button>}
                <DraftActivity service={service} draft={draft} />
              </View>
            </View>;
          })}
        </View>
      </ScrollView>}
    <Portal>
      <Snackbar visible={notice !== null} onDismiss={() => setNotice(null)} duration={3500}
        style={[styles.toast, notice?.tone === 'success' ? styles.toastSuccess : styles.toastError]}
        wrapperStyle={styles.toastWrapper}>{notice?.message ?? ''}</Snackbar>
    </Portal>
  </ScrollView>;
}
const styles = StyleSheet.create({
  content: { backgroundColor: '#F4F6F8', gap: 18, padding: 16, paddingBottom: 36 },
  intro: { gap: 4 }, heading: { color: '#17252D', fontWeight: '700' }, subtitle: { color: '#52616B', lineHeight: 21 },
  referenceCard: { backgroundColor: '#FFFFFF', borderColor: '#D7E0E4' },
  referenceContent: { gap: 8 }, referenceHeading: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  generateButton: { alignSelf: 'flex-start' }, helper: { color: '#667780' }, section: { gap: 12 },
  sectionTitle: { color: '#17252D', fontWeight: '700' }, input: { backgroundColor: '#FFFFFF' },
  validation: { color: '#BA1A1A', marginTop: -6 }, toastWrapper: { bottom: 82 }, toast: { borderRadius: 12, marginHorizontal: 16 }, toastSuccess: { backgroundColor: '#18794E' }, toastError: { backgroundColor: '#B3261E' }, submitButton: { borderRadius: 8 }, submitContent: { minHeight: 48 },
  draftsHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' }, empty: { color: '#667780' },
  tableScroll: { paddingBottom: 4 }, table: { minWidth: 760, backgroundColor: '#FFFFFF', borderColor: '#D7E0E4', borderRadius: 10, borderWidth: 1, overflow: 'hidden' },
  tableRow: { alignItems: 'center', borderBottomColor: '#E1E7EA', borderBottomWidth: 1, flexDirection: 'row', minHeight: 64 },
  tableHeader: { backgroundColor: '#E8F2F5', minHeight: 48 }, alternateRow: { backgroundColor: '#F7F9FA' },
  tableCell: { justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 10 },
  serialCell: { width: 220 }, numberCell: { width: 105 }, dateCell: { width: 120 }, actionCell: { width: 150 },
  headerText: { color: '#173F4A', fontWeight: '700' }, serialText: { color: '#17252D', fontWeight: '700' },
  activity: { borderTopColor: '#E0E6E9', borderTopWidth: 1, marginTop: 6, paddingTop: 4 }, event: { gap: 3, paddingVertical: 6 },
});
