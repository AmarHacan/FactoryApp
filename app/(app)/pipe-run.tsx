import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { ActivityIndicator, Appbar, Button, Portal, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { useAccess } from '@/src/features/access/hooks';
import { AddBundleDialog } from '@/src/features/pipe-making/bundle-dialog';
import { useMachineDays, usePipePeople } from '@/src/features/pipe-making/hooks';
import { runTotalsLine, setupLine } from '@/src/features/pipe-making/pipe-logic';
import { BundleList, pipeStyles as p, RunLines, StatusTag } from '@/src/features/pipe-making/ui';
import { receivingColors as c } from '@/src/features/receiving/receiving-colors';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';

/**
 * A running process from On machine (docs/35 FR-PIP-006, 042; flow step 12a): the card with who started it, its strips
 * and Left in process, today's bundles with who added each ("10:40 · Kashif"), Add bundle with Add pipe production (any
 * running machine, no assignment) and End & complete with that operation. Machines that aren't running have no Add bundle.
 */
export default function PipeRunRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <RequireAccess op="pipe_making.on_machine"><PipeRunScreen key={id ?? ''} /></RequireAccess>;
}

function PipeRunScreen() {
  const router = useRouter();
  const { t } = useText();
  const back = () => router.navigate('/pipe-making');
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const { can } = useAccess();
  const params = useLocalSearchParams<{ id?: string; notice?: string }>();
  const machines = useMachineDays(params.id ? [params.id] : [], Boolean(params.id));
  const people = usePipePeople();
  const [adding, setAdding] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!params.notice) return;
    setToast(params.notice);
    router.setParams({ notice: undefined });
  }, [params.notice, router]);

  const day = machines.data?.[0];
  const run = day?.run?.status === 'in_process' ? day.run : null;
  const onRefresh = async () => { setRefreshing(true); try { await machines.refetch(); } finally { setRefreshing(false); } };

  return (
    <View style={f.screen}>
      <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
        <Appbar.BackAction onPress={back} />
        <Appbar.Content title={t('pipe.title')} titleStyle={f.title} />
      </Appbar.Header>
      {!day || !run ? (
        <View style={f.message}>
          {machines.isError ? <>
            <Text style={f.messageText}>{t('pipe.complete.failed')}</Text>
            <Button mode="outlined" onPress={() => void machines.refetch()}>{t('common.retry')}</Button>
          </> : !machines.data ? <ActivityIndicator color={c.primary} /> : <>
            <Text style={f.messageText}>{t('pipe.run.none')}</Text>
            <Button mode="outlined" onPress={() => router.navigate('/pipe-making')}>{t('pipe.run.back')}</Button>
          </>}
        </View>
      ) : (
        <ScrollView contentContainerStyle={p.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} colors={[c.primary]} />}>
          <View style={p.card}>
            <View style={p.cardTitle}>
              <Text style={p.cardName}>{day.machine.name}</Text>
              <StatusTag day={day} />
            </View>
            <Text style={p.muted}>{setupLine(day.machine, t)}</Text>
            <Text style={p.muted}>{runTotalsLine(run, people, t)}</Text>
            <RunLines strips={run.strips} />
            {can('pipe_making.add_production') ? (
              <Button mode="contained" icon="plus" onPress={() => setAdding(true)} style={f.btnShape} contentStyle={f.btn} labelStyle={f.btnLabel}>
                Add bundle
              </Button>
            ) : null}
            {can('pipe_making.end_complete') ? (
              <Button mode="outlined" onPress={() => router.push({ pathname: '/pipe-complete', params: { id: day.machine.id, from: 'run' } })}
                style={f.btnShape} contentStyle={f.btnSecondary}>{t('pipe.ui.endComplete')}</Button>
            ) : null}
          </View>
          <BundleList title={t('pipe.ui.bundlesTodayNewest', { n: day.bundlesToday.length })} bundles={day.bundlesToday} people={people} />
        </ScrollView>
      )}
      {day && run ? (
        <AddBundleDialog machine={day.machine} run={run} visible={adding} onClose={() => setAdding(false)}
          onSaved={(notice) => { setAdding(false); setToast(notice); }} />
      ) : null}
      <Portal>
        <Snackbar visible={toast !== null} onDismiss={() => setToast(null)} duration={5000} style={f.toastOk}>{toast ?? ''}</Snackbar>
      </Portal>
    </View>
  );
}
