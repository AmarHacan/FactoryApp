import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Card, Chip, Divider, Portal, SegmentedButtons, Snackbar, Text } from 'react-native-paper';
import { useAvailableInventoryCoils, useBigSlittingOperations } from '@/src/features/slitting/hooks';
import { SlittingRepository } from '@/src/features/slitting/repository';

type OperationTab = 'operations' | 'coils';
export default function BigSlittingScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ saved?: string; coilId?: string; childCount?: string }>();
  const [tab, setTab] = useState<OperationTab>('operations');
  const repository = useMemo(() => new SlittingRepository(), []);
  const operationsQuery = useBigSlittingOperations(repository);
  const coilsQuery = useAvailableInventoryCoils(repository);
  const operations = operationsQuery.data ?? [];
  const coils = coilsQuery.data ?? [];
  const childCount = operations.reduce((sum, item) => sum + item.outputs.length, 0);
  const outputWeight = operations.reduce((sum, item) => sum + Number(item.childOutputWeightKg), 0);

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.heading}>
        <Text variant="headlineSmall" style={styles.title}>Big Slitting</Text>
        <Text variant="bodyMedium" style={styles.muted}>Split received parent coils into traceable child coils.</Text>
      </View>
      <SegmentedButtons value={tab} onValueChange={(value) => setTab(value as OperationTab)} buttons={[
        { value: 'operations', label: 'Operations', icon: 'content-cut' },
        { value: 'coils', label: `Available Coils ${coils.length}`, icon: 'database-outline' },
      ]} />
      {tab === 'operations' ? <>
        <View style={styles.stats}>
          <Card mode="outlined" style={styles.statCard}><Card.Content><MaterialCommunityIcons name="content-cut" size={22} color="#155E75" /><Text variant="headlineSmall" style={styles.title}>{operations.length}</Text><Text variant="labelSmall" style={styles.muted}>Operations</Text></Card.Content></Card>
          <Card mode="outlined" style={styles.statCard}><Card.Content><MaterialCommunityIcons name="database-outline" size={22} color="#155E75" /><Text variant="headlineSmall" style={styles.title}>{childCount}</Text><Text variant="labelSmall" style={styles.muted}>Child Coils</Text></Card.Content></Card>
          <Card mode="outlined" style={styles.statCard}><Card.Content><MaterialCommunityIcons name="weight-kilogram" size={22} color="#155E75" /><Text variant="titleLarge" style={styles.title}>{outputWeight.toLocaleString(undefined, { maximumFractionDigits: 1 })}</Text><Text variant="labelSmall" style={styles.muted}>Output kg</Text></Card.Content></Card>
        </View>
        <View style={styles.sectionHeading}><Text variant="titleMedium" style={styles.title}>Recent Operations</Text><Button compact icon="refresh" onPress={() => void operationsQuery.refetch()}>Refresh</Button></View>
        {operationsQuery.isLoading ? <ActivityIndicator /> : operationsQuery.isError ?
          <Card mode="outlined" style={styles.emptyCard}><Card.Content><Text>Unable to load operations.</Text><Button onPress={() => void operationsQuery.refetch()}>Retry</Button></Card.Content></Card> :
          operations.length === 0 ? <Card mode="outlined" style={styles.emptyCard}><Card.Content style={styles.emptyContent}>
            <MaterialCommunityIcons name="clipboard-text-clock-outline" size={34} color="#78909C" />
            <Text variant="titleMedium" style={styles.title}>No slitting operations yet</Text>
            <Text variant="bodySmall" style={styles.muted}>Posted operations will appear here with their date, reference, output count and weight reconciliation.</Text>
          </Card.Content></Card> :
          operations.map((operation) => <Card key={operation.id} mode="outlined" style={styles.operationCard}>
            <Card.Content style={styles.operationContent}>
              <View style={styles.sectionHeading}>
                <View style={styles.row}><MaterialCommunityIcons name="content-cut" size={20} color="#13877F"/><Text variant="titleSmall" style={styles.title}>{operation.reference || 'Big Slitting'}</Text></View>
                <Chip compact icon="check-circle">Posted</Chip>
              </View>
              <Text variant="bodySmall" style={styles.muted}>{operation.operationDate} · {operation.outputs.length} child coils</Text>
              <View style={styles.summary}><Text variant="bodySmall">Input {Number(operation.inputWeightKg).toLocaleString()} kg</Text><Text variant="bodySmall">Output {Number(operation.childOutputWeightKg).toLocaleString()} kg</Text><Text variant="bodySmall">Variance {Number(operation.varianceKg).toLocaleString()} kg</Text></View>
              <Text variant="bodySmall" style={styles.muted}>{operation.outputs.map((item) => item.coilId).join(' · ')}</Text>
            </Card.Content>
          </Card>)}
      </> : <>
        <View style={styles.sectionHeading}><Text variant="titleMedium" style={styles.title}>Available Parent / Child Coils</Text><Button compact icon="refresh" onPress={() => void coilsQuery.refetch()}>Refresh</Button></View>
        {coilsQuery.isLoading ? <ActivityIndicator /> : coilsQuery.isError ?
          <Card mode="outlined" style={styles.emptyCard}><Card.Content><Text>Unable to load inventory.</Text><Button onPress={() => void coilsQuery.refetch()}>Retry</Button></Card.Content></Card> :
          coils.length === 0 ? <Card mode="outlined" style={styles.emptyCard}><Card.Content style={styles.emptyContent}>
            <MaterialCommunityIcons name="package-variant-closed" size={34} color="#78909C" />
            <Text variant="titleMedium" style={styles.title}>No available coils</Text>
            <Text variant="bodySmall" style={styles.muted}>Post a receiving entry to inventory before starting Big Slitting.</Text>
          </Card.Content></Card> :
          coils.map((coil) => <Card key={coil.id} mode="outlined" style={styles.operationCard}><Card.Content style={styles.operationContent}>
            <View style={styles.sectionHeading}><Text variant="titleSmall" style={styles.title}>{coil.coilId}</Text><Chip compact>{coil.parentCoilId ? 'Child coil' : 'Received coil'}</Chip></View>
            <Text variant="bodySmall" style={styles.muted}>{coil.thicknessMm} mm thick · {coil.widthMm} mm wide · {Number(coil.weightKg).toLocaleString()} kg</Text>
            <Text variant="bodySmall" style={styles.muted}>Received {coil.receivedAt ? new Date(coil.receivedAt).toLocaleDateString() : '—'}</Text>
          </Card.Content></Card>)}
      </>}
      <Divider />
      <Button mode="contained" icon="plus" contentStyle={styles.actionContent} onPress={() => router.push('/new-big-slitting')}>New Big Slitting</Button>
      <Portal><Snackbar visible={params.saved === '1'} onDismiss={() => router.setParams({ saved: undefined, coilId: undefined, childCount: undefined })} duration={3500} style={styles.toast} wrapperStyle={styles.toastWrapper}>
        {`${params.coilId ?? 'Parent coil'} consumed · ${params.childCount ?? '0'} child coils created.`}
      </Snackbar></Portal>
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  content: { backgroundColor: '#F4F6F8', flexGrow: 1, gap: 18, padding: 16, paddingBottom: 32 },
  heading: { gap: 4 }, title: { color: '#17252D', fontWeight: '700' }, muted: { color: '#52616B', lineHeight: 20 },
  stats: { flexDirection: 'row', gap: 8 }, statCard: { backgroundColor: '#FFFFFF', borderColor: '#D7E0E4', flex: 1 },
  sectionHeading: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  row: { alignItems: 'center', flexDirection: 'row', gap: 8 }, operationCard: { backgroundColor: '#FFFFFF', borderColor: '#D7E0E4' }, operationContent: { gap: 8 },
  summary: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 6 },
  emptyCard: { backgroundColor: '#FFFFFF', borderColor: '#D7E0E4' }, emptyContent: { alignItems: 'center', gap: 9, paddingVertical: 22 },
  actionContent: { minHeight: 48 }, toastWrapper: { bottom: 82 }, toast: { backgroundColor: '#18794E', borderRadius: 12, marginHorizontal: 16 },
});
