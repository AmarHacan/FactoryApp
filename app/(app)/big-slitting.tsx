import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Chip, Divider, SegmentedButtons, Text } from 'react-native-paper';

type OperationTab = 'operations' | 'coils';

export default function BigSlittingScreen() {
  const router = useRouter();
  const [tab, setTab] = useState<OperationTab>('operations');

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.heading}>
        <Text variant="headlineSmall" style={styles.title}>Big Slitting</Text>
        <Text variant="bodyMedium" style={styles.muted}>Split received parent coils into traceable child coils.</Text>
      </View>

      <SegmentedButtons value={tab} onValueChange={(value) => setTab(value as OperationTab)} buttons={[
        { value: 'operations', label: 'Operations', icon: 'content-cut' },
        { value: 'coils', label: 'Available Coils', icon: 'database-outline' },
      ]} />

      {tab === 'operations' ? (
        <>
          <View style={styles.stats}>
            <Card mode="outlined" style={styles.statCard}><Card.Content><MaterialCommunityIcons name="content-cut" size={22} color="#155E75" /><Text variant="headlineSmall" style={styles.title}>—</Text><Text variant="labelSmall" style={styles.muted}>Operations</Text></Card.Content></Card>
            <Card mode="outlined" style={styles.statCard}><Card.Content><MaterialCommunityIcons name="database-outline" size={22} color="#155E75" /><Text variant="headlineSmall" style={styles.title}>—</Text><Text variant="labelSmall" style={styles.muted}>Child Coils</Text></Card.Content></Card>
            <Card mode="outlined" style={styles.statCard}><Card.Content><MaterialCommunityIcons name="weight-kilogram" size={22} color="#155E75" /><Text variant="headlineSmall" style={styles.title}>—</Text><Text variant="labelSmall" style={styles.muted}>Total Output</Text></Card.Content></Card>
          </View>
          <View style={styles.sectionHeading}><Text variant="titleMedium" style={styles.title}>Recent Operations</Text><Chip compact>Live data pending</Chip></View>
          <Card mode="outlined" style={styles.emptyCard}>
            <Card.Content style={styles.emptyContent}>
              <MaterialCommunityIcons name="clipboard-text-clock-outline" size={34} color="#78909C" />
              <Text variant="titleMedium" style={styles.title}>No slitting operations yet</Text>
              <Text variant="bodySmall" style={styles.muted}>Completed operations will appear here with their reference, date, status and child-coil count.</Text>
            </Card.Content>
          </Card>
          <Text variant="bodySmall" style={styles.note}>Operation counts and output weights will be shown after production records are connected.</Text>
        </>
      ) : (
        <Card mode="outlined" style={styles.emptyCard}>
          <Card.Content style={styles.emptyContent}>
            <MaterialCommunityIcons name="package-variant-closed" size={34} color="#78909C" />
            <Text variant="titleMedium" style={styles.title}>Inventory availability not connected</Text>
            <Text variant="bodySmall" style={styles.muted}>The receiving register currently stores unposted entries. Parent coils will appear here after receipt posting creates authoritative available stock.</Text>
          </Card.Content>
        </Card>
      )}

      <Divider />
      <Button mode="contained" icon="plus" contentStyle={styles.actionContent} onPress={() => router.push('/new-big-slitting')}>New Big Slitting</Button>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { backgroundColor: '#F4F6F8', flexGrow: 1, gap: 18, padding: 16, paddingBottom: 32 },
  heading: { gap: 4 }, title: { color: '#17252D', fontWeight: '700' }, muted: { color: '#52616B', lineHeight: 20 },
  stats: { flexDirection: 'row', gap: 8 }, statCard: { backgroundColor: '#FFFFFF', borderColor: '#D7E0E4', flex: 1 },
  sectionHeading: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  emptyCard: { backgroundColor: '#FFFFFF', borderColor: '#D7E0E4' }, emptyContent: { alignItems: 'center', gap: 9, paddingVertical: 22 },
  note: { color: '#667780' }, actionContent: { minHeight: 48 },
});
