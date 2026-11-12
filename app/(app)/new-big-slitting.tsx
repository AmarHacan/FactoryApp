import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Chip, Divider, HelperText, Menu, Text, TextInput } from 'react-native-paper';
import { useAvailableInventoryCoils, useCreateBigSlitting } from '@/src/features/slitting/hooks';
import type { InventoryCoil } from '@/src/features/slitting/models';
import { SlittingRepository } from '@/src/features/slitting/repository';

type OutputCoil = { key: number; coilId: string; widthMm: string; weightKg: string };
function makeUuid() { return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }); }
function makeChildId() { return `SLIT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`; }
function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parts = value.split('-').map(Number);
  const year = parts[0] ?? NaN;
  const month = parts[1] ?? NaN;
  const day = parts[2] ?? NaN;
  const date = new Date(0); date.setUTCHours(0, 0, 0, 0); date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
export default function NewBigSlittingScreen() {
  const router = useRouter();
  const repository = useMemo(() => new SlittingRepository(), []);
  const coilsQuery = useAvailableInventoryCoils(repository);
  const createMutation = useCreateBigSlitting(repository);
  const [step, setStep] = useState(0);
  const [selectedCoil, setSelectedCoil] = useState<InventoryCoil | null>(null);
  const [menuVisible, setMenuVisible] = useState(false);
  const [search, setSearch] = useState('');
  const [operationDate, setOperationDate] = useState(new Date().toISOString().slice(0, 10));
  const [reference, setReference] = useState('');
  const [outputs, setOutputs] = useState<OutputCoil[]>([{ key: 1, coilId: makeChildId(), widthMm: '', weightKg: '' }]);
  const [trimWidthMm, setTrimWidthMm] = useState('0');
  const [trimWeightKg, setTrimWeightKg] = useState('0');
  const [remarks, setRemarks] = useState('');
  const [validation, setValidation] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(makeUuid());

  const filteredCoils = (coilsQuery.data ?? []).filter((coil) => coil.coilId.toLowerCase().includes(search.trim().toLowerCase()));
  const childWeight = outputs.reduce((sum, item) => sum + (Number(item.weightKg) || 0), 0);
  const childWidth = outputs.reduce((sum, item) => sum + (Number(item.widthMm) || 0), 0);
  const trimWeight = Number(trimWeightKg) || 0;
  const trimWidth = Number(trimWidthMm) || 0;
  const variance = selectedCoil ? Number(selectedCoil.weightKg) - childWeight - trimWeight : 0;
  const normalizedIds = outputs.map((item) => item.coilId.trim().toLowerCase());
  const duplicateIds = normalizedIds.some((id, index) => id.length > 0 && normalizedIds.indexOf(id) !== index);

  function updateOutput(key: number, field: keyof Omit<OutputCoil, 'key'>, value: string) {
    setOutputs((items) => items.map((item) => item.key === key ? { ...item, [field]: value } : item));
  }
  function addOutput() {
    setOutputs((items) => [...items, { key: Math.max(0, ...items.map((item) => item.key)) + 1, coilId: makeChildId(), widthMm: '', weightKg: '' }]);
  }
  function removeOutput(key: number) {
    setOutputs((items) => items.length > 1 ? items.filter((item) => item.key !== key) : items);
  }
  function continueFromInput() {
    if (!selectedCoil) { setValidation('Select an available parent coil.'); return; }
    if (!validDate(operationDate)) { setValidation('Enter a valid operation date in YYYY-MM-DD format.'); return; }
    setValidation(''); setStep(1);
  }
  function continueToReview() {
    if (outputs.some((item) => !item.coilId.trim() || !Number.isFinite(Number(item.widthMm)) || Number(item.widthMm) <= 0 || !Number.isFinite(Number(item.weightKg)) || Number(item.weightKg) <= 0)) {
      setValidation('Every output needs a unique Coil ID, positive width and independently measured weight.'); return;
    }
    if (duplicateIds) { setValidation('Child Coil IDs must be unique.'); return; }
    if (!Number.isFinite(trimWidth) || trimWidth < 0 || !Number.isFinite(trimWeight) || trimWeight < 0) { setValidation('Trim measurements cannot be negative.'); return; }
    if ((trimWidth === 0) !== (trimWeight === 0)) { setValidation('Enter both trim width and measured trim weight, or leave both at zero.'); return; }
    if (childWidth + trimWidth > Number(selectedCoil?.widthMm ?? 0)) { setValidation('Child widths plus trim width exceed the parent coil width.'); return; }
    setValidation(''); setStep(2);
  }
  const resetForm = useCallback(() => {
    setStep(0); setSelectedCoil(null); setMenuVisible(false); setSearch('');
    setOperationDate(new Date().toISOString().slice(0, 10)); setReference('');
    setOutputs([{ key: 1, coilId: makeChildId(), widthMm: '', weightKg: '' }]);
    setTrimWidthMm('0'); setTrimWeightKg('0'); setRemarks(''); setValidation('');
    setIdempotencyKey(makeUuid());
  }, []);

  useFocusEffect(useCallback(() => {
    resetForm();
    return undefined;
  }, [resetForm]));

  async function saveOperation() {
    if (!selectedCoil) return;
    const savedCoilId = selectedCoil.coilId;
    const savedChildCount = outputs.length;
    try {
      await createMutation.mutateAsync({
        operationDate, reference: reference.trim() || null, parentCoilId: selectedCoil.id,
        outputs: outputs.map(({ coilId, widthMm, weightKg }) => ({ coilId: coilId.trim(), widthMm, weightKg })),
        trimWidthMm: String(trimWidth), trimWeightKg: String(trimWeight), remarks: remarks.trim() || null,
        idempotencyKey,
      });
      router.replace({ pathname: '/big-slitting', params: { saved: '1', coilId: savedCoilId, childCount: String(savedChildCount) } });
    } catch (error) {
      setValidation(error instanceof Error ? error.message : 'Unable to save Big Slitting operation.');
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.heading}><Text variant="headlineSmall" style={styles.title}>New Big Slitting</Text><Text variant="bodySmall" style={styles.muted}>The complete parent coil is consumed when this operation is posted.</Text></View>
      <View style={styles.steps}>{['Input Coil', 'Output Coils', 'Review'].map((label, index) => <View key={label} style={styles.step}>
        <View style={[styles.stepDot, index <= step && styles.stepActive]}><Text style={[styles.stepNumber, index <= step && styles.stepNumberActive]}>{index + 1}</Text></View>
        <Text variant="labelSmall" style={index === step ? styles.stepLabelActive : styles.muted}>{label}</Text>
      </View>)}</View>

      {step === 0 ? <>
        <Card mode="outlined" style={styles.card}><Card.Content style={styles.section}>
          <Text variant="titleMedium" style={styles.title}>Select Input Coil (Parent)</Text>
          <Menu visible={menuVisible} onDismiss={() => setMenuVisible(false)} anchor={<Button mode="outlined" icon="chevron-down" contentStyle={styles.dropdownContent} onPress={() => setMenuVisible(true)}>{selectedCoil ? selectedCoil.coilId : 'Choose available coil'}</Button>}>
            <View style={styles.menuSearch}><TextInput dense mode="outlined" placeholder="Search Coil ID" value={search} onChangeText={setSearch}/></View>
            <ScrollView style={styles.menuList} keyboardShouldPersistTaps="handled">
              {filteredCoils.map((coil) => <Menu.Item key={coil.id} title={`${coil.coilId} · ${coil.widthMm} mm · ${coil.weightKg} kg`} onPress={() => { setSelectedCoil(coil); setMenuVisible(false); setSearch(''); }}/>)}
              {filteredCoils.length === 0 ? <Menu.Item title="No matching available coils" disabled/> : null}
            </ScrollView>
          </Menu>
          {coilsQuery.isLoading ? <Text style={styles.muted}>Loading available inventory…</Text> : coilsQuery.isError ? <Button compact onPress={() => void coilsQuery.refetch()}>Retry inventory load</Button> : null}
          {selectedCoil ? <View style={styles.measurements}>
            <View style={styles.measurement}><Text variant="labelSmall" style={styles.muted}>Thickness</Text><Text variant="bodyMedium">{selectedCoil.thicknessMm} mm</Text></View>
            <View style={styles.measurement}><Text variant="labelSmall" style={styles.muted}>Width</Text><Text variant="bodyMedium">{selectedCoil.widthMm} mm</Text></View>
            <View style={styles.measurement}><Text variant="labelSmall" style={styles.muted}>Weight</Text><Text variant="bodyMedium">{Number(selectedCoil.weightKg).toLocaleString()} kg</Text></View>
          </View> : <Text variant="bodySmall" style={styles.helper}>Only coils explicitly posted to inventory and not yet consumed are selectable. Newest received coils appear first.</Text>}
        </Card.Content></Card>
        <Card mode="outlined" style={styles.card}><Card.Content style={styles.section}>
          <Text variant="titleMedium" style={styles.title}>Operation Details</Text>
          <TextInput label="Operation Date (YYYY-MM-DD)" mode="outlined" value={operationDate} onChangeText={setOperationDate}/>
          <TextInput label="Reference (Optional)" mode="outlined" value={reference} onChangeText={setReference}/>
        </Card.Content></Card>
      </> : null}

      {step === 1 ? <>
        <Card mode="outlined" style={styles.card}><Card.Content style={styles.section}>
          <View style={styles.rowBetween}><Text variant="titleMedium" style={styles.title}>Output Coils (Slit Coils)</Text><Chip compact>{outputs.length} Coils</Chip></View>
          {outputs.map((item, index) => <View key={item.key} style={styles.outputCard}>
            <View style={styles.rowBetween}><Text variant="labelMedium" style={styles.title}>Output {index + 1}</Text><Button compact icon="delete-outline" onPress={() => removeOutput(item.key)} disabled={outputs.length === 1}>Remove</Button></View>
            <TextInput dense mode="outlined" label="Child Coil ID" autoCapitalize="characters" value={item.coilId} onChangeText={(value) => updateOutput(item.key, 'coilId', value)}/>
            <View style={styles.row}><TextInput dense mode="outlined" label="Width (mm)" keyboardType="decimal-pad" value={item.widthMm} onChangeText={(value) => updateOutput(item.key, 'widthMm', value)} style={styles.halfInput}/><TextInput dense mode="outlined" label="Measured weight (kg)" keyboardType="decimal-pad" value={item.weightKg} onChangeText={(value) => updateOutput(item.key, 'weightKg', value)} style={styles.halfInput}/></View>
          </View>)}
          <Button mode="outlined" icon="plus" onPress={addOutput}>Add Coil</Button>
        </Card.Content></Card>
        <Card mode="outlined" style={styles.card}><Card.Content style={styles.section}>
          <Text variant="titleMedium" style={styles.title}>Edge Trim (Measured)</Text>
          <View style={styles.row}><TextInput label="Trim width (mm)" mode="outlined" keyboardType="decimal-pad" value={trimWidthMm} onChangeText={setTrimWidthMm} style={styles.halfInput}/><TextInput label="Trim weight (kg)" mode="outlined" keyboardType="decimal-pad" value={trimWeightKg} onChangeText={setTrimWeightKg} style={styles.halfInput}/></View>
          <Text variant="bodySmall" style={styles.helper}>Trim width and measured weight are recorded separately. Trim is recorded for reconciliation; it is not yet a reusable inventory coil.</Text>
        </Card.Content></Card>
      </> : null}

      {step === 2 && selectedCoil ? <Card mode="outlined" style={styles.card}><Card.Content style={styles.section}>
        <Text variant="titleMedium" style={styles.title}>Review & Reconciliation</Text>
        <Text variant="bodySmall" style={styles.muted}>Parent: {selectedCoil.coilId} · {selectedCoil.widthMm} mm</Text>
        <View style={styles.summaryRow}><Text style={styles.muted}>Input coil weight</Text><Text>{Number(selectedCoil.weightKg).toLocaleString()} kg</Text></View>
        <View style={styles.summaryRow}><Text style={styles.muted}>Total child coil weight</Text><Text>{childWeight.toFixed(3)} kg</Text></View>
        <View style={styles.summaryRow}><Text style={styles.muted}>Measured trim weight</Text><Text>{trimWeight.toFixed(3)} kg</Text></View>
        <View style={styles.summaryRow}><Text style={styles.muted}>Child width + trim width</Text><Text>{(childWidth + trimWidth).toFixed(3)} / {selectedCoil.widthMm} mm</Text></View>
        <Divider/>
        <View style={styles.summaryRow}><Text variant="titleSmall" style={styles.title}>Unaccounted variance</Text><Text variant="titleMedium" style={variance < 0 ? styles.negative : styles.title}>{variance.toFixed(3)} kg</Text></View>
        <TextInput label="Remarks (Optional)" mode="outlined" multiline value={remarks} onChangeText={setRemarks}/>
        <Text variant="bodySmall" style={styles.helper}>Variance is recorded and displayed without manager approval. Saving consumes the complete parent coil and creates all child coils atomically.</Text>
      </Card.Content></Card> : null}

      {validation ? <HelperText type="error" visible>{validation}</HelperText> : null}
      <View style={styles.actions}>
        {step > 0 ? <Button mode="outlined" onPress={() => { setValidation(''); setStep((value) => value - 1); }} style={styles.backButton}>Back</Button> : null}
        {step === 0 ? <Button mode="contained" onPress={continueFromInput} disabled={coilsQuery.isLoading || !selectedCoil} style={styles.nextButton} contentStyle={styles.actionContent}>Next: Add Output Coils</Button> : null}
        {step === 1 ? <Button mode="contained" onPress={continueToReview} style={styles.nextButton} contentStyle={styles.actionContent}>Review & Save</Button> : null}
        {step === 2 ? <Button mode="contained" loading={createMutation.isPending} disabled={createMutation.isPending} onPress={() => void saveOperation()} style={styles.nextButton} contentStyle={styles.actionContent}>Post Big Slitting</Button> : null}
      </View>
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  content: { backgroundColor: '#F4F6F8', flexGrow: 1, gap: 16, padding: 16, paddingBottom: 32 },
  heading: { gap: 4 }, title: { color: '#17252D', fontWeight: '700' }, muted: { color: '#52616B' }, helper: { color: '#667780', lineHeight: 19 },
  steps: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 8 },
  step: { alignItems: 'center', flex: 1, gap: 5 }, stepDot: { alignItems: 'center', backgroundColor: '#E1E7EA', borderRadius: 16, height: 30, justifyContent: 'center', width: 30 },
  stepActive: { backgroundColor: '#13877F' }, stepNumber: { color: '#52616B', fontWeight: '700' }, stepNumberActive: { color: '#FFFFFF' }, stepLabelActive: { color: '#155E75', fontWeight: '700' },
  card: { backgroundColor: '#FFFFFF', borderColor: '#D7E0E4' }, section: { gap: 12 }, dropdownContent: { justifyContent: 'space-between' },
  menuSearch: { paddingHorizontal: 12, paddingTop: 8, width: 270 }, menuList: { maxHeight: 280 },
  measurements: { flexDirection: 'row', gap: 8 }, measurement: { backgroundColor: '#F4F6F8', borderRadius: 8, flex: 1, gap: 4, padding: 10 },
  row: { flexDirection: 'row', gap: 8 }, halfInput: { flex: 1, minWidth: 0 }, rowBetween: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  outputCard: { backgroundColor: '#F8FAFB', borderColor: '#E1E7EA', borderRadius: 10, borderWidth: 1, gap: 8, padding: 10 },
  summaryRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }, negative: { color: '#B3261E', fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 10 }, backButton: { flex: 0.8 }, nextButton: { flex: 1.5 }, actionContent: { minHeight: 46 },
});
