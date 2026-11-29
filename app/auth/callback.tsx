import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { COLORS as C } from '../../constants/topics';
import { completeOAuthFromUrl } from '../../services/authService';
import { useStore } from '../../store/useStore';

export default function AuthCallback() {
  const incomingUrl = Linking.useURL();
  const [statusText, setStatusText] = useState('Completing Google sign-in...');

  useEffect(() => {
    let active = true;

    async function handleCallback() {
      const currentUser = useStore.getState().user;
      if (currentUser) {
        router.replace('/(tabs)');
        return;
      }

      const urlToUse = incomingUrl || (await Linking.getInitialURL());
      if (urlToUse) {
        const res = await completeOAuthFromUrl(urlToUse);
        if (!active) return;
        if (res.ok) {
          router.replace('/(tabs)');
          return;
        }
        setStatusText(res.error || 'Could not sign in with Google.');
        setTimeout(() => {
          if (active) router.replace('/(auth)/login');
        }, 1200);
        return;
      }

      if (active) {
        router.replace('/(auth)/login');
      }
    }

    handleCallback().catch(() => {
      if (active) router.replace('/(auth)/login');
    });

    return () => {
      active = false;
    };
  }, [incomingUrl]);

  return (
    <View style={s.container}>
      <ActivityIndicator size="large" color={C.primary} />
      <Text style={s.text}>{statusText}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0B0F19',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  text: {
    marginTop: 16,
    fontSize: 14,
    fontWeight: '600',
    color: '#CBD5E1',
    textAlign: 'center',
  },
});
