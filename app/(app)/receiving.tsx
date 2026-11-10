import { useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Banner, Button, Card, Chip, Divider, Snackbar, Text, TextInput } from 'react-native-paper';
import { useAuth } from '@/src/features/auth/auth-provider';
import { supabase } from '@/src/lib/supabase';
import { useCreateReceivingDraft, useDeleteReceivingDraft, useReceivingDraftAudit, useReceivingDrafts, useUpdateReceivingDraft } from '@/src/features/receiving/hooks/use-receiving-drafts';
import type { ReceivingDraft } from '@/src/features/receiving/models/receiving-draft';
import { SupabaseReceivingRepository } from '@/src/features/receiving/repositories/supabase-receiving.repository';
import { ReceivingService } from '@/src/features/receiving/services/receiving.service';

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
  const { data: events = [], isLoading, isError } = useReceivingDraftAudit(service, expanded ? draft.id : '');
  return <View style={styles.activity}>
    <Button compact icon="history" onPress={() => setExpanded((value) => !value)}>{expanded ? 'Hide activity' : 'View activity'}</Button>
    {expanded && (isLoading ? <ActivityIndicator /> : isError ? <Text variant="bodySmall">Could not load audit history.</Text> : events.length === 0 ? <Text variant="bodySmall">No activity recorded.</Text> : events.map((event) =>
      <View key={event.id} style={styles.event}>
        <Text variant="labelMedium">{event.action === 'created' ? 'Created' : event.action === 'deleted' ? 'Deleted' : 'Updated'} by {event.actorName || event.actorEmail || 'Authenticated user'}</Text>
        <Text variant="bodySmall" style={styles.helper}>{new Date(event.occurredAt).toLocaleString()}</Text>
        {event.action === 'updated' && event.oldValues && event.newValues ? <Text variant="bodySmall">Before → after: {JSON.stringify(event.oldValues)} → {JSON.stringify(event.newValues)}</Text> : null}
      </View>
    ))}
  </View>;
}
export default function ReceivingScreen() {
  const service = useMemo(() => new ReceivingService(new SupabaseReceivingRepository()), []);
  const { session } = useAuth();
  const { data: drafts = [], isLoading, isError, refetch } = useReceivingDrafts(service);
  const createMutation = useCreateReceivingDraft(service);
  const updateMutation = useUpdateReceivingDraft(service);
  const deleteMutation = useDeleteReceivingDraft(service);
  const [editing, setEditing] = useState<ReceivingDraft | null>(null);
  const [requestingEdit, setRequestingEdit] = useState<ReceivingDraft | null>(null);
  const [requestReason, setRequestReason] = useState('');
  const [coilReference, setCoilReference] = useState(createDraftReference);
  const [isCustomCoilReference, setIsCustomCoilReference] = useState(false);
  const [thicknessMm, setThicknessMm] = useState('');
  const [widthMm, setWidthMm] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [source, setSource] = useState('');
  const [biltyNumber, setBiltyNumber] = useState('');
  const [certificationReference, setCertificationReference] = useState('');
  const [notice, setNotice] = useState('');
  const canSubmit = useMemo(() => {
    const duplicate = !editing && drafts.some((draft) => draft.coilId.trim().toLowerCase() === coilReference.trim().toLowerCase());
    return [thicknessMm, widthMm, weightKg].every((value) => value.trim() !== '' && Number.isFinite(Number(value)) && Number(value) > 0)
      && isValidCalendarDate(entryDate) && coilReference.trim().length > 0 && !duplicate;
  }, [coilReference, drafts, editing, entryDate, thicknessMm, weightKg, widthMm]);
  function resetForm() {
    setEditing(null); setCoilReference(createDraftReference()); setIsCustomCoilReference(false);
    setThicknessMm(''); setWidthMm(''); setWeightKg(''); setEntryDate(new Date().toISOString().slice(0, 10));
    setSource(''); setBiltyNumber(''); setCertificationReference('');
  }
  function startEdit(draft: ReceivingDraft) {
    setEditing(draft); setCoilReference(draft.coilId); setIsCustomCoilReference(draft.coilIdSource === 'user');
    setThicknessMm(draft.thicknessMm); setWidthMm(draft.widthMm); setWeightKg(draft.weightKg);
    setEntryDate(draft.entryDate); setSource(draft.source ?? ''); setBiltyNumber(draft.biltyNumber ?? '');
    setCertificationReference(draft.certificationReference ?? '');
  }
  async function submitEditRequest() {
    if (!requestingEdit || requestReason.trim().length < 5) { setNotice('Please explain the requested correction (at least 5 characters).'); return; }
    const { error } = await supabase.from('receiving_edit_requests').insert({ receiving_draft_id: requestingEdit.id, requested_by: session?.user.id, reason: requestReason.trim(), requested_changes: {} });
    if (error) { setNotice(error.message); return; }
    setNotice('Edit request submitted for ' + requestingEdit.coilId + '.'); setRequestingEdit(null); setRequestReason('');
  }
  function confirmDelete(draft: ReceivingDraft) {
    Alert.alert('Delete receiving record?', `Archive ${draft.coilId}? It will disappear from the active register, while its audit history is retained.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { void deleteMutation.mutateAsync(draft.id).then(() => setNotice(`${draft.coilId} deleted from the active register.`)).catch((error: unknown) => setNotice(error instanceof Error ? error.message : 'Unable to delete this record.')); } },
    ]);
  }
  async function saveDraft() {
    if (!canSubmit) { setNotice('Enter a coil ID, positive measurements and a valid calendar date.'); return; }
    const values = {
      coilId: coilReference.trim(), coilIdSource: isCustomCoilReference ? 'user' as const : 'system' as const,
      thicknessMm, widthMm, weightKg, entryDate, source: source.trim() || null,
      biltyNumber: biltyNumber.trim() || null, certificationReference: certificationReference.trim() || null,
    };
    try {
      if (editing) {
        await updateMutation.mutateAsync({ ...values, id: editing.id });
        setNotice(`${values.coilId} updated. The change is recorded in activity history.`);
      } else {
        const saved = await createMutation.mutateAsync(values);
        setNotice(`${saved.coilId} saved to shared receiving drafts.`);
      }
      resetForm();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Unable to save this receiving draft.');
    }
  }
  const saving = createMutation.isPending || updateMutation.isPending;
  return <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <View style={styles.intro}>
      <Text variant="titleLarge" style={styles.heading}>Raw coil receiving</Text>
      <Text variant="bodyMedium" style={styles.subtitle}>Shared receiving register. All authenticated users can view records; only the creator can edit.</Text>
    </View>
    <Banner visible icon="information-outline" style={styles.banner}>Drafts are cloud-saved and visible to authenticated users. Editing is restricted by database row-level security to the record owner. Stock posting remains separate.</Banner>
    <Card mode="outlined" style={styles.referenceCard}><Card.Content style={styles.referenceContent}>
      <View style={styles.referenceHeading}><Text variant="labelLarge">Coil unique ID *</Text><Chip compact>{editing ? 'Editing record' : isCustomCoilReference ? 'User-defined' : 'Auto-generated'}</Chip></View>
      <TextInput accessibilityLabel="Coil unique ID" autoCapitalize="characters" autoCorrect={false} label="Coil ID" mode="outlined" onChangeText={(value) => { setCoilReference(value); setIsCustomCoilReference(true); }} style={styles.input} value={coilReference} />
      {!editing ? <Button compact icon="autorenew" mode="outlined" onPress={() => { setCoilReference(createDraftReference()); setIsCustomCoilReference(false); }} style={styles.generateButton}>Generate ID</Button> : null}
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
    <Button disabled={!canSubmit || saving} icon={editing ? 'content-save-edit-outline' : 'plus-circle-outline'} mode="contained" onPress={() => void saveDraft()} style={styles.submitButton} contentStyle={styles.submitContent}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Save receiving draft'}</Button>
    {editing ? <Button mode="text" onPress={resetForm}>Cancel editing</Button> : null}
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
            <Text style={[styles.tableCell, styles.actionCell, styles.headerText]}>Actions</Text>
          </View>
          {drafts.map((draft, index) => {
            const isOwner = Boolean(session?.user.id && session.user.id === draft.createdBy);
            return <View key={draft.id} style={[styles.tableRow, index % 2 === 1 ? styles.alternateRow : null]}>
              <View style={[styles.tableCell, styles.serialCell]}>
                <Text variant="bodyMedium" style={styles.serialText}>{draft.coilId}</Text>
                <Text variant="labelSmall" style={styles.helper}>{isOwner ? 'Created by you' : 'Shared record'}</Text>
              </View>
              <Text style={[styles.tableCell, styles.numberCell]}>{draft.thicknessMm} mm</Text>
              <Text style={[styles.tableCell, styles.numberCell]}>{draft.widthMm} mm</Text>
              <Text style={[styles.tableCell, styles.numberCell]}>{draft.weightKg} kg</Text>
              <Text style={[styles.tableCell, styles.dateCell]}>{draft.entryDate}</Text>
              <View style={[styles.tableCell, styles.actionCell]}>
                {isOwner ? <><Button compact icon="message-text-outline" onPress={() => { setRequestingEdit(draft); setRequestReason(""); }}>Request edit</Button><Button compact icon="delete-outline" textColor="#BA1A1A" onPress={() => confirmDelete(draft)} disabled={deleteMutation.isPending}>Delete</Button></> : null}
                <DraftActivity service={service} draft={draft} />
              </View>
            </View>;
          })}
        </View>
      </ScrollView>}
    {requestingEdit ? <Card mode="outlined"><Card.Content style={styles.requestPanel}>
      <Text variant="titleMedium">Request coil correction</Text>
      <Text variant="bodySmall">Coil: {requestingEdit.coilId}. Direct edits are disabled. Submit a support request describing the correction needed.</Text>
      <TextInput label="Reason / requested correction *" mode="outlined" multiline value={requestReason} onChangeText={setRequestReason} style={styles.input} />
      <View style={styles.referenceHeading}><Button onPress={() => { setRequestingEdit(null); setRequestReason(""); }}>Cancel</Button><Button mode="contained" onPress={() => void submitEditRequest()} disabled={requestReason.trim().length < 5}>Submit request</Button></View>
    </Card.Content></Card> : null}
    <Snackbar visible={notice.length > 0} onDismiss={() => setNotice('')} duration={4000}>{notice}</Snackbar>
  </ScrollView>;
}
const styles = StyleSheet.create({
  content: { backgroundColor: '#F4F6F8', gap: 18, padding: 16, paddingBottom: 36 },
  intro: { gap: 4 }, heading: { color: '#17252D', fontWeight: '700' }, subtitle: { color: '#52616B', lineHeight: 21 },
  banner: { backgroundColor: '#E8F2F5', borderRadius: 8 }, referenceCard: { backgroundColor: '#FFFFFF', borderColor: '#D7E0E4' },
  referenceContent: { gap: 8 }, referenceHeading: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  generateButton: { alignSelf: 'flex-start' }, helper: { color: '#667780' }, section: { gap: 12 },
  sectionTitle: { color: '#17252D', fontWeight: '700' }, input: { backgroundColor: '#FFFFFF' },
  validation: { color: '#BA1A1A', marginTop: -6 }, submitButton: { borderRadius: 8 }, submitContent: { minHeight: 48 },
  draftsHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' }, empty: { color: '#667780' },
  tableScroll: { paddingBottom: 4 }, table: { minWidth: 760, backgroundColor: '#FFFFFF', borderColor: '#D7E0E4', borderRadius: 10, borderWidth: 1, overflow: 'hidden' },
  tableRow: { alignItems: 'center', borderBottomColor: '#E1E7EA', borderBottomWidth: 1, flexDirection: 'row', minHeight: 64 },
  tableHeader: { backgroundColor: '#E8F2F5', minHeight: 48 }, alternateRow: { backgroundColor: '#F7F9FA' },
  tableCell: { justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 10 },
  serialCell: { width: 220 }, numberCell: { width: 105 }, dateCell: { width: 120 }, actionCell: { width: 150 },
  headerText: { color: '#173F4A', fontWeight: '700' }, serialText: { color: '#17252D', fontWeight: '700' },
  requestPanel: { gap: 10 }, activity: { borderTopColor: '#E0E6E9', borderTopWidth: 1, marginTop: 6, paddingTop: 4 }, event: { gap: 3, paddingVertical: 6 },
});
