import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import { Appbar } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { MachinePanel } from '@/src/features/pipe-making/ui';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { useBackTo } from '@/src/lib/use-back-to';

/** A machine opened from My machines (docs/35 FR-PIP-019, flow steps 2–4, 6, 10–10d), with a back arrow. */
export default function PipeMachineRoute() {
  const router = useRouter();
  const { t } = useText();
  const back = () => router.navigate('/pipe-making');
  useBackTo(back);
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id?: string }>();
  return (
    <RequireAccess op="pipe_making.my_machines">
      <View style={f.screen}>
        <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
          <Appbar.BackAction onPress={back} />
          <Appbar.Content title={t('pipe.title')} titleStyle={f.title} />
        </Appbar.Header>
        <MachinePanel key={id ?? ''} machineId={id ?? ''} />
      </View>
    </RequireAccess>
  );
}
