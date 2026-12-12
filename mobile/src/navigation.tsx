import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackNavigationOptions } from '@react-navigation/native-stack';
import { Text, View } from 'react-native';
import { useAuth } from './auth';
import { useReduceMotion } from './hooks';
import type { AllocationStackParams, MoreStackParams, SessionStackParams, StaffStackParams } from './nav-types';
import MoreScreen from './screens/MoreScreen';
import LoginScreen from './screens/LoginScreen';
import MyDutiesScreen from './screens/MyDutiesScreen';
import { placeholder } from './screens/Placeholder';
import AllocationHomeScreen from './screens/allocation/AllocationHomeScreen';
import GenerateCompareScreen from './screens/allocation/GenerateCompareScreen';
import AllocationRosterPickerScreen from './screens/allocation/AllocationRosterPickerScreen';
import ReplacementScreen from './screens/allocation/ReplacementScreen';
import WhatIfScreen from './screens/allocation/WhatIfScreen';
import RoomFormScreen from './screens/sessions/RoomFormScreen';
import RoomListScreen from './screens/sessions/RoomListScreen';
import SessionFormScreen from './screens/sessions/SessionFormScreen';
import SessionListScreen from './screens/sessions/SessionListScreen';
import GapFormScreen from './screens/staff/GapFormScreen';
import StaffDetailScreen from './screens/staff/StaffDetailScreen';
import StaffFormScreen from './screens/staff/StaffFormScreen';
import StaffListScreen from './screens/staff/StaffListScreen';
import { colors, fonts } from './theme';

const Tab = createBottomTabNavigator();
const StaffStack = createNativeStackNavigator<StaffStackParams>();
const SessionStack = createNativeStackNavigator<SessionStackParams>();
const MoreStack = createNativeStackNavigator<MoreStackParams>();
const AllocationStackNavigator = createNativeStackNavigator<AllocationStackParams>();

const navTheme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: colors.bg, card: colors.surface, text: colors.ink, border: colors.line, primary: colors.navy },
};

// Selected tab: navy label with a 3 px navy bar above it.
function tabIcon({ focused }: { focused: boolean }) {
  return <View style={{ height: 3, width: 28, backgroundColor: focused ? colors.navy : 'transparent', marginBottom: 2 }} />;
}

const tabOptions = {
  headerShown: false,
  tabBarActiveTintColor: colors.navy,
  tabBarInactiveTintColor: colors.muted,
  tabBarLabelStyle: { fontFamily: fonts.sansMedium, fontSize: 12 },
  tabBarStyle: { backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.line },
  tabBarIcon: tabIcon,
} as const;

// Navy app bar with the title in the display face. The first screen of each tab has no bar.
function useStackOptions(): NativeStackNavigationOptions {
  const reduce = useReduceMotion();
  return {
    headerStyle: { backgroundColor: colors.navy },
    headerTintColor: colors.onNavy,
    headerShadowVisible: false,
    headerBackButtonDisplayMode: 'minimal',
    headerTitle: ({ children }) => (
      <Text style={{ fontFamily: fonts.display, fontSize: 22, color: colors.onNavy, textTransform: 'uppercase', letterSpacing: 0.4 }}>{children}</Text>
    ),
    contentStyle: { backgroundColor: colors.bg },
    animation: reduce ? 'none' : 'slide_from_right',
    animationDuration: 240,
  };
}

function StaffTab() {
  const options = useStackOptions();
  return (
    <StaffStack.Navigator screenOptions={options}>
      <StaffStack.Screen name="StaffList" component={StaffListScreen} options={{ headerShown: false }} />
      <StaffStack.Screen name="StaffDetail" component={StaffDetailScreen} options={{ title: 'Staff' }} />
      <StaffStack.Screen name="StaffForm" component={StaffFormScreen} options={{ title: 'Staff' }} />
      <StaffStack.Screen name="GapForm" component={GapFormScreen} options={{ title: 'Staff' }} />
    </StaffStack.Navigator>
  );
}

function SessionsTab() {
  const options = useStackOptions();
  return (
    <SessionStack.Navigator screenOptions={options}>
      <SessionStack.Screen name="SessionList" component={SessionListScreen} options={{ headerShown: false }} />
      <SessionStack.Screen name="SessionForm" component={SessionFormScreen} options={{ title: 'Sessions' }} />
      <SessionStack.Screen name="RoomList" component={RoomListScreen} options={{ title: 'Sessions' }} />
      <SessionStack.Screen name="RoomForm" component={RoomFormScreen} options={{ title: 'Rooms' }} />
    </SessionStack.Navigator>
  );
}

function AllocationStack() {
  const options = useStackOptions();
  return (
    <AllocationStackNavigator.Navigator screenOptions={options}>
      <AllocationStackNavigator.Screen
        name="AllocationRosterPicker"
        component={AllocationRosterPickerScreen}
        options={{ headerShown: false }}
      />
      <AllocationStackNavigator.Screen
        name="AllocationHome"
        component={AllocationHomeScreen}
        options={{ title: 'Duty allocation' }}
      />
      <AllocationStackNavigator.Screen
        name="GenerateCompare"
        component={GenerateCompareScreen}
        options={{ title: 'Generate and compare' }}
      />
      <AllocationStackNavigator.Screen
        name="WhatIf"
        component={WhatIfScreen}
        options={{ title: 'What-if simulation' }}
      />
      <AllocationStackNavigator.Screen
        name="Replacement"
        component={ReplacementScreen}
        options={{ title: 'Find best replacement' }}
      />
    </AllocationStackNavigator.Navigator>
  );
}

function MoreTab() {
  const options = useStackOptions();
  return (
    <MoreStack.Navigator screenOptions={options}>
      <MoreStack.Screen name="MoreHome" component={MoreScreen} options={{ headerShown: false }} />
      <MoreStack.Screen name="DutyAllocation" component={AllocationStack} options={{ headerShown: false }} />
    </MoreStack.Navigator>
  );
}

const Roster = placeholder('Roster', 'Coordinator', 'Import a timetable to start a roster.');
const Reports = placeholder('Reports', 'Coordinator', 'Workload reports will appear here.');
const Notices = placeholder('Notices', 'Staff', 'You will be told here when a duty changes.');

function CoordinatorTabs() {
  return (
    <Tab.Navigator screenOptions={tabOptions}>
      <Tab.Screen name="Roster" component={Roster} />
      <Tab.Screen name="Staff" component={StaffTab} />
      <Tab.Screen name="Sessions" component={SessionsTab} />
      <Tab.Screen name="Reports" component={Reports} />
      <Tab.Screen name="More" component={MoreTab} />
    </Tab.Navigator>
  );
}

function StaffTabs() {
  return (
    <Tab.Navigator screenOptions={tabOptions}>
      <Tab.Screen name="My duties" component={MyDutiesScreen} />
      <Tab.Screen name="Notices" component={Notices} />
      <Tab.Screen name="More" component={MoreScreen} />
    </Tab.Navigator>
  );
}

export default function Navigation() {
  const { user } = useAuth();
  return (
    <NavigationContainer theme={navTheme}>
      {!user ? <LoginScreen /> : user.role === 'coordinator' ? <CoordinatorTabs /> : <StaffTabs />}
    </NavigationContainer>
  );
}
