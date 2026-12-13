import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { Image } from 'react-native';
import { useAccess } from '@/src/features/access/hooks';
import { NotificationBell } from '@/src/features/notifications/bell';
import { usePushSetup } from '@/src/features/notifications/use-push';
import { usePresenceHeartbeat } from '@/src/features/presence/hooks';
import { useViewAsLifecycle } from '@/src/features/view-as/hooks';
import { ViewAsFrame } from '@/src/features/view-as/ui';
import { SessionSpinner, useAuth } from '@/src/features/auth/auth-provider';
import { useApplyLanguage, useText } from '@/src/i18n/language';
import { leaveBlocked } from '@/src/lib/leave-guard';
import { appTheme } from '@/src/theme/app-theme';

/**
 * BUG-001 D: no app screen (and so no query) mounts while no one is signed in, e.g. in the frame before the root guard
 * sends a signed-out phone to Sign in.
 */
export default function AppLayout() {
  const { session } = useAuth();
  return session ? <AppTabs /> : <SessionSpinner />;
}

function AppTabs() {
  // LNG-001 (FR-LNG-003): the signed-in user's saved language applies once access has loaded.
  useApplyLanguage(useAccess().access.language);
  const { t } = useText();
  // ANL-001 (docs/42 FR-ANL-001): the Analytics tab only with the Analytics view; Admin always.
  const access = useAccess();
  const analytics = access.ready && (access.access.isAdmin || access.can('analytics.view'));
  // NTF-003 (docs/43 FR-NTF-006, 008): this phone's registration and opening a tapped phone notification.
  usePushSetup();
  // USR-010 (users-frd FR-USR-024): the heartbeat while the app is in front; Admin sees who is online.
  usePresenceHeartbeat();
  // USR-011 (FR-USR-033): View as ends on its expiry, and a view left open when the app closed ends at the next start.
  useViewAsLifecycle();
  return (
    // USR-011 (FR-USR-033): while viewing as another user, the banner and frame are on every screen.
    <ViewAsFrame>
    <Tabs
      // A screen with unsaved changes (src/lib/leave-guard) asks before a tab press leaves it.
      screenListeners={({ navigation, route }) => ({
        tabPress: (event) => { if (leaveBlocked(() => navigation.navigate(route.name))) event.preventDefault(); },
      })}
      screenOptions={{
        headerStyle: { backgroundColor: '#FFFFFF' },
        headerShadowVisible: false,
        headerTitleStyle: { color: '#17252D', fontSize: 20, fontWeight: '700' },
        tabBarActiveTintColor: appTheme.colors.primary,
        tabBarInactiveTintColor: '#77858D',
        tabBarStyle: {
          backgroundColor: '#FFFFFF',
          borderTopColor: '#E1E7EA',
          height: 66,
          paddingTop: 6,
          paddingBottom: 6,
        },
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
      }}
    >
      <Tabs.Screen
        name="dashboard"
        options={{
          title: t('tabs.home'),
          // BRD-001 (FR-BRD-005, 006): the header logo replaces the "Home" title on Home only; the tab keeps its label.
          headerTitle: () => (
            <Image source={require('@/assets/images/logo-header.png')} style={{ height: 24, width: 134 }} resizeMode="contain"
              accessibilityRole="image" accessibilityLabel="Forest Steel" />
          ),
          // NTF-002 (docs/43 FR-NTF-004): the bell with the unread count, top right of Home.
          headerRight: () => <NotificationBell />,
          tabBarIcon: ({ color, size, focused }) => (
            <MaterialCommunityIcons name={focused ? 'view-dashboard' : 'view-dashboard-outline'} color={color} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="analytics"
        options={{
          href: analytics ? undefined : null,
          title: t('tabs.analytics'),
          tabBarIcon: ({ color, size, focused }) => (
            <MaterialCommunityIcons name={focused ? 'chart-box' : 'chart-box-outline'} color={color} size={size} />
          ),
        }}
      />
      <Tabs.Screen name="notifications" options={{ href: null, title: 'Notifications', headerShown: false }} />
      <Tabs.Screen name="activity" options={{ href: null, title: 'Activity', headerShown: false }} />
      <Tabs.Screen name="notification-settings" options={{ href: null, title: 'Notifications', headerShown: false }} />
      <Tabs.Screen name="stock-report" options={{ href: null, title: 'Stock report', headerShown: false }} />
      <Tabs.Screen name="yield-report" options={{ href: null, title: 'Yield and waste', headerShown: false }} />
      <Tabs.Screen name="coil-yield" options={{ href: null, title: 'Coil yield', headerShown: false }} />
      <Tabs.Screen name="coil-yield-coil" options={{ href: null, title: 'Coil yield', headerShown: false }} />
      <Tabs.Screen name="production-report" options={{ href: null, title: 'Production report', headerShown: false }} />
      <Tabs.Screen name="production-process" options={{ href: null, title: 'Production report', headerShown: false }} />
      <Tabs.Screen name="machine-use" options={{ href: null, title: 'Machine use', headerShown: false }} />
      <Tabs.Screen name="analytics-export" options={{ href: null, title: 'Daily production report', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="stock-sizes" options={{ href: null, title: 'Stock report', headerShown: false }} />
      <Tabs.Screen name="stock-pipes" options={{ href: null, title: 'Pipe inventory', headerShown: false }} />
      <Tabs.Screen name="future-inventory" options={{ href: null, title: 'Future inventory', headerShown: false }} />
      <Tabs.Screen name="future-strips" options={{ href: null, title: 'Future inventory size', headerShown: false }} />
      <Tabs.Screen name="sales-inventory" options={{ href: null, title: 'Inventory', headerShown: false }} />
      <Tabs.Screen
        name="receiving"
        options={{
          href: null,
          title: 'Receiving',
          headerShown: false,
          tabBarIcon: ({ color, size, focused }) => (
            <MaterialCommunityIcons name={focused ? 'package-variant-closed' : 'package-variant'} color={color} size={size} />
          ),
        }}
      />
      <Tabs.Screen name="receive-coil" options={{ href: null, title: 'Receive coil', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="receiving-coil" options={{ href: null, title: 'Coil', headerShown: false }} />
      <Tabs.Screen name="receiving-edit" options={{ href: null, title: 'Edit coil', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="big-slitting" options={{ href: null, title: 'Big Slitting', headerShown: false }} />
      <Tabs.Screen name="slitting-record" options={{ href: null, title: 'Record outputs', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="big-slitting-operation" options={{ href: null, title: 'Operation', headerShown: false }} />
      <Tabs.Screen name="big-slitting-edit" options={{ href: null, title: 'Edit slitting', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="washing" options={{ href: null, title: 'Acid pickling / washing', headerShown: false }} />
      <Tabs.Screen name="washing-start" options={{ href: null, title: 'Start washing', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="washing-weigh" options={{ href: null, title: 'Weigh coil', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="washing-coil" options={{ href: null, title: 'Washed coil', headerShown: false }} />
      <Tabs.Screen name="washing-edit" options={{ href: null, title: 'Edit washed coil', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="rolling" options={{ href: null, title: 'Cold rolling', headerShown: false }} />
      <Tabs.Screen name="rolling-start" options={{ href: null, title: 'Start rolling', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="rolling-finish" options={{ href: null, title: 'Finish rolling', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="rolling-coil" options={{ href: null, title: 'Rolled coil', headerShown: false }} />
      <Tabs.Screen name="rolling-edit" options={{ href: null, title: 'Edit rolled coil', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="small-slitting" options={{ href: null, title: 'Small slitting', headerShown: false }} />
      <Tabs.Screen name="small-slitting-record" options={{ href: null, title: 'Record outputs', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="small-slitting-operation" options={{ href: null, title: 'Small slitting operation', headerShown: false }} />
      <Tabs.Screen name="small-slitting-edit" options={{ href: null, title: 'Edit small slitting', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="roles" options={{ href: null, title: 'Roles', headerShown: false }} />
      <Tabs.Screen name="role-edit" options={{ href: null, title: 'Role', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="users" options={{ href: null, title: 'Users', headerShown: false }} />
      <Tabs.Screen name="user-edit" options={{ href: null, title: 'User', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="opening-stock" options={{ href: null, title: 'Opening stock', headerShown: false }} />
      <Tabs.Screen name="slitting-planner" options={{ href: null, title: 'Slitting planner', headerShown: false }} />
      <Tabs.Screen name="opening-stock-items" options={{ href: null, title: 'Opening items', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="opening-stock-add" options={{ href: null, title: 'Add opening stock', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="molds" options={{ href: null, title: 'Molds', headerShown: false }} />
      <Tabs.Screen name="mold-edit" options={{ href: null, title: 'Mold', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="gauges" options={{ href: null, title: 'Gauges', headerShown: false }} />
      <Tabs.Screen name="gauge-edit" options={{ href: null, title: 'Gauge', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="manage-machines" options={{ href: null, title: 'Manage machines', headerShown: false }} />
      <Tabs.Screen name="machine-setup" options={{ href: null, title: 'Machine', headerShown: false }} />
      <Tabs.Screen name="machine-edit" options={{ href: null, title: 'Machine', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="pipe-machine" options={{ href: null, title: 'Pipe making', headerShown: false }} />
      <Tabs.Screen name="pipe-complete" options={{ href: null, title: 'End & complete', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="pipe-making" options={{ href: null, title: 'Pipe making', headerShown: false }} />
      <Tabs.Screen name="pipe-run" options={{ href: null, title: 'Pipe making', headerShown: false }} />
      <Tabs.Screen name="pipe-size" options={{ href: null, title: 'Inventory', headerShown: false }} />
      <Tabs.Screen name="pipe-bundle" options={{ href: null, title: 'Bundle', headerShown: false }} />
      <Tabs.Screen name="pipe-bundle-edit" options={{ href: null, title: 'Edit bundle', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="sales" options={{ href: null, title: 'Sales', headerShown: false }} />
      <Tabs.Screen name="sales-order" options={{ href: null, title: 'Order', headerShown: false }} />
      <Tabs.Screen name="order-edit" options={{ href: null, title: 'Order', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="short-orders" options={{ href: null, title: 'Short orders', headerShown: false }} />
      <Tabs.Screen name="customer-edit" options={{ href: null, title: 'Customer', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="prices" options={{ href: null, title: 'Prices', headerShown: false }} />
      <Tabs.Screen name="price-edit" options={{ href: null, title: 'Price', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="price-grid" options={{ href: null, title: 'Price grid', headerShown: false }} />
      <Tabs.Screen name="price-set" options={{ href: null, title: 'Set price', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="dispatch" options={{ href: null, title: 'Dispatch', headerShown: false }} />
      <Tabs.Screen name="dispatch-new" options={{ href: null, title: 'New dispatch', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="dispatch-detail" options={{ href: null, title: 'Dispatch', headerShown: false }} />
      <Tabs.Screen name="dispatch-challan" options={{ href: null, title: 'Challan', headerShown: false, tabBarStyle: { display: 'none' } }} />
      {/* ACT-001: Accounts (To invoice, Invoices) and one invoice or draft. */}
      <Tabs.Screen name="accounts" options={{ href: null, title: 'Accounts', headerShown: false }} />
      <Tabs.Screen name="invoice" options={{ href: null, title: 'Invoice', headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen
        name="settings"
        options={{
          title: t('tabs.settings'),
          tabBarIcon: ({ color, size, focused }) => (
            <MaterialCommunityIcons name={focused ? 'cog' : 'cog-outline'} color={color} size={size} />
          ),
        }}
      />
    </Tabs>
    </ViewAsFrame>
  );
}
