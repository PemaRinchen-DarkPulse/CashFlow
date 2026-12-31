import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { PlatformPressable } from 'expo-router/react-navigation';
import { ComponentProps, useEffect } from 'react';
import { ColorValue, View } from 'react-native';

import { Colors } from '@/constants/theme';
import { api, User } from '@/utils/api';
import { currentSession, forgetToken, rememberedToken, setSession } from '@/utils/session';

type IconName = ComponentProps<typeof Ionicons>['name'];

function tabIcon(outline: IconName, filled: IconName) {
  return function TabBarIcon({ color, focused, size }: { color: ColorValue; focused: boolean; size: number }) {
    return <Ionicons name={focused ? filled : outline} size={size} color={color as string} />;
  };
}

// A remembered sign-in comes straight here, so the server is asked about it afterwards.
async function confirmRestoredSession() {
  if (currentSession()) return;
  const token = await rememberedToken();
  if (!token) return;
  const result = await api<{ user: User }>('/api/auth/me', { token });
  // Signed out, or signed in again, while the answer was on its way.
  if (currentSession() || (await rememberedToken()) !== token) return;
  if (result.ok) setSession(token, result.data.user);
  // Left alone when the server is merely unreachable.
  else if (result.code === 'invalid_session' || result.code === 'no_session') {
    await forgetToken();
    router.replace('/');
  }
}

export default function TabsLayout() {
  useEffect(() => {
    confirmRestoredSession();
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: Colors.bg }}>
      <Tabs
        // The device's back button returns to the page you came from, not always to Home.
        backBehavior="history"
        screenOptions={{
          headerShown: false,
          // No grey press circle on Android: the purple icon already shows which tab is selected.
          tabBarButton: (props) => <PlatformPressable {...props} pressColor="transparent" />,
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
        {/* Opened from the side menu: they keep the dock, with no tab of their own in it. */}
        <Tabs.Screen name="shopping-list" options={{ href: null }} />
        <Tabs.Screen name="emergency-fund" options={{ href: null }} />
        <Tabs.Screen name="personal-saving" options={{ href: null }} />
        <Tabs.Screen name="family-support" options={{ href: null }} />
      </Tabs>
    </View>
  );
}
