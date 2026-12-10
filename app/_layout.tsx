import NetInfo from '@react-native-community/netinfo';
import * as Notifications from 'expo-notifications';
import { type ErrorBoundaryProps, Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { COLORS } from '../constants/topics';
import { useThemeColors } from '../constants/theme';
import { todayInTimeZone } from '../lib/dateOnly';
import { registerForNotifications } from '../lib/notifications';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { signOutAccount } from '../services/authService';
import { autoSyncSavedLeetCode } from '../services/leetcodeSyncService';
import { syncUserDataFromCloud } from '../services/syncService';
import { supabaseUserToProfile, useStore } from '../store/useStore';

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const handleRecoverLogin = async () => {
    try {
      await signOutAccount();
    } catch {
      // Ignore cleanup failures during crash recovery
    }
    router.replace('/(auth)/login');
  };

  return (
    <View style={eb.container}>
      <Text style={eb.badge}>MEMORY STACK RECOVERY</Text>
      <Text style={eb.title}>Something went wrong</Text>
      <Text style={eb.message}>
        {error?.message || 'An unexpected UI error occurred. Your saved data is safe.'}
      </Text>
      <Pressable style={eb.primary} onPress={retry}>
        <Text style={eb.primaryText}>Try Again</Text>
      </Pressable>
      <Pressable style={eb.secondary} onPress={handleRecoverLogin}>
        <Text style={eb.secondaryText}>Return to Login</Text>
      </Pressable>
    </View>
  );
}

export default function RootLayout() {
  const hydrated = useStore(s => s.hydrated);
  const hydrate = useStore(s => s.hydrate);
  const user = useStore(s => s.user);
  const revisions = useStore(s => s.revisions);
  const hour = useStore(s => s.notificationHour);
  const { dark, C: theme } = useThemeColors();

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  // Keep Supabase auth state & per-user store synchronized
  useEffect(() => {
    if (!isSupabaseConfigured) return;

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        if (useStore.getState().user && useStore.getState().user?.provider !== 'guest') {
          useStore.getState().signOut().catch(() => {});
        }
        return;
      }

      if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session?.user) {
        const profile = supabaseUserToProfile(session.user);
        const current = useStore.getState().user;
        if (!current || current.id !== profile.id) {
          useStore
            .getState()
            .switchToUser(profile, { seedDemo: false })
            .then(() => syncUserDataFromCloud(profile.id))
            .catch(() => {});
        }
      }
    });

    return () => {
      sub.subscription.unsubscribe();
    };
  }, []);

  // Auto-sync when connectivity returns on college Wi-Fi / mobile data
  useEffect(() => {
    if (!hydrated || !user || user.provider === 'guest' || !isSupabaseConfigured) return;

    const unsub = NetInfo.addEventListener(state => {
      if (state.isConnected && state.isInternetReachable !== false) {
        syncUserDataFromCloud(user.id).catch(() => {});
      }
    });

    return () => {
      unsub();
    };
  }, [hydrated, user]);

  // Auto-sync saved LeetCode account whenever app opens or returns to foreground
  useEffect(() => {
    if (!hydrated || !user?.id) return;
    autoSyncSavedLeetCode(user.id).catch(() => {});

    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        autoSyncSavedLeetCode(user.id).catch(() => {});
      }
    });

    return () => {
      sub.remove();
    };
  }, [hydrated, user?.id]);

  // Notifications for signed-in user only
  useEffect(() => {
    if (!hydrated || !user) return;
    const today = todayInTimeZone();
    const due = revisions.filter(x => x.status !== 'completed' && x.due_date <= today);
    registerForNotifications(hour, due.length, due[0]?.id).catch(() => {});

    const sub = Notifications.addNotificationResponseReceivedListener(response => {
      if (!useStore.getState().user) {
        router.replace('/(auth)/login');
        return;
      }
      const id = response.notification.request.content.data?.revisionId;
      if (typeof id === 'string' && id) {
        router.push(`/revision/${id}/review`);
      } else {
        router.push('/(tabs)/queue');
      }
    });

    return () => sub.remove();
  }, [hydrated, user, hour, revisions]);

  if (!hydrated) {
    return (
      <View style={eb.loading}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: theme.card },
          headerTintColor: theme.ink,
          headerShadowVisible: false,
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="auth/callback" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="revision/[id]" options={{ headerShown: false }} />
      </Stack>
    </SafeAreaProvider>
  );
}

const eb = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.bg,
  },
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  badge: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    color: COLORS.primary,
    marginBottom: 8,
  },
  title: {
    fontSize: 22,
    fontWeight: '900',
    color: COLORS.ink,
    marginBottom: 8,
    textAlign: 'center',
  },
  message: {
    fontSize: 13,
    color: COLORS.muted,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 22,
  },
  primary: {
    width: '100%',
    height: 48,
    borderRadius: 12,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  primaryText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '800',
  },
  secondary: {
    width: '100%',
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: {
    color: COLORS.ink,
    fontSize: 14,
    fontWeight: '700',
  },
});
