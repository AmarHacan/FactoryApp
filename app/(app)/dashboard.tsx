import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Chip, Text } from 'react-native-paper';

export default function DashboardScreen() {
  const router = useRouter();

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.welcome}>
        <Text variant="headlineMedium" style={styles.title}>Factory overview</Text>
        <Text variant="bodyMedium" style={styles.subtitle}>Production operations and material flow at a glance.</Text>
      </View>

      <Card mode="contained" style={styles.statusCard}>
        <Card.Content style={styles.statusContent}>
          <View style={styles.statusIcon}>
            <MaterialCommunityIcons name="factory" size={28} color="#155E75" />
          </View>
          <View style={styles.statusText}>
            <Text variant="titleMedium" style={styles.cardTitle}>FactoryApp</Text>
            <Text variant="bodySmall" style={styles.subtitle}>You are signed in. Production modules are being introduced in approved milestones.</Text>
            <Chip compact icon="check-circle-outline" style={styles.chip}>Account active</Chip>
          </View>
        </Card.Content>
      </Card>

      <View style={styles.sectionHeading}>
        <Text variant="titleMedium" style={styles.cardTitle}>Production workflow</Text>
        <Text variant="bodySmall" style={styles.subtitle}>Currently available production modules.</Text>
      </View>

      <Card mode="outlined" style={styles.actionCard}>
        <Card.Content style={styles.actionContent}>
          <View style={styles.actionIcon}>
            <MaterialCommunityIcons name="package-variant-closed" size={26} color="#155E75" />
          </View>
          <View style={styles.actionText}>
            <Text variant="titleSmall">Raw coil receiving</Text>
            <Text variant="bodySmall" style={styles.subtitle}>Capture incoming coil measurements and references.</Text>
          </View>
        </Card.Content>
        <Card.Actions>
          <Button mode="contained-tonal" icon="arrow-right" contentStyle={styles.buttonContent} onPress={() => router.push('/receiving')}>
            Open receiving
          </Button>
        </Card.Actions>
      </Card>

      <Card mode="outlined" style={styles.actionCard}>
        <Card.Content style={styles.actionContent}>
          <View style={styles.actionIcon}><MaterialCommunityIcons name="content-cut" size={26} color="#155E75" /></View>
          <View style={styles.actionText}>
            <Text variant="titleSmall">Big Slitting</Text>
            <Text variant="bodySmall" style={styles.subtitle}>Split a parent coil into traceable child coils.</Text>
          </View>
        </Card.Content>
        <Card.Actions>
          <Button mode="contained-tonal" icon="arrow-right" contentStyle={styles.buttonContent} onPress={() => router.push('/big-slitting')}>Open Big Slitting</Button>
        </Card.Actions>
      </Card>

      <Card mode="outlined" style={styles.actionCard}>
        <Card.Content style={styles.actionContent}>
          <View style={styles.actionIcon}><MaterialCommunityIcons name="water-outline" size={26} color="#155E75" /></View>
          <View style={styles.actionText}>
            <Text variant="titleSmall">Acid pickling / washing</Text>
            <Text variant="bodySmall" style={styles.subtitle}>Wash child coils in the tank and weigh them as they come out.</Text>
          </View>
        </Card.Content>
        <Card.Actions>
          <Button mode="contained-tonal" icon="arrow-right" contentStyle={styles.buttonContent} onPress={() => router.push('/washing')}>Open washing</Button>
        </Card.Actions>
      </Card>

      <Card mode="outlined" style={styles.actionCard}>
        <Card.Content style={styles.actionContent}>
          <View style={styles.actionIcon}><MaterialCommunityIcons name="cog-outline" size={26} color="#155E75" /></View>
          <View style={styles.actionText}>
            <Text variant="titleSmall">Cold rolling</Text>
            <Text variant="bodySmall" style={styles.subtitle}>Roll washed coils thinner and record the measured thickness and width.</Text>
          </View>
        </Card.Content>
        <Card.Actions>
          <Button mode="contained-tonal" icon="arrow-right" contentStyle={styles.buttonContent} onPress={() => router.push('/rolling')}>Open Cold rolling</Button>
        </Card.Actions>
      </Card>

      <Card mode="outlined" style={styles.actionCard}>
        <Card.Content style={styles.actionContent}>
          <View style={styles.actionIcon}><MaterialCommunityIcons name="content-cut" size={26} color="#155E75" /></View>
          <View style={styles.actionText}>
            <Text variant="titleSmall">Small slitting</Text>
            <Text variant="bodySmall" style={styles.subtitle}>Slit rolled coils into strips for Pipe making.</Text>
          </View>
        </Card.Content>
        <Card.Actions>
          <Button mode="contained-tonal" icon="arrow-right" contentStyle={styles.buttonContent} onPress={() => router.push('/small-slitting')}>Open Small slitting</Button>
        </Card.Actions>
      </Card>

    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { backgroundColor: '#F4F6F8', flexGrow: 1, gap: 20, padding: 16, paddingBottom: 32 },
  welcome: { gap: 5, paddingTop: 4 },
  title: { color: '#17252D', fontWeight: '700' },
  subtitle: { color: '#52616B', lineHeight: 20 },
  statusCard: { backgroundColor: '#E5F1F4' },
  statusContent: { alignItems: 'flex-start', flexDirection: 'row', gap: 14 },
  statusIcon: { alignItems: 'center', backgroundColor: '#C6E7EF', borderRadius: 12, height: 52, justifyContent: 'center', width: 52 },
  statusText: { flex: 1, gap: 7 },
  cardTitle: { color: '#17252D', fontWeight: '700' },
  chip: { alignSelf: 'flex-start', backgroundColor: '#D0E9DF' },
  sectionHeading: { gap: 4 },
  actionCard: { backgroundColor: '#FFFFFF', borderColor: '#D7E0E4' },
  actionContent: { alignItems: 'center', flexDirection: 'row', gap: 12 },
  actionIcon: { alignItems: 'center', backgroundColor: '#E8F2F5', borderRadius: 10, height: 48, justifyContent: 'center', width: 48 },
  actionText: { flex: 1, gap: 4 },
  buttonContent: { flexDirection: 'row-reverse' },
});
