import * as AuthSession from 'expo-auth-session';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { getTurnstileConfig } from '../lib/turnstile';
import { localUserIdFromEmail } from '../lib/userStorageKeys';
import {
  DEMO_GUEST_USER,
  supabaseUserToProfile,
  useStore,
} from '../store/useStore';
import { clearRevisionMemoryCache } from './revisionService';
import { syncUserDataFromCloud } from './syncService';
import type { UserProfile } from '../types';

WebBrowser.maybeCompleteAuthSession();

export function getGoogleRedirectUri(): string {
  return AuthSession.makeRedirectUri({
    scheme: 'memorystack',
    path: 'auth/callback',
  });
}

export interface AuthResult {
  ok: boolean;
  user?: UserProfile;
  cancelled?: boolean;
  needsEmailConfirmation?: boolean;
  error?: string;
}

export function extractAuthParamsFromUrl(url: string): {
  code?: string;
  accessToken?: string;
  refreshToken?: string;
  error?: string;
} {
  try {
    const parsed = Linking.parse(url);
    const query = parsed.queryParams ?? {};
    const hashIndex = url.indexOf('#');
    const hashParams: Record<string, string> = {};
    if (hashIndex !== -1) {
      const fragment = url.slice(hashIndex + 1);
      for (const pair of fragment.split('&')) {
        const [k, v] = pair.split('=');
        if (k) {
          hashParams[decodeURIComponent(k)] = v ? decodeURIComponent(v.replace(/\+/g, ' ')) : '';
        }
      }
    }

    const pick = (key: string): string | undefined => {
      const qVal = query[key];
      if (typeof qVal === 'string' && qVal) return qVal;
      if (hashParams[key]) return hashParams[key];
      return undefined;
    };

    return {
      code: pick('code'),
      accessToken: pick('access_token'),
      refreshToken: pick('refresh_token'),
      error: pick('error_description') || pick('error'),
    };
  } catch {
    return {};
  }
}

export async function finalizeAuthenticatedUser(profile: UserProfile): Promise<UserProfile> {
  clearRevisionMemoryCache();
  await useStore.getState().switchToUser(profile, { seedDemo: false });
  // Sync user's isolated cloud data in the background without blocking login navigation
  syncUserDataFromCloud(profile.id).catch(() => {});
  return profile;
}

export async function completeOAuthFromUrl(url: string): Promise<AuthResult> {
  if (!isSupabaseConfigured) {
    return { ok: false, error: 'Cloud authentication is not configured (.env missing).' };
  }
  const params = extractAuthParamsFromUrl(url);
  if (params.error) {
    return { ok: false, error: params.error };
  }

  try {
    if (params.code) {
      const { data, error } = await supabase.auth.exchangeCodeForSession(params.code);
      if (error) return { ok: false, error: error.message };
      if (data.session?.user) {
        const profile = await finalizeAuthenticatedUser(supabaseUserToProfile(data.session.user));
        return { ok: true, user: profile };
      }
    } else if (params.accessToken && params.refreshToken) {
      const { data, error } = await supabase.auth.setSession({
        access_token: params.accessToken,
        refresh_token: params.refreshToken,
      });
      if (error) return { ok: false, error: error.message };
      if (data.session?.user) {
        const profile = await finalizeAuthenticatedUser(supabaseUserToProfile(data.session.user));
        return { ok: true, user: profile };
      }
    }

    const { data: sessionCheck } = await supabase.auth.getSession();
    if (sessionCheck.session?.user) {
      const profile = await finalizeAuthenticatedUser(
        supabaseUserToProfile(sessionCheck.session.user)
      );
      return { ok: true, user: profile };
    }

    return { ok: false, error: 'Google sign-in did not return an active session.' };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : 'Unable to complete Google sign-in.',
    };
  }
}

