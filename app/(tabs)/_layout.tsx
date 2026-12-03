import { Redirect, Tabs } from 'expo-router';
import { useEffect } from 'react';
import { BarChart3, Code2, Home, ListChecks, PlusCircle, UserRound } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeColors } from '../../constants/theme';
import { isSupabaseConfigured } from '../../lib/supabase';
import { syncUserDataFromCloud } from '../../services/syncService';
import { useStore } from '../../store/useStore';

export default function TabsLayout() {
  const hydrated = useStore(s => s.hydrated);
  const user = useStore(s => s.user);
  const insets = useSafeAreaInsets();
  const { C } = useThemeColors();

  useEffect(() => {
    if (hydrated && user && user.provider !== 'guest' && isSupabaseConfigured) {
      syncUserDataFromCloud(user.id).catch(() => {});
    }
  }, [hydrated, user?.id, user?.provider]);

  if (hydrated && !user) {
    return <Redirect href="/(auth)/login" />;
  }

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: {
          paddingTop: insets.top,
          backgroundColor: C.bg,
        },
        tabBarActiveTintColor: C.primary,
        tabBarInactiveTintColor: '#9295A0',
        tabBarStyle: {
          height: 60 + Math.max(insets.bottom, 10),
          paddingTop: 8,
          paddingBottom: Math.max(insets.bottom, 10),
          backgroundColor: C.card,
          borderTopColor: C.line,
        },
        tabBarLabelStyle: {
          fontSize: 9.5,
          fontWeight: '700',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color }) => <Home color={color} size={22} />,
        }}
      />
      <Tabs.Screen
        name="queue"
        options={{
          title: 'Queue',
          tabBarIcon: ({ color }) => <ListChecks color={color} size={22} />,
        }}
      />
      <Tabs.Screen
        name="add"
        options={{
          title: 'Add',
          tabBarIcon: ({ color }) => <PlusCircle color={color} size={25} />,
        }}
      />
      <Tabs.Screen
        name="leetcode"
        options={{
          title: 'LeetCode',
          tabBarIcon: ({ color }) => <Code2 color={color} size={22} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color }) => <UserRound color={color} size={22} />,
        }}
      />
      <Tabs.Screen
        name="stats"
        options={{
          title: 'Stats',
          tabBarIcon: ({ color }) => <BarChart3 color={color} size={22} />,
        }}
      />
    </Tabs>
  );
}
