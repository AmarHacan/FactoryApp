import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Appbar } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { MyMachines } from '@/src/features/pipe-making/ui';
import { flowStyles as f } from '@/src/features/slitting/ui';

/**
 * My machines opened from Home (docs/35 FR-PIP-016c, flow step 1): the machines assigned to the user. People who land
 * on My machines (FR-USR-010) get it as their Home tab instead (dashboard.tsx).
 */
export default function MyMachinesRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <RequireAccess op="pipe_making.my_machines">
      <View style={f.screen}>
        <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
          <Appbar.BackAction onPress={() => router.navigate('/dashboard')} />
          <Appbar.Content title="My machines" titleStyle={f.title} />
        </Appbar.Header>
        <MyMachines landing={false} onOpen={(id) => router.push({ pathname: '/pipe-machine', params: { id } })} />
      </View>
    </RequireAccess>
  );
}