export async function signInWithGoogle(): Promise<AuthResult> {
  if (!isSupabaseConfigured) {
    return {
      ok: false,
      error:
        'Google Sign-In requires Supabase URL & publishable key in .env and Google OAuth enabled in Supabase Auth.',
    };
  }

  try {
    const redirectTo = getGoogleRedirectUri();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        skipBrowserRedirect: true,
        queryParams: {
          prompt: 'select_account',
          access_type: 'offline',
        },
      },
    });

    if (error) {
      return { ok: false, error: error.message };
    }
    if (!data?.url) {
      return { ok: false, error: 'Could not start Google authentication flow.' };
    }

    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (result.type === 'cancel' || result.type === 'dismiss') {
      return { ok: false, cancelled: true };
    }
    if (result.type === 'success' && result.url) {
      return await completeOAuthFromUrl(result.url);
    }

    return { ok: false, error: 'Google sign-in was interrupted.' };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : 'Google sign-in failed. Please try again.',
    };
  }
}

export async function signInWithEmail(
  email: string,
  password: string,
  captchaToken?: string | null
): Promise<AuthResult> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanCaptcha = captchaToken?.trim();

  if (isSupabaseConfigured) {
    if (getTurnstileConfig().enabled && !cleanCaptcha) {
      return { ok: false, error: 'Please complete the human verification check.' };
    }
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
        options: cleanCaptcha ? { captchaToken: cleanCaptcha } : undefined,
      });
      if (error) return { ok: false, error: error.message };
      if (!data.user || !data.session) {
        return { ok: false, error: 'Verify your email or check your credentials.' };
      }
      const profile = await finalizeAuthenticatedUser(supabaseUserToProfile(data.user));
      return { ok: true, user: profile };
    } catch (e) {
      return {
        ok: false,
        error: e instanceof Error ? e.message : 'Network error during sign in.',
      };
    }
  }

  // Offline / local isolated account keyed deterministically by email
  const localProfile: UserProfile = {
    id: localUserIdFromEmail(cleanEmail),
    email: cleanEmail,
    name: cleanEmail.split('@')[0].charAt(0).toUpperCase() + cleanEmail.split('@')[0].slice(1),
    provider: 'email',
  };
  clearRevisionMemoryCache();
  await useStore.getState().switchToUser(localProfile, { seedDemo: false });
  return { ok: true, user: localProfile };
}

export async function signUpWithEmail(
  fullName: string,
  email: string,
  password: string,
  captchaToken?: string | null
): Promise<AuthResult> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = fullName.trim();
  const cleanCaptcha = captchaToken?.trim();

  if (isSupabaseConfigured) {
    if (getTurnstileConfig().enabled && !cleanCaptcha) {
      return { ok: false, error: 'Please complete the human verification check.' };
    }
    try {
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          data: { full_name: cleanName },
          emailRedirectTo: getGoogleRedirectUri(),
          ...(cleanCaptcha ? { captchaToken: cleanCaptcha } : {}),
        },
      });
      if (error) return { ok: false, error: error.message };
      if (data.user && !data.session) {
        return {
          ok: true,
          needsEmailConfirmation: true,
        };
      }
      if (data.user && data.session) {
        const profile = await finalizeAuthenticatedUser(supabaseUserToProfile(data.user));
        return { ok: true, user: profile };
      }
      return { ok: false, error: 'Could not complete registration.' };
    } catch (e) {
      return {
        ok: false,
        error: e instanceof Error ? e.message : 'Network error during sign up.',
      };
    }
  }

  const localProfile: UserProfile = {
    id: localUserIdFromEmail(cleanEmail),
    email: cleanEmail,
    name: cleanName,
    provider: 'email',
  };
  clearRevisionMemoryCache();
  await useStore.getState().switchToUser(localProfile, { seedDemo: false });
  return { ok: true, user: localProfile };
}

export async function signInAsDemoGuest(): Promise<UserProfile> {
  clearRevisionMemoryCache();
  await useStore.getState().switchToUser(DEMO_GUEST_USER, { seedDemo: true });
  return DEMO_GUEST_USER;
}

export async function signOutAccount(): Promise<void> {
  clearRevisionMemoryCache();
  await useStore.getState().signOut();
}
