import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { Eye, EyeOff, LogIn, ShieldCheck, Sparkles, UserCheck, UserPlus } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS as C } from '../../constants/topics';
import { isSupabaseConfigured } from '../../lib/supabase';
import { getTurnstileConfig } from '../../lib/turnstile';
import { TurnstileWidget } from '../../components/TurnstileWidget';
import {
  signInAsDemoGuest,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '../../services/authService';

export default function Login() {
  const [isSignUp, setIsSignUp] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const turnstileEnabled = isSupabaseConfigured && getTurnstileConfig().enabled;

  const handleGoogleLogin = async () => {
    if (loading || googleLoading) return;
    setGoogleLoading(true);
    try {
      const res = await signInWithGoogle();
      if (res.cancelled) return;
      if (!res.ok) {
        Alert.alert('Google Sign-In', res.error || 'Could not complete Google sign-in.');
        return;
      }
      router.replace('/(tabs)');
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleGuestLogin = async () => {
    if (loading || googleLoading) return;
    await signInAsDemoGuest();
    router.replace('/(tabs)');
  };

  const handleAuth = async () => {
    if (loading || googleLoading) return;
    const trimmedEmail = email.trim();
    const trimmedPass = password.trim();
    const trimmedName = fullName.trim();

    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      return Alert.alert('Invalid Email', 'Please enter a valid email address.');
    }
    if (trimmedPass.length < 6) {
      return Alert.alert('Password too short', 'Password must be at least 6 characters.');
    }
    if (isSignUp && !trimmedName) {
      return Alert.alert('Name Required', 'Please enter your full name.');
    }
    if (turnstileEnabled && !captchaToken) {
      return Alert.alert('Verification Required', 'Please complete the "I am not a robot" check first.');
    }

    setLoading(true);
    try {
      const res = isSignUp
        ? await signUpWithEmail(trimmedName, trimmedEmail, trimmedPass, captchaToken)
        : await signInWithEmail(trimmedEmail, trimmedPass, captchaToken);

      if (!res.ok) {
        return Alert.alert(isSignUp ? 'Sign Up Failed' : 'Sign In Failed', res.error || 'Try again.');
      }

      if (res.needsEmailConfirmation) {
        setIsSignUp(false);
        return Alert.alert(
          'Verify Your Email',
          'We sent a confirmation link to your email. Confirm it, then sign in with your password or Google.'
        );
      }

      if (isSignUp) {
        Alert.alert('Account Created', 'Welcome to MemoryStack! Your personal revision stack is ready.');
      }
      router.replace('/(tabs)');
    } finally {
      setLoading(false);
      // Turnstile tokens are single-use; reset after each submission attempt
      if (turnstileEnabled) {
        setCaptchaToken(null);
        setTurnstileResetKey(k => k + 1);
      }
    }
  };

  const anyBusy = loading || googleLoading;
  const insets = useSafeAreaInsets();

  const switchAuthMode = (signUp: boolean) => {
    setIsSignUp(signUp);
    if (turnstileEnabled) {
      setCaptchaToken(null);
      setTurnstileResetKey(k => k + 1);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={s.screen}
    >
      <ScrollView
        contentContainerStyle={[
          s.scrollContent,
          { paddingTop: Math.max(insets.top, 20), paddingBottom: Math.max(insets.bottom, 24) },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Background Ambient Glow */}
        <View style={s.orb} />

        {/* Branding */}
        <View style={s.brandWrap}>
          <View style={s.logoBadge}>
            <Text style={s.logoBadgeText}>MS</Text>
          </View>
          <Text style={s.appName}>
            Memory<Text style={{ color: '#9D88FF' }}>Stack</Text>
          </Text>
          <Text style={s.appTag}>AI Spaced Repetition for DSA</Text>
        </View>

        {/* Auth Card */}
        <View style={s.card}>
          {/* Continue with Google (Primary One-Tap Account Selector) */}
          <Pressable
            style={[s.googleButton, anyBusy && { opacity: 0.75 }]}
            onPress={handleGoogleLogin}
            disabled={anyBusy}
          >
            {googleLoading ? (
              <ActivityIndicator color="#0F172A" size="small" />
            ) : (
              <>
                <View style={s.googleBadge}>
                  <Text style={s.googleBadgeLetter}>G</Text>
                </View>
                <Text style={s.googleButtonText}>Continue with Google</Text>
              </>
            )}
          </Pressable>

          <View style={s.isolatedNote}>
            <ShieldCheck size={14} color="#34D399" style={{ marginRight: 6 }} />
            <Text style={s.isolatedNoteText}>
              Each account has its own private cloud & isolated device cache
            </Text>
          </View>

          <View style={s.dividerRow}>
            <View style={s.dividerLine} />
            <Text style={s.dividerText}>OR USE EMAIL</Text>
            <View style={s.dividerLine} />
          </View>

          {/* Segmented Tab Controls */}
          <View style={s.tabRow}>
            <Pressable
              style={[s.tabButton, !isSignUp && s.activeTab]}
              onPress={() => switchAuthMode(false)}
            >
              <LogIn size={16} color={!isSignUp ? '#fff' : '#64748B'} style={{ marginRight: 6 }} />
              <Text style={[s.tabText, !isSignUp && s.activeTabText]}>Sign In</Text>
            </Pressable>
            <Pressable
              style={[s.tabButton, isSignUp && s.activeTab]}
              onPress={() => switchAuthMode(true)}
            >
              <UserPlus size={16} color={isSignUp ? '#fff' : '#64748B'} style={{ marginRight: 6 }} />
              <Text style={[s.tabText, isSignUp && s.activeTabText]}>Create Account</Text>
            </Pressable>
          </View>

          <Text style={s.formTitle}>{isSignUp ? 'Join MemoryStack' : 'Welcome back'}</Text>
          <Text style={s.formSubtitle}>
            {isSignUp
              ? 'Create your personal account to keep your problems & revisions saved.'
              : 'Sign in to load your saved DSA stack and today’s queue.'}
          </Text>

          {isSignUp && (
            <View style={s.inputGroup}>
              <Text style={s.inputLabel}>FULL NAME</Text>
              <TextInput
                style={s.input}
                value={fullName}
                onChangeText={setFullName}
                placeholder="e.g. Akash Sharma"
                placeholderTextColor="#94A3B8"
                autoCapitalize="words"
              />
            </View>
          )}

          <View style={s.inputGroup}>
            <Text style={s.inputLabel}>EMAIL ADDRESS</Text>
              <TextInput
                style={s.input}
                value={email}
                onChangeText={setEmail}
                placeholder="you@example.com"
                placeholderTextColor="#94A3B8"
                autoCapitalize="none"
                keyboardType="email-address"
              />
          </View>

          <View style={s.inputGroup}>
            <Text style={s.inputLabel}>PASSWORD</Text>
            <View style={s.passwordWrap}>
              <TextInput
                style={[s.input, { paddingRight: 48 }]}
                value={password}
                onChangeText={setPassword}
                placeholder="At least 6 characters"
                placeholderTextColor="#94A3B8"
                secureTextEntry={!showPassword}
                autoCapitalize="none"
              />
              <Pressable
                style={s.eyeButton}
                onPress={() => setShowPassword(!showPassword)}
                hitSlop={8}
              >
                {showPassword ? (
                  <EyeOff size={20} color="#64748B" />
                ) : (
                  <Eye size={20} color="#64748B" />
                )}
              </Pressable>
            </View>
          </View>

          {turnstileEnabled && (
            <TurnstileWidget
              resetKey={turnstileResetKey}
              onTokenChange={setCaptchaToken}
            />
          )}

          <Pressable
            style={[s.primaryButton, anyBusy && { opacity: 0.8 }]}
            onPress={handleAuth}
            disabled={anyBusy}
          >
            {loading ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <Text style={s.primaryButtonText}>
                {isSignUp ? 'Create My Account →' : 'Sign In →'}
              </Text>
            )}
          </Pressable>

          <View style={s.dividerRow}>
            <View style={s.dividerLine} />
            <Text style={s.dividerText}>SANDBOX PREVIEW</Text>
            <View style={s.dividerLine} />
          </View>

          <Pressable style={s.guestButton} onPress={handleGuestLogin} disabled={anyBusy}>
            <Sparkles size={18} color={C.primary} style={{ marginRight: 8 }} />
            <Text style={s.guestButtonText}>⚡ Guest Demo (Offline sample data)</Text>
          </Pressable>
        </View>

        {/* Status Footer */}
        <View style={s.footer}>
          <UserCheck size={14} color="#64748B" style={{ marginRight: 6 }} />
          <Text style={s.footerText}>
            {isSupabaseConfigured
              ? 'Cloud sync & multi-user accounts active'
              : 'Offline isolated accounts active (configure .env for cloud)'}
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#0B0F19',
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
    paddingVertical: 42,
  },
  orb: {
    position: 'absolute',
    width: 320,
    height: 320,
    borderRadius: 160,
    backgroundColor: '#40339A',
    top: -100,
    right: -80,
    opacity: 0.5,
  },
  brandWrap: {
    alignItems: 'center',
    marginBottom: 24,
  },
  logoBadge: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
    shadowColor: C.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.4,
    shadowRadius: 16,
    elevation: 8,
  },
  logoBadgeText: {
    color: '#fff',
    fontSize: 21,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  appName: {
    fontSize: 30,
    fontWeight: '900',
    color: '#fff',
    letterSpacing: -0.8,
  },
  appTag: {
    fontSize: 13,
    color: '#94A3B8',
    fontWeight: '600',
    marginTop: 4,
  },
  card: {
    backgroundColor: '#151C2E',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 24,
    padding: 22,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 10,
  },
  googleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    height: 52,
    borderRadius: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 4,
  },
  googleBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  googleBadgeLetter: {
    fontSize: 14,
    fontWeight: '900',
    color: '#2563EB',
  },
  googleButtonText: {
    color: '#0F172A',
    fontSize: 15,
    fontWeight: '800',
  },
  isolatedNote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
  },
  isolatedNoteText: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '600',
  },
  tabRow: {
    flexDirection: 'row',
    backgroundColor: '#0F172A',
    borderRadius: 14,
    padding: 4,
    marginBottom: 18,
  },
  tabButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 10,
  },
  activeTab: {
    backgroundColor: C.primary,
  },
  tabText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748B',
  },
  activeTabText: {
    color: '#fff',
  },
  formTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: '#fff',
    marginBottom: 4,
  },
  formSubtitle: {
    fontSize: 12,
    color: '#94A3B8',
    marginBottom: 16,
    lineHeight: 18,
  },
  inputGroup: {
    marginBottom: 14,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#94A3B8',
    letterSpacing: 0.8,
    marginBottom: 6,
  },
  input: {
    height: 50,
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 12,
    paddingHorizontal: 16,
    color: '#F8FAFC',
    fontSize: 14,
  },
  passwordWrap: {
    position: 'relative',
    justifyContent: 'center',
  },
  eyeButton: {
    position: 'absolute',
    right: 14,
    height: 50,
    justifyContent: 'center',
    alignItems: 'center',
  },
  primaryButton: {
    backgroundColor: C.primary,
    borderRadius: 14,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
    shadowColor: C.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 6,
  },
  primaryButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '800',
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 16,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#1E293B',
  },
  dividerText: {
    marginHorizontal: 12,
    color: '#64748B',
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  guestButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#334155',
    backgroundColor: '#0F172A',
  },
  guestButtonText: {
    color: '#F1F5F9',
    fontSize: 13,
    fontWeight: '700',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 22,
  },
  footerText: {
    color: '#64748B',
    fontSize: 11.5,
    fontWeight: '600',
  },
});
