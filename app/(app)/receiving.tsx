import { useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

type CoilDraft = {
  id: string;
  thicknessMm: string;
  widthMm: string;
  weightKg: string;
  entryDate: string;
  source: string;
  biltyNumber: string;
  certificationReference: string;
};

function isValidCalendarDate(value: string) {
  const match = /^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);

  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

function createDraftReference() {
  const timePart = Date.now().toString(36).toUpperCase();
  const randomPart = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `DRAFT-COIL-${timePart}-${randomPart}`;
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'numeric' | 'decimal-pad';
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        keyboardType={keyboardType ?? 'default'}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#8A929E"
        style={styles.input}
        value={value}
      />
    </View>
  );
}

export default function ReceivingScreen() {
  const [coilReference, setCoilReference] = useState(createDraftReference);
  const [thicknessMm, setThicknessMm] = useState('');
  const [widthMm, setWidthMm] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [source, setSource] = useState('');
  const [biltyNumber, setBiltyNumber] = useState('');
  const [certificationReference, setCertificationReference] = useState('');
  const [drafts, setDrafts] = useState<CoilDraft[]>([]);

  const canSubmit = useMemo(() => {
    const values = [thicknessMm, widthMm, weightKg];
    return values.every((value) => value.trim() !== '' && Number.isFinite(Number(value)) && Number(value) > 0)
      && /^\d{4}-\d{2}-\d{2}$/.test(entryDate);
  }, [entryDate, thicknessMm, weightKg, widthMm]);

  function resetForm() {
    setCoilReference(createDraftReference());
    setThicknessMm('');
    setWidthMm('');
    setWeightKg('');
    setEntryDate(new Date().toISOString().slice(0, 10));
    setSource('');
    setBiltyNumber('');
    setCertificationReference('');
  }

  function saveDraft() {
    if (!canSubmit) {
      Alert.alert('Check required fields', 'Enter positive numeric thickness, width and weight, plus the entry date.');
      return;
    }

    const draft: CoilDraft = {
      id: coilReference,
      thicknessMm,
      widthMm,
      weightKg,
      entryDate,
      source,
      biltyNumber,
      certificationReference,
    };
    setDrafts((current) => [draft, ...current]);
    Alert.alert('Draft added', `${coilReference} was added to this screen's temporary draft list. It has not been saved to Supabase.`);
    resetForm();
  }

  return (
    <SafeAreaView style={styles.page}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Raw Coil Receiving</Text>
        <Text style={styles.subtitle}>Capture a newly received raw coil.</Text>

        <View style={styles.notice}>
          <Text style={styles.noticeTitle}>Preview milestone</Text>
          <Text style={styles.noticeText}>Drafts are held temporarily on this screen only. Cloud saving and stock posting are not enabled yet.</Text>
        </View>

        <View style={styles.referenceCard}>
          <Text style={styles.label}>Auto-generated coil reference</Text>
          <Text selectable style={styles.reference}>{coilReference}</Text>
          <Text style={styles.helper}>Temporary preview reference. The permanent numbering format will be confirmed before database implementation.</Text>
        </View>

        <Text style={styles.sectionTitle}>Required measurements</Text>
        <Field label="Thickness (mm) *" value={thicknessMm} onChangeText={setThicknessMm} placeholder="e.g. 3.00" keyboardType="decimal-pad" />
        <Field label="Width (mm) *" value={widthMm} onChangeText={setWidthMm} placeholder="e.g. 1210" keyboardType="decimal-pad" />
        <Field label="Coil weight (kg) *" value={weightKg} onChangeText={setWeightKg} placeholder="Enter measured weight in kg" keyboardType="decimal-pad" />
        <Field label="Entry date (YYYY-MM-DD) *" value={entryDate} onChangeText={setEntryDate} placeholder="YYYY-MM-DD" />

        <Text style={styles.sectionTitle}>Optional references</Text>
        <Field label="Source" value={source} onChangeText={setSource} placeholder="Supplier / origin reference" />
        <Field label="Bilty / delivery document number" value={biltyNumber} onChangeText={setBiltyNumber} placeholder="Enter document number" />
        <Field label="Coil certification reference" value={certificationReference} onChangeText={setCertificationReference} placeholder="Enter certificate reference" />

        <Pressable accessibilityRole="button" onPress={saveDraft} style={[styles.primaryButton, !canSubmit && styles.disabledButton]}>
          <Text style={styles.primaryButtonText}>Add receiving draft</Text>
        </Pressable>

        <View style={styles.draftsHeader}>
          <Text style={styles.sectionTitle}>Drafts in this session</Text>
          <Text style={styles.count}>{drafts.length}</Text>
        </View>
        {drafts.length === 0 ? (
          <Text style={styles.empty}>No drafts added in this session.</Text>
        ) : drafts.map((draft) => (
          <View key={draft.id} style={styles.draftCard}>
            <Text style={styles.draftId}>{draft.id}</Text>
            <Text style={styles.draftDetails}>{draft.thicknessMm} mm thick · {draft.widthMm} mm wide · {draft.weightKg} kg</Text>
            <Text style={styles.helper}>Entry date: {draft.entryDate}</Text>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { backgroundColor: '#F5F6F8', flex: 1 },
  content: { gap: 14, padding: 20, paddingBottom: 40 },
  title: { color: '#111827', fontSize: 27, fontWeight: '700' },
  subtitle: { color: '#5B6472', fontSize: 15, marginBottom: 4 },
  notice: { backgroundColor: '#FFF7E6', borderColor: '#F1D59B', borderRadius: 10, borderWidth: 1, gap: 4, padding: 12 },
  noticeTitle: { color: '#7A4B00', fontSize: 14, fontWeight: '700' },
  noticeText: { color: '#684A1B', fontSize: 13, lineHeight: 19 },
  referenceCard: { backgroundColor: '#FFFFFF', borderRadius: 10, gap: 6, padding: 14 },
  reference: { color: '#172554', fontSize: 16, fontWeight: '700' },
  helper: { color: '#6B7280', fontSize: 12, lineHeight: 17 },
  sectionTitle: { color: '#111827', fontSize: 17, fontWeight: '700', marginTop: 8 },
  field: { gap: 6 },
  label: { color: '#374151', fontSize: 13, fontWeight: '600' },
  input: { backgroundColor: '#FFFFFF', borderColor: '#CBD0D8', borderRadius: 9, borderWidth: 1, color: '#111827', fontSize: 16, minHeight: 50, paddingHorizontal: 13 },
  primaryButton: { alignItems: 'center', backgroundColor: '#1769AA', borderRadius: 9, marginTop: 8, padding: 15 },
  disabledButton: { opacity: 0.55 },
  primaryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  draftsHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  count: { backgroundColor: '#E5E7EB', borderRadius: 14, color: '#374151', fontSize: 13, fontWeight: '700', overflow: 'hidden', paddingHorizontal: 9, paddingVertical: 3 },
  empty: { color: '#6B7280', fontSize: 13, paddingVertical: 10 },
  draftCard: { backgroundColor: '#FFFFFF', borderColor: '#E5E7EB', borderRadius: 9, borderWidth: 1, gap: 5, padding: 12 },
  draftId: { color: '#1F2937', fontSize: 14, fontWeight: '700' },
  draftDetails: { color: '#374151', fontSize: 13 },
});
