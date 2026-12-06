import React, { useState } from 'react';
import { Platform } from 'react-native';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Snackbar } from 'react-native-paper';
import { LoginScreen } from '@/features/authentication/components';
import type { LoginFormValues } from '@/features/authentication/schemas';
import { signInWithEmailPassword } from '@/features/authentication/services';
import { useAppTheme } from '@/hooks';
import { supabase } from '@/services/supabase';
import { useUiStore } from '@/stores';

function isLandingDemoEnvironment(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return false;
  }
  try {
    if (window.self !== window.top) {
      return true;
    }
    return new URLSearchParams(window.location.search).get('demo') === '1';
  } catch {
    return true;
  }
}

export default function LoginRoute() {
  const { tokens } = useAppTheme();
  const queryClient = useQueryClient();
  const setAuthenticatedUser = useUiStore((state) => state.setAuthenticatedUser);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; isError: boolean } | null>(null);
  const showDemoDefaults = isLandingDemoEnvironment();

  const handleLoginSubmit = async (values: LoginFormValues) => {
    setIsSubmitting(true);
    setFeedback(null);
    try {
      await queryClient.cancelQueries();
      queryClient.clear();
      void supabase.removeAllChannels();
      const { user } = await signInWithEmailPassword(values.identifier, values.password);
      setAuthenticatedUser(user);
      router.replace('/(tabs)');
    } catch (error) {
      setFeedback({
        message:
          error instanceof Error ? error.message : 'No pudimos iniciar sesión. Intenta de nuevo.',
        isError: true,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <LoginScreen
        onBackPress={() => router.back()}
        onSubmit={handleLoginSubmit}
        isSubmitting={isSubmitting}
        defaultIdentifier={showDemoDefaults ? 'demo@nemipay.mx' : ''}
        defaultPassword={showDemoDefaults ? '12345678' : ''}
        onForgotPasswordPress={() => {
          setFeedback({
            message: 'Usa las credenciales de acceso de tu comercio para entrar.',
            isError: false,
          });
        }}
        onGooglePress={() => {
          setFeedback({
            message: 'Inicio de sesión con Google disponible próximamente.',
            isError: false,
          });
        }}
        onRegisterPress={() => router.replace('/(auth)/register')}
      />

      <Snackbar
        visible={feedback !== null}
        onDismiss={() => setFeedback(null)}
        duration={3500}
        style={{
          backgroundColor: feedback?.isError ? tokens.colors.error : tokens.colors.primaryDark,
        }}
      >
        {feedback?.message ?? ''}
      </Snackbar>
    </>
  );
}
