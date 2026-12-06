import React, { useState } from 'react';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { StyleSheet, Text, View } from 'react-native';
import { Snackbar } from 'react-native-paper';
import { ScreenContainer } from '@/components/layout';
import { AppButton, AppCard, AppIcon } from '@/components/ui';
import { AuthHeader, RegisterScreen } from '@/features/authentication/components';
import type { RegisterFormValues } from '@/features/authentication/schemas';
import {
  mapSupabaseUser,
  resendSignUpConfirmation,
  signUpWithEmailPassword,
} from '@/features/authentication/services';
import { useAppTheme } from '@/hooks';
import { supabase } from '@/services/supabase';
import { useUiStore } from '@/stores';

export default function RegisterRoute() {
  const { tokens } = useAppTheme();
  const queryClient = useQueryClient();
  const setAuthenticatedUser = useUiStore((state) => state.setAuthenticatedUser);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; isError: boolean } | null>(null);

  const handleRegisterSubmit = async (values: RegisterFormValues) => {
    setIsSubmitting(true);
    setFeedback(null);
    try {
      const result = await signUpWithEmailPassword({
        fullName: values.fullName,
        phone: values.phone,
        email: values.email,
        password: values.password,
      });

      if (result.session?.user) {
        await queryClient.cancelQueries();
        queryClient.clear();
        void supabase.removeAllChannels();
        setAuthenticatedUser(mapSupabaseUser(result.session.user));
        router.replace('/(tabs)');
        return;
      }

      setPendingEmail(result.email);
    } catch (error) {
      setFeedback({
        message:
          error instanceof Error ? error.message : 'No pudimos crear tu cuenta. Intenta de nuevo.',
        isError: true,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendEmail = async () => {
    if (!pendingEmail) return;
    setIsResending(true);
    setFeedback(null);
    try {
      await resendSignUpConfirmation(pendingEmail);
      setFeedback({
        message: 'Te enviamos un nuevo correo de confirmación.',
        isError: false,
      });
    } catch (error) {
      setFeedback({
        message:
          error instanceof Error
            ? error.message
            : 'No pudimos reenviar el correo. Intenta en unos momentos.',
        isError: true,
      });
    } finally {
      setIsResending(false);
    }
  };

  return (
    <>
      {pendingEmail ? (
        <ScreenContainer scrollable>
          <View style={styles.confirmLayout}>
            <AuthHeader onBackPress={() => setPendingEmail(null)} />

            <View style={styles.confirmBody}>
              <View
                style={[
                  styles.iconBadge,
                  {
                    backgroundColor: tokens.colors.lavender,
                    borderRadius: tokens.radius.radiusFull,
                  },
                ]}
              >
                <AppIcon name="mail-outline" size={34} color={tokens.colors.primary} />
              </View>

              <Text
                testID="register-confirm-title"
                style={[
                  styles.confirmTitle,
                  {
                    fontFamily: tokens.typography.families.bold,
                    color: tokens.colors.textPrimary,
                  },
                ]}
              >
                Revisa tu correo
              </Text>

              <Text
                style={[
                  styles.confirmSubtitle,
                  {
                    fontFamily: tokens.typography.families.regular,
                    color: tokens.colors.textSecondary,
                  },
                ]}
              >
                Enviamos un enlace de confirmación a{' '}
                <Text
                  style={{
                    fontFamily: tokens.typography.families.semiBold,
                    color: tokens.colors.textPrimary,
                  }}
                >
                  {pendingEmail}
                </Text>
                . Abre ese enlace para activar tu cuenta y poder iniciar sesión.
              </Text>

              <AppCard variant="secondary" padding="md" style={styles.confirmCard}>
                <Text
                  style={[
                    styles.confirmTip,
                    {
                      fontFamily: tokens.typography.families.medium,
                      color: tokens.colors.textSecondary,
                    },
                  ]}
                >
                  Si no lo ves en tu bandeja principal, revisa la carpeta de spam o promociones.
                </Text>
              </AppCard>
            </View>

            <View style={styles.confirmActions}>
              <AppButton
                variant="primary"
                label="Ir a iniciar sesión"
                onPress={() => router.replace('/(auth)/login')}
                testID="register-goto-login-button"
                style={{ borderRadius: tokens.radius.radiusFull }}
              />
              <AppButton
                variant="outlined"
                label={isResending ? 'Reenviando…' : 'Reenviar correo'}
                loading={isResending}
                disabled={isResending}
                onPress={() => void handleResendEmail()}
                testID="register-resend-email-button"
                style={{ borderRadius: tokens.radius.radiusFull }}
              />
            </View>
          </View>
        </ScreenContainer>
      ) : (
        <RegisterScreen
          onBackPress={() => router.back()}
          onSubmit={handleRegisterSubmit}
          isSubmitting={isSubmitting}
          onGooglePress={() => {
            setFeedback({
              message: 'Registro con Google disponible próximamente.',
              isError: false,
            });
          }}
          onTermsPress={() => {
            setFeedback({
              message: 'Términos y condiciones disponibles próximamente.',
              isError: false,
            });
          }}
          onPrivacyPress={() => {
            setFeedback({
              message: 'Aviso de privacidad disponible próximamente.',
              isError: false,
            });
          }}
        />
      )}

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

const styles = StyleSheet.create({
  confirmLayout: {
    flex: 1,
    justifyContent: 'space-between',
    paddingBottom: 24,
  },
  confirmBody: {
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 8,
  },
  iconBadge: {
    width: 72,
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  confirmTitle: {
    fontSize: 26,
    lineHeight: 34,
    textAlign: 'center',
    letterSpacing: -0.4,
  },
  confirmSubtitle: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
  },
  confirmCard: {
    width: '100%',
    marginTop: 6,
  },
  confirmTip: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  confirmActions: {
    gap: 12,
  },
});
