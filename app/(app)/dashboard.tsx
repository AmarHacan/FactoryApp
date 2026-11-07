import { SafeAreaView, StyleSheet, Text } from 'react-native';

export default function DashboardScreen() {
  return (
    <SafeAreaView style={styles.page}>
      <Text style={styles.title}>FactoryApp</Text>
      <Text>Signed in successfully. Factory modules will be added in later approved milestones.</Text>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: 12, padding: 24 },
  title: { fontSize: 28, fontWeight: '700' },
});
