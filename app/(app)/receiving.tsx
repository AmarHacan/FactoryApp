import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Banner, Button, Card, Chip, Divider, Snackbar, Text, TextInput } from 'react-native-paper';
import { useCreateReceivingDraft, useReceivingDrafts } from '@/src/features/receiving/hooks/use-receiving-drafts';
import { SupabaseReceivingRepository } from '@/src/features/receiving/repositories/supabase-receiving.repository';
import { ReceivingService } from '@/src/features/receiving/services/receiving.service';

function isValidCalendarDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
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

function MeasurementField({
  label,
  value,
  onChangeText,
  placeholder,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
}) {
  return (
    <TextInput
      accessibilityLabel={label}
      keyboardType="decimal-pad"
      label={label}
      mode="outlined"
      onChangeText={onChangeText}
      placeholder={placeholder}
      style={styles.input}
      value={value}
    />
  );
}

export default function ReceivingScreen() {
  const receivingService = useMemo(() => new ReceivingService(new SupabaseReceivingRepository()), []);
  const { data: drafts = [], isLoading, isError, refetch } = useReceivingDrafts(receivingService);
  const createDraftMutation = useCreateReceivingDraft(receivingService);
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
    const values = [thicknessMm, widthMm, weightKg];
    const normalizedReference = coilReference.trim().toLocaleLowerCase();
    const isUniqueInSession = normalizedReference.length > 0
      && !drafts.some((draft) => draft.coilId.trim().toLocaleLowerCase() === normalizedReference);
    return values.every((value) => value.trim() !== '' && Number.isFinite(Number(value)) && Number(value) > 0)
      && isValidCalendarDate(entryDate)
      && isUniqueInSession;
  }, [coilReference, drafts, entryDate, thicknessMm, weightKg, widthMm]);

  function resetForm() {
    setCoilReference(createDraftReference());
    setIsCustomCoilReference(false);
    setThicknessMm('');
    setWidthMm('');
    setWeightKg('');
    setEntryDate(new Date().toISOString().slice(0, 10));
    setSource('');
    setBiltyNumber('');
    setCertificationReference('');
  }

  async function saveDraft() {
    if (!canSubmit) {
      const duplicate = drafts.some((draft) => draft.coilId.trim().toLocaleLowerCase() === coilReference.trim().toLocaleLowerCase());
      setNotice(duplicate ? 'This coil ID is already used in receiving drafts.' : 'Enter a unique coil ID, positive measurements and a valid calendar date.');
      return;
    }

    try {
      const savedDraft = await createDraftMutation.mutateAsync({
        coilId: coilReference.trim(),
        coilIdSource: isCustomCoilReference ? 'user' : 'system',
        thicknessMm,
        widthMm,
        weightKg,
        entryDate,
        source: source.trim() || null,
        biltyNumber: biltyNumber.trim() || null,
        certificationReference: certificationReference.trim() || null,
      });
      setNotice(`${savedDraft.coilId} saved to receiving drafts.`);
      resetForm();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to save this receiving draft.';
      setNotice(message.includes('receiving_drafts_coil_id_ci_uidx')
        ? 'This coil ID already exists. Enter a different ID.'
        : message);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.intro}>
        <Text variant="titleLarge" style={styles.heading}>Raw coil receiving</Text>
        <Text variant="bodyMedium" style={styles.subtitle}>Capture the measurements and delivery references for an incoming coil.</Text>
      </View>

      <Banner
        visible
        icon="information-outline"
        style={styles.banner}
      >
        Drafts are saved to the cloud. Stock posting remains a separate workflow.
      </Banner>

      <Card mode="outlined" style={styles.referenceCard}>
        <Card.Content style={styles.referenceContent}>
          <View style={styles.referenceHeading}>
            <Text variant="labelLarge">Coil unique ID *</Text>
            <Chip compact icon={isCustomCoilReference ? 'pencil-outline' : 'autorenew'}>
              {isCustomCoilReference ? 'User-defined' : 'Auto-generated'}
            </Chip>
          </View>
          <TextInput
            accessibilityLabel="Coil unique ID"
            autoCapitalize="characters"
            autoCorrect={false}
            label="Coil ID"
            mode="outlined"
            onChangeText={(value) => {
              setCoilReference(value);
              setIsCustomCoilReference(true);
            }}
            placeholder="Enter your own coil ID or use generated ID"
            style={styles.input}
            value={coilReference}
          />
          <Button
            compact
            icon="autorenew"
            mode="outlined"
            onPress={() => {
              setCoilReference(createDraftReference());
              setIsCustomCoilReference(false);
            }}
            style={styles.generateButton}
          >
            Generate ID
          </Button>
          {coilReference.trim().length === 0 ? (
            <Text variant="bodySmall" style={styles.validation}>A coil ID is required.</Text>
          ) : drafts.some((draft) => draft.coilId.trim().toLocaleLowerCase() === coilReference.trim().toLocaleLowerCase()) ? (
            <Text variant="bodySmall" style={styles.validation}>This ID is already used in receiving drafts.</Text>
          ) : null}
          <Text variant="bodySmall" style={styles.helper}>You can enter your own text-based ID or generate one automatically. User-entered IDs are checked case-insensitively by the database. System IDs are finalized by the database when saved.</Text>
        </Card.Content>
      </Card>

      <View style={styles.section}>
        <Text variant="titleMedium" style={styles.sectionTitle}>Required measurements</Text>
        <MeasurementField label="Thickness (mm) *" value={thicknessMm} onChangeText={setThicknessMm} placeholder="e.g. 3.00" />
        <MeasurementField label="Width (mm) *" value={widthMm} onChangeText={setWidthMm} placeholder="e.g. 1210" />
        <MeasurementField label="Coil weight (kg) *" value={weightKg} onChangeText={setWeightKg} placeholder="Enter measured weight in kg" />
        <TextInput
          accessibilityLabel="Entry date"
          label="Entry date (YYYY-MM-DD) *"
          mode="outlined"
          onChangeText={setEntryDate}
          placeholder="YYYY-MM-DD"
          style={styles.input}
          value={entryDate}
        />
        {!isValidCalendarDate(entryDate) ? (
          <Text variant="bodySmall" style={styles.validation}>Enter a real date in YYYY-MM-DD format.</Text>
        ) : null}
      </View>

      <Divider />

      <View style={styles.section}>
        <Text variant="titleMedium" style={styles.sectionTitle}>Optional references</Text>
        <TextInput label="Source" mode="outlined" onChangeText={setSource} placeholder="Supplier / origin reference" value={source} style={styles.input} />
        <TextInput label="Bilty / delivery document number" mode="outlined" onChangeText={setBiltyNumber} placeholder="Enter document number" value={biltyNumber} style={styles.input} />
        <TextInput label="Coil certification reference" mode="outlined" onChangeText={setCertificationReference} placeholder="Enter certificate reference" value={certificationReference} style={styles.input} />
      </View>

      <Button
        accessibilityLabel="Add receiving draft"
        disabled={!canSubmit || createDraftMutation.isPending}
        icon="plus-circle-outline"
        mode="contained"
        onPress={() => void saveDraft()}
        style={styles.submitButton}
        contentStyle={styles.submitContent}
      >
        {createDraftMutation.isPending ? 'Saving…' : 'Save receiving draft'}
      </Button>

      <View style={styles.draftsHeader}>
        <Text variant="titleMedium" style={styles.sectionTitle}>Saved receiving drafts</Text>
        <Chip compact>{drafts.length}</Chip>
      </View>
      {isLoading ? (
        <ActivityIndicator accessibilityLabel="Loading receiving drafts" />
      ) : isError ? (
        <Card mode="outlined"><Card.Content><Text variant="bodyMedium">Unable to load receiving drafts.</Text><Button onPress={() => void refetch()}>Retry</Button></Card.Content></Card>
      ) : drafts.length === 0 ? (
        <Card mode="outlined">
          <Card.Content>
            <Text variant="bodyMedium" style={styles.empty}>No receiving drafts saved yet.</Text>
          </Card.Content>
        </Card>
      ) : drafts.map((draft) => (
        <Card key={draft.id} mode="outlined" style={styles.draftCard}>
          <Card.Content style={styles.draftContent}>
            <Text variant="titleSmall">{draft.coilId}</Text>
            <Text variant="bodyMedium">{draft.thicknessMm} mm thick · {draft.widthMm} mm wide · {draft.weightKg} kg</Text>
            <Text variant="bodySmall" style={styles.helper}>Entry date: {draft.entryDate}</Text>
          </Card.Content>
        </Card>
      ))}

      <Snackbar visible={notice.length > 0} onDismiss={() => setNotice('')} duration={3500} action={{ label: 'Dismiss', onPress: () => setNotice('') }}>
        {notice}
      </Snackbar>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { backgroundColor: '#F4F6F8', gap: 18, padding: 16, paddingBottom: 36 },
  intro: { gap: 4 },
  heading: { color: '#17252D', fontWeight: '700' },
  subtitle: { color: '#52616B', lineHeight: 21 },
  banner: { backgroundColor: '#E8F2F5', borderRadius: 8 },
  referenceCard: { backgroundColor: '#FFFFFF', borderColor: '#D7E0E4' },
  referenceContent: { gap: 8 },
  referenceHeading: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  reference: { color: '#155E75', fontWeight: '700' },
  generateButton: { alignSelf: 'flex-start' },
  helper: { color: '#667780' },
  section: { gap: 12 },
  sectionTitle: { color: '#17252D', fontWeight: '700' },
  input: { backgroundColor: '#FFFFFF' },
  validation: { color: '#BA1A1A', marginTop: -6 },
  submitButton: { borderRadius: 8 },
  submitContent: { minHeight: 48 },
  draftsHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  empty: { color: '#667780' },
  draftCard: { backgroundColor: '#FFFFFF', borderColor: '#D7E0E4' },
  draftContent: { gap: 6 },
});
