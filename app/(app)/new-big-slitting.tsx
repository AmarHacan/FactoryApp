import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Chip, Divider, Text, TextInput } from 'react-native-paper';

type OutputCoil = { key: number; coilId: string; widthMm: string; weightKg: string };

export default function NewBigSlittingScreen() {
  const [step, setStep] = useState(0);
  const [operationDate, setOperationDate] = useState(new Date().toISOString().slice(0, 10));
  const [reference, setReference] = useState('');
  const [outputs, setOutputs] = useState<OutputCoil[]>([{ key: 1, coilId: '', widthMm: '', weightKg: '' }]);
  const [trimWidthMm, setTrimWidthMm] = useState('');
  const [trimWeightKg, setTrimWeightKg] = useState('');
  const [remarks, setRemarks] = useState('');

  const childWeight = outputs.reduce((sum, item) => sum + (Number(item.weightKg) || 0), 0);
  const trimWeight = Number(trimWeightKg) || 0;
  const inputWeight = 0; // Replaced by the selected, posted inventory coil when the stock service is connected.
  const variance = inputWeight - childWeight - trimWeight;

  function updateOutput(key: number, field: keyof Omit<OutputCoil, 'key'>, value: string) {
    setOutputs((items) => items.map((item) => item.key === key ? { ...item, [field]: value } : item));
  }
  function addOutput() {
    setOutputs((items) => [...items, { key: Math.max(0, ...items.map((item) => item.key)) + 1, coilId: '', widthMm: '', weightKg: '' }]);
  }
  function removeOutput(key: number) {
    setOutputs((items) => items.length > 1 ? items.filter((item) => item.key !== key) : items);
  }

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.heading}>
        <Text variant="headlineSmall" style={styles.title}>New Big Slitting</Text>
        <Text variant="bodySmall" style={styles.muted}>Record one parent coil and all resulting slit coils.</Text>
      </View>
      <View style={styles.steps}>
        {['Input Coil', 'Output Coils', 'Review'].map((label, index) => (
          <View key={label} style={styles.step}>
            <View style={[styles.stepDot, index <= step && styles.stepActive]}><Text style={[styles.stepNumber, index <= step && styles.stepNumberActive]}>{index + 1}</Text></View>
            <Text variant="labelSmall" style={index === step ? styles.stepLabelActive : styles.muted}>{label}</Text>
          </View>
        ))}
      </View>

      {step === 0 ? (
        <>
          <Card mode="outlined" style={styles.card}><Card.Content style={styles.section}>
            <Text variant="titleMedium" style={styles.title}>Select Input Coil (Parent)</Text>
            <Button mode="outlined" icon="chevron-down" contentStyle={styles.dropdownContent} disabled>
              No posted coils available
            </Button>
            <Text variant="bodySmall" style={styles.helper}>The latest received coils will appear here in newest-first order once they are posted to inventory. Unposted receiving entries cannot be consumed as stock.</Text>
            <Divider />
            <Text variant="labelMedium" style={styles.title}>Parent coil measurements</Text>
            <View style={styles.measurements}>
              <View style={styles.measurement}><Text variant="labelSmall" style={styles.muted}>Thickness</Text><Text variant="bodyMedium">— mm</Text></View>
              <View style={styles.measurement}><Text variant="labelSmall" style={styles.muted}>Width</Text><Text variant="bodyMedium">— mm</Text></View>
              <View style={styles.measurement}><Text variant="labelSmall" style={styles.muted}>Weight</Text><Text variant="bodyMedium">— kg</Text></View>
            </View>
          </Card.Content></Card>
          <Card mode="outlined" style={styles.card}><Card.Content style={styles.section}>
            <Text variant="titleMedium" style={styles.title}>Operation Details</Text>
            <TextInput label="Operation Date (YYYY-MM-DD)" mode="outlined" value={operationDate} onChangeText={setOperationDate} />
            <TextInput label="Reference / Remark (Optional)" mode="outlined" value={reference} onChangeText={setReference} />
          </Card.Content></Card>
        </>
      ) : null}

      {step === 1 ? (
        <>
          <Card mode="outlined" style={styles.card}><Card.Content style={styles.section}>
            <View style={styles.rowBetween}><Text variant="titleMedium" style={styles.title}>Output Coils (Slit Coils)</Text><Chip compact>{outputs.length} Coils</Chip></View>
            <View style={styles.tableHeader}><Text style={[styles.tableLabel, styles.idCol]}>Coil ID</Text><Text style={[styles.tableLabel, styles.numCol]}>Width (mm)</Text><Text style={[styles.tableLabel, styles.numCol]}>Weight (kg)</Text><View style={styles.removeCol}/></View>
            {outputs.map((item, index) => (
              <View key={item.key} style={styles.outputRow}>
                <Text variant="labelSmall" style={styles.rowNumber}>{index + 1}</Text>
                <TextInput dense mode="outlined" placeholder="Coil ID" autoCapitalize="characters" value={item.coilId} onChangeText={(value) => updateOutput(item.key, 'coilId', value)} style={[styles.cellInput, styles.idCol]} />
                <TextInput dense mode="outlined" placeholder="mm" keyboardType="decimal-pad" value={item.widthMm} onChangeText={(value) => updateOutput(item.key, 'widthMm', value)} style={[styles.cellInput, styles.numCol]} />
                <TextInput dense mode="outlined" placeholder="kg" keyboardType="decimal-pad" value={item.weightKg} onChangeText={(value) => updateOutput(item.key, 'weightKg', value)} style={[styles.cellInput, styles.numCol]} />
                <Button compact icon="delete-outline" onPress={() => removeOutput(item.key)} disabled={outputs.length === 1} accessibilityLabel="Remove output coil" />
              </View>
            ))}
            <Button mode="outlined" icon="plus" onPress={addOutput}>Add Coil</Button>
          </Card.Content></Card>
          <Card mode="outlined" style={styles.card}><Card.Content style={styles.section}>
            <Text variant="titleMedium" style={styles.title}>Edge Trim (Measured)</Text>
            <View style={styles.row}>
              <TextInput label="Trim width (mm)" mode="outlined" keyboardType="decimal-pad" value={trimWidthMm} onChangeText={setTrimWidthMm} style={styles.halfInput}/>
              <TextInput label="Trim weight (kg)" mode="outlined" keyboardType="decimal-pad" value={trimWeightKg} onChangeText={setTrimWeightKg} style={styles.halfInput}/>
            </View>
            <Text variant="bodySmall" style={styles.helper}>Record actual measured trim dimensions and weight separately. Its stock disposition is not yet configured.</Text>
          </Card.Content></Card>
        </>
      ) : null}

      {step === 2 ? (
        <Card mode="outlined" style={styles.card}><Card.Content style={styles.section}>
          <Text variant="titleMedium" style={styles.title}>Weight Reconciliation</Text>
          <View style={styles.summaryRow}><Text style={styles.muted}>Input coil weight</Text><Text>— kg</Text></View>
          <View style={styles.summaryRow}><Text style={styles.muted}>Total child coil weight</Text><Text>{childWeight.toFixed(3)} kg</Text></View>
          <View style={styles.summaryRow}><Text style={styles.muted}>Measured trim weight</Text><Text>{trimWeight.toFixed(3)} kg</Text></View>
          <Divider />
          <View style={styles.summaryRow}><Text variant="titleSmall" style={styles.title}>Unaccounted variance</Text><Text variant="titleMedium" style={styles.title}>{inputWeight === 0 ? '—' : variance.toFixed(3) + ' kg'}</Text></View>
          <TextInput label="Remarks (Optional)" mode="outlined" multiline value={remarks} onChangeText={setRemarks}/>
          <Text variant="bodySmall" style={styles.helper}>Variance is displayed for operator review. No manager approval is required. Posting remains unavailable until inventory and production posting are implemented.</Text>
        </Card.Content></Card>
      ) : null}

      <View style={styles.actions}>
        {step > 0 ? <Button mode="outlined" onPress={() => setStep((value) => value - 1)} style={styles.backButton}>Back</Button> : null}
        {step < 2 ? <Button mode="contained" onPress={() => setStep((value) => value + 1)} style={styles.nextButton} contentStyle={styles.actionContent}>Next: {step === 0 ? 'Add Output Coils' : 'Review'} <MaterialCommunityIcons name="arrow-right" size={16} /></Button> : <Button mode="contained" disabled style={styles.nextButton}>Save unavailable — inventory setup pending</Button>}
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
  measurements: { flexDirection: 'row', gap: 8 }, measurement: { backgroundColor: '#F4F6F8', borderRadius: 8, flex: 1, gap: 4, padding: 10 },
  row: { flexDirection: 'row', gap: 8 }, halfInput: { flex: 1 }, rowBetween: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  tableHeader: { alignItems: 'center', flexDirection: 'row', gap: 4 }, tableLabel: { color: '#52616B', fontSize: 10, fontWeight: '700' },
  outputRow: { alignItems: 'center', flexDirection: 'row', gap: 4 }, rowNumber: { color: '#667780', width: 16 }, idCol: { flex: 1.25 }, numCol: { flex: 1 }, cellInput: { backgroundColor: '#FFFFFF', minWidth: 0 }, removeCol: { width: 8 },
  summaryRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  actions: { flexDirection: 'row', gap: 10 }, backButton: { flex: 0.8 }, nextButton: { flex: 1.5 }, actionContent: { minHeight: 46 },
});
