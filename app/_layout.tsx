import { PlusJakartaSans_400Regular } from '@expo-google-fonts/plus-jakarta-sans/400Regular';
import { PlusJakartaSans_500Medium } from '@expo-google-fonts/plus-jakarta-sans/500Medium';
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import { PlusJakartaSans_800ExtraBold } from '@expo-google-fonts/plus-jakarta-sans/800ExtraBold';
import { useFonts } from 'expo-font';
import { router, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { AppProviders } from '@/components/layout/AppProviders';
import { queryClient } from '@/config/queryClient';
import {
  getCurrentAccessToken,
  mapSupabaseUser,
  signOutSession,
} from '@/features/authentication/services';
import { setAuthTokenProvider, setSessionExpiredHandler } from '@/services/api';
import { supabase } from '@/services/supabase';
import { useUiStore } from '@/stores';
import { lightColors } from '@/theme';

void SplashScreen.preventAutoHideAsync();

function AuthSessionBootstrap() {
  const setAuthenticatedUser = useUiStore((state) => state.setAuthenticatedUser);
  const clearSession = useUiStore((state) => state.clearSession);
  const activeUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    const applySessionUser = async (user: Parameters<typeof mapSupabaseUser>[0] | null) => {
      const nextUserId = user?.id ?? null;
      const prevUserId = activeUserIdRef.current;

      if (prevUserId && nextUserId !== prevUserId) {
        await queryClient.cancelQueries();
        queryClient.clear();
        void supabase.removeAllChannels();
        clearSession();
      }

      activeUserIdRef.current = nextUserId;

      if (user) {
        setAuthenticatedUser(mapSupabaseUser(user));
      } else {
        await queryClient.cancelQueries();
        queryClient.clear();
        void supabase.removeAllChannels();
        clearSession();
      }
    };

    setAuthTokenProvider(getCurrentAccessToken);
    setSessionExpiredHandler(async () => {
      try {
        await signOutSession();
      } finally {
        activeUserIdRef.current = null;
        await queryClient.cancelQueries();
        queryClient.clear();
        void supabase.removeAllChannels();
        clearSession();
        router.replace('/(auth)/login');
      }
    });

    let active = true;

    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        void applySessionUser(data.session?.user ?? null);
      })
      .catch(() => {
        if (active) {
          activeUserIdRef.current = null;
          clearSession();
        }
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      void applySessionUser(session?.user ?? null);
    });

    const appStateSub =
      Platform.OS !== 'web'
        ? AppState.addEventListener('change', (nextState) => {
            if (nextState === 'active') {
              void supabase.auth.startAutoRefresh();
            } else {
              void supabase.auth.stopAutoRefresh();
            }
          })
        : null;

    return () => {
      active = false;
      subscription.unsubscribe();
      appStateSub?.remove();
      setAuthTokenProvider(null);
      setSessionExpiredHandler(null);
    };
  }, [clearSession, setAuthenticatedUser]);

  return null;
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      void SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <AppProviders>
      <AuthSessionBootstrap />
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: lightColors.background },
          animation: 'fade',
        }}
      />
    </AppProviders>
  );
}
