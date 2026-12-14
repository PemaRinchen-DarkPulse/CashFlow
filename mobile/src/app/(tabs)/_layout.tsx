import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router/js-tabs';
import { ComponentProps } from 'react';
import { ColorValue, View } from 'react-native';

import { Colors } from '@/constants/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

function tabIcon(outline: IconName, filled: IconName) {
  return function TabBarIcon({ color, focused, size }: { color: ColorValue; focused: boolean; size: number }) {
    return <Ionicons name={focused ? filled : outline} size={size} color={color as string} />;
  };
}

export default function TabsLayout() {
  return (
    <View style={{ flex: 1, backgroundColor: Colors.bg }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: Colors.purple,
          tabBarInactiveTintColor: Colors.inactive,
          tabBarLabelStyle: { fontSize: 11 },
          tabBarStyle: {
            backgroundColor: Colors.card,
            borderTopWidth: 0,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            elevation: 12,
          },
        }}>
        <Tabs.Screen name="home" options={{ title: 'Home', tabBarIcon: tabIcon('home-outline', 'home') }} />
        <Tabs.Screen name="budget" options={{ title: 'Budget', tabBarIcon: tabIcon('pie-chart-outline', 'pie-chart') }} />
        <Tabs.Screen
          name="transaction"
          options={{ title: 'Transaction', tabBarIcon: tabIcon('swap-horizontal-outline', 'swap-horizontal') }}
        />
        <Tabs.Screen name="goals" options={{ title: 'Ledger', tabBarIcon: tabIcon('wallet-outline', 'wallet') }} />
        <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: tabIcon('person-outline', 'person') }} />
      </Tabs>
    </View>
  );
}
