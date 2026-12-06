import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ScreenContainer } from '@/components/layout';
import {
  AppBadge,
  AppBottomSheet,
  AppButton,
  AppCard,
  AppDivider,
  AppHeader,
  AppIcon,
  AppInput,
} from '@/components/ui';
import { fetchMerchantProfile } from '@/features/authentication/services';
import { paymentKeys } from '@/features/payments/queries/keys';
import {
  fetchPeyConfig,
  initPeyConfig,
  rotatePeyWebhook,
  testPeyConnection,
  updatePeyConfig,
  type MerchantPeyStatus,
  type UpdatePeyConfigInput,
} from '@/features/profile/services/peyConfigService';
import { useAppTheme } from '@/hooks';
import { useUiStore } from '@/stores';
import type { BankAccountMode } from '@/types/database';
import { copyToClipboard } from '@/utils/clipboard';

export interface PeySetupWizardScreenProps {
  onBackPress: () => void;
  onGoToCollectPress?: () => void;
  onOpenBankAccountPress?: () => void;
}

const DEFAULT_WIZARD_STEPS = [
  { id: 1, title: 'Bienvenida', completed: false, detail: 'Revisa tu negocio en MXN' },
  { id: 2, title: 'Conectar comercio', completed: false, detail: 'Genera tu enlace único' },
  { id: 3, title: 'Credenciales Pey', completed: false, detail: 'Pega tu API Key' },
  { id: 4, title: 'Webhooks', completed: false, detail: 'Registra URL y whsec_' },
  { id: 5, title: 'Verificar conexión', completed: false, detail: 'Prueba en vivo con Pey' },
  { id: 6, title: 'Activar cobros CoDi', completed: false, detail: 'Habilita pagos en la app' },
];

export function PeySetupWizardScreen({
  onBackPress,
  onGoToCollectPress,
  onOpenBankAccountPress,
}: PeySetupWizardScreenProps) {
  const { tokens } = useAppTheme();
  const queryClient = useQueryClient();
  const authenticatedUser = useUiStore((state) => state.authenticatedUser);
  const setAuthenticatedUser = useUiStore((state) => state.setAuthenticatedUser);
  const userId = authenticatedUser?.id ?? '';

  const peyConfigQuery = useQuery({
    queryKey: paymentKeys.peyConfig(userId),
    queryFn: fetchPeyConfig,
    enabled: Boolean(userId),
  });

  const merchantQuery = useQuery({
    queryKey: paymentKeys.merchant(userId),
    queryFn: () => fetchMerchantProfile(userId),
    enabled: Boolean(userId),
  });

  const [selectedStep, setSelectedStep] = useState<number | null>(null);
  const [merchantNameDraft, setMerchantNameDraft] = useState<string | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [selectedBankMode, setSelectedBankMode] = useState<BankAccountMode | null>(null);
  const [whsecInput, setWhsecInput] = useState('');

  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackInfo, setFeedbackInfo] = useState<string | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [rotateSheetVisible, setRotateSheetVisible] = useState(false);

  const status = peyConfigQuery.data;
  const resolvedMerchantName =
    status?.merchantName ??
    merchantQuery.data?.name ??
    authenticatedUser?.displayName ??
    'Mi Negocio';
  const defaultStep = status ? (status.wizard.find((step) => !step.completed)?.id ?? 6) : 1;
  const currentStep = selectedStep ?? defaultStep;
  const merchantNameInput = merchantNameDraft ?? resolvedMerchantName;
  const bankAccountModeInput = selectedBankMode ?? status?.bankAccountMode ?? 'API_KEY_DEFAULT';

  const applyStatusSuccess = (updated: MerchantPeyStatus) => {
    queryClient.setQueryData(paymentKeys.peyConfig(userId), updated);
    if (userId) {
      void queryClient.invalidateQueries({ queryKey: paymentKeys.peyConfig(userId) });
      void queryClient.invalidateQueries({ queryKey: paymentKeys.merchant(userId) });
    }
    if (authenticatedUser && updated.merchantName) {
      setAuthenticatedUser({
        ...authenticatedUser,
        displayName: updated.merchantName,
      });
    }
  };

  const initMutation = useMutation({
    retry: false,
    mutationFn: (name?: string) => initPeyConfig(name),
    onSuccess: applyStatusSuccess,
  });

  const updateMutation = useMutation({
    retry: false,
    mutationFn: (input: UpdatePeyConfigInput) => updatePeyConfig(input),
    onSuccess: applyStatusSuccess,
  });

  const testMutation = useMutation({
    retry: false,
    mutationFn: () => testPeyConnection(),
    onSuccess: applyStatusSuccess,
  });

  const rotateMutation = useMutation({
    retry: false,
    mutationFn: () => rotatePeyWebhook(),
    onSuccess: applyStatusSuccess,
  });

  const isBusy =
    initMutation.isPending ||
    updateMutation.isPending ||
    testMutation.isPending ||
    rotateMutation.isPending;

  const steps = status?.wizard ?? DEFAULT_WIZARD_STEPS;
  const completedCount = steps.filter((s) => s.completed).length;
  const progressPercent = Math.round((completedCount / 6) * 100);

  const selectStep = (stepId: number) => {
    setFeedbackError(null);
    setFeedbackInfo(null);
    setSelectedStep(stepId);
  };

  const handleStep1Continue = () => {
    selectStep(2);
  };

  const handleInitConnection = async () => {
    const trimmed = merchantNameInput.trim();
    if (trimmed.length < 1 || trimmed.length > 60) {
      setFeedbackError('Ingresa el nombre comercial de tu negocio (1 a 60 caracteres).');
      return;
    }

    setFeedbackError(null);
    setFeedbackInfo(null);
    try {
      await initMutation.mutateAsync(trimmed);
      setMerchantNameDraft(null);
      setFeedbackInfo('Comercio conectado. Ya tienes una URL única de Webhook.');
      setSelectedStep(3);
    } catch (error) {
      setFeedbackError(
        error instanceof Error ? error.message : 'No pudimos generar tu enlace de conexión.'
      );
    }
  };

  const handleSaveApiKey = async () => {
    const trimmedKey = apiKeyInput.trim();
    const alreadyConfigured = Boolean(status?.peyApiKeyConfigured);

    if (!trimmedKey && !alreadyConfigured) {
      setFeedbackError('Pega tu API Key de portal.pey.mx.');
      return;
    }
    if (trimmedKey && trimmedKey.length < 8) {
      setFeedbackError('La API Key debe tener al menos 8 caracteres.');
      return;
    }

    setFeedbackError(null);
    setFeedbackInfo(null);
    try {
      await updateMutation.mutateAsync({
        ...(trimmedKey ? { peyApiKey: trimmedKey } : {}),
        bankAccountMode: bankAccountModeInput,
      });
      setApiKeyInput('');
      setFeedbackInfo('Credenciales guardadas de forma cifrada en el servidor.');
      setSelectedStep(4);
    } catch (error) {
      setFeedbackError(
        error instanceof Error ? error.message : 'No pudimos guardar tu API Key de Pey.'
      );
    }
  };

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyWebhook = async () => {
    if (!status?.webhookUrl) return;
    const ok = await copyToClipboard(status.webhookUrl);
    if (ok) {
      setCopiedWebhook(true);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedWebhook(false);
      }, 2500);
    }
  };

  const handleSaveWebhookSecret = async () => {
    const trimmed = whsecInput.trim();
    if (!trimmed) {
      setFeedbackError('Pega el Webhook Secret (inicia con whsec_).');
      return;
    }
    if (!trimmed.startsWith('whsec_') || trimmed.length < 12) {
      setFeedbackError('El Webhook Secret debe iniciar con whsec_ y tener al menos 12 caracteres.');
      return;
    }

    setFeedbackError(null);
    setFeedbackInfo(null);
    try {
      await updateMutation.mutateAsync({ peyWebhookSecret: trimmed });
      setWhsecInput('');
      setFeedbackInfo('Webhook Secret guardado correctamente.');
      setSelectedStep(5);
    } catch (error) {
      setFeedbackError(
        error instanceof Error ? error.message : 'No pudimos guardar el Webhook Secret.'
      );
    }
  };

  const handleConfirmRotateWebhook = async () => {
    setFeedbackError(null);
    setFeedbackInfo(null);
    try {
      await rotateMutation.mutateAsync();
      setRotateSheetVisible(false);
      setFeedbackInfo(
        'Nueva URL de Webhook generada. Actualízala en portal.pey.mx → Desarrollador → Webhooks.'
      );
    } catch (error) {
      setRotateSheetVisible(false);
      setFeedbackError(
        error instanceof Error ? error.message : 'No pudimos rotar la URL del webhook.'
      );
    }
  };

  const handleTestConnection = async () => {
    setFeedbackError(null);
    setFeedbackInfo(null);
    try {
      const updated = await testMutation.mutateAsync();
      if (updated.peyConnectivityOk) {
        setFeedbackInfo('Conexión verificada en vivo con la API de Pey.');
        if (updated.readyForPayments) {
          setSelectedStep(6);
        }
      } else {
        setFeedbackError(
          updated.peyConnectivityMessage ?? 'Pey rechazó la API Key. Verifica tu llave.'
        );
      }
    } catch (error) {
      setFeedbackError(
        error instanceof Error ? error.message : 'No pudimos verificar la conexión con Pey.'
      );
    }
  };

  const handleEnableCodi = async () => {
    setFeedbackError(null);
    setFeedbackInfo(null);
    try {
      await updateMutation.mutateAsync({ codiEnabled: true });
      setFeedbackInfo('¡NemiPay CoDi quedó activo! Ya puedes cobrar desde tu celular.');
    } catch (error) {
      setFeedbackError(
        error instanceof Error ? error.message : 'Completa todos los pasos anteriores primero.'
      );
    }
  };

  const renderStepContent = () => {
    if (currentStep === 1) {
      return (
        <AppCard variant="standard" padding="lg" style={{ gap: tokens.spacing.space4 }}>
          <View style={styles.stepHeaderRow}>
            <AppBadge label="Paso 1 de 6" variant="lavender" icon="sparkles" />
          </View>
          <Text
            style={[
              styles.stepTitle,
              { fontFamily: tokens.typography.families.bold, color: tokens.colors.textPrimary },
            ]}
          >
            Bienvenida a NemiPay CoDi
          </Text>
          <Text
            style={[
              styles.stepDesc,
              {
                fontFamily: tokens.typography.families.regular,
                color: tokens.colors.textSecondary,
              },
            ]}
          >
            Conecta tu propia cuenta de Pey (portal.pey.mx) para recibir pagos CoDi directo en tu
            banco, sin comisiones ni llaves compartidas.
          </Text>

          <View style={styles.infoGrid}>
            <View
              style={[
                styles.infoCell,
                { backgroundColor: tokens.colors.surface, borderRadius: tokens.radius.radiusMD },
              ]}
            >
              <Text
                style={[
                  styles.infoLabel,
                  {
                    fontFamily: tokens.typography.families.medium,
                    color: tokens.colors.textSecondary,
                  },
                ]}
              >
                Negocio detectado
              </Text>
              <Text
                style={[
                  styles.infoValue,
                  { fontFamily: tokens.typography.families.bold, color: tokens.colors.textPrimary },
                ]}
              >
                {resolvedMerchantName}
              </Text>
            </View>

            <View
              style={[
                styles.infoCell,
                { backgroundColor: tokens.colors.surface, borderRadius: tokens.radius.radiusMD },
              ]}
            >
              <Text
                style={[
                  styles.infoLabel,
                  {
                    fontFamily: tokens.typography.families.medium,
                    color: tokens.colors.textSecondary,
                  },
                ]}
              >
                Moneda CoDi
              </Text>
              <Text
                style={[
                  styles.infoValue,
                  { fontFamily: tokens.typography.families.bold, color: tokens.colors.success },
                ]}
              >
                MXN ✓
              </Text>
            </View>
          </View>

          <AppButton
            variant="primary"
            label="Continuar al Paso 2"
            rightIcon="chevron-right"
            onPress={handleStep1Continue}
            testID="wizard-step1-next"
          />
        </AppCard>
      );
    }

    if (currentStep === 2) {
      return (
        <AppCard variant="standard" padding="lg" style={{ gap: tokens.spacing.space4 }}>
          <AppBadge label="Paso 2 de 6" variant="lavender" icon="link-2" />
          <Text
            style={[
              styles.stepTitle,
              { fontFamily: tokens.typography.families.bold, color: tokens.colors.textPrimary },
            ]}
          >
            Conectar comercio
          </Text>
          <Text
            style={[
              styles.stepDesc,
              {
                fontFamily: tokens.typography.families.regular,
                color: tokens.colors.textSecondary,
              },
            ]}
          >
            Generamos una URL única de Webhook exclusiva para tu negocio en el servidor de NemiPay.
          </Text>

          {status?.connected ? (
            <AppCard variant="secondary" padding="md" style={{ gap: tokens.spacing.space2 }}>
              <AppBadge label="Comercio conectado" variant="success" icon="circle-check" />
              <Text
                style={[
                  styles.stepDesc,
                  {
                    fontFamily: tokens.typography.families.medium,
                    color: tokens.colors.textPrimary,
                  },
                ]}
              >
                {status.merchantName ?? resolvedMerchantName}
              </Text>
              <Text
                numberOfLines={2}
                style={[
                  styles.monoSmall,
                  {
                    fontFamily: tokens.typography.families.regular,
                    color: tokens.colors.textSecondary,
                  },
                ]}
              >
                {status.webhookUrl}
              </Text>
            </AppCard>
          ) : null}

          <AppInput
            label="Nombre comercial de tu negocio"
            leftIcon="store"
            value={merchantNameInput}
            onChangeText={setMerchantNameDraft}
            maxLength={60}
            placeholder="Ej. Taquería Nemi"
            testID="wizard-merchant-name-input"
          />

          <View style={{ gap: tokens.spacing.space2 + 2 }}>
            <AppButton
              variant="primary"
              label={
                initMutation.isPending
                  ? 'Generando conexión…'
                  : status?.connected
                    ? 'Actualizar nombre del negocio'
                    : 'Generar enlace de Webhook'
              }
              loading={initMutation.isPending}
              disabled={isBusy}
              onPress={() => void handleInitConnection()}
              testID="wizard-init-button"
            />
            {status?.connected ? (
              <AppButton
                variant="secondary"
                label="Continuar al Paso 3"
                rightIcon="chevron-right"
                onPress={() => selectStep(3)}
                testID="wizard-step2-next"
              />
            ) : null}
            <AppButton
              variant="outlined"
              size="md"
              leftIcon="chevron-left"
              label="Paso anterior"
              disabled={isBusy}
              onPress={() => selectStep(1)}
              testID="wizard-prev-step-button"
            />
          </View>
        </AppCard>
      );
    }

    if (currentStep === 3) {
      const isConnected = Boolean(status?.connected);
      return (
        <AppCard variant="standard" padding="lg" style={{ gap: tokens.spacing.space4 }}>
          <AppBadge label="Paso 3 de 6" variant="lavender" icon="key-round" />
          <Text
            style={[
              styles.stepTitle,
              { fontFamily: tokens.typography.families.bold, color: tokens.colors.textPrimary },
            ]}
          >
            Credenciales Pey (API Key)
          </Text>
          <Text
            style={[
              styles.stepDesc,
              {
                fontFamily: tokens.typography.families.regular,
                color: tokens.colors.textSecondary,
              },
            ]}
          >
            Copia tu API Key desde portal.pey.mx. Se cifra con AES-256-GCM en el servidor y nunca se
            guarda en el teléfono.
          </Text>

          {!isConnected ? (
            <AppCard variant="secondary" padding="md" style={{ gap: tokens.spacing.space2 }}>
              <AppBadge label="Paso 2 requerido" variant="warning" icon="circle-alert" />
              <Text
                style={[
                  styles.stepDesc,
                  {
                    fontFamily: tokens.typography.families.regular,
                    color: tokens.colors.textSecondary,
                  },
                ]}
              >
                Primero conecta tu comercio en el Paso 2 para generar tu enlace único.
              </Text>
            </AppCard>
          ) : null}

          <AppInput
            label={
              status?.peyApiKeyConfigured
                ? 'API Key de Pey (Ya configurada — pega otra solo si deseas cambiarla)'
                : 'API Key de Pey'
            }
            leftIcon="key-round"
            isPassword
            value={apiKeyInput}
            onChangeText={setApiKeyInput}
            autoCapitalize="none"
            autoCorrect={false}
            disabled={!isConnected}
            placeholder="Pega tu API Key de portal.pey.mx"
            testID="wizard-api-key-input"
          />

          <View style={{ gap: tokens.spacing.space2 }}>
            <Text
              style={[
                styles.sectionLabel,
                { fontFamily: tokens.typography.families.semiBold, color: tokens.colors.gray[700] },
              ]}
            >
              Cuenta bancaria para recibir cobros
            </Text>

            <Pressable
              accessibilityRole="button"
              onPress={() => setSelectedBankMode('API_KEY_DEFAULT')}
              testID="wizard-mode-default"
              style={[
                styles.modeCard,
                {
                  borderRadius: tokens.radius.radiusCard,
                  borderColor:
                    bankAccountModeInput === 'API_KEY_DEFAULT'
                      ? tokens.colors.primary
                      : tokens.colors.border,
                  backgroundColor:
                    bankAccountModeInput === 'API_KEY_DEFAULT'
                      ? tokens.colors.lavenderSoft
                      : tokens.colors.background,
                },
              ]}
            >
              <View style={styles.modeCardHeader}>
                <Text
                  style={[
                    styles.modeTitle,
                    {
                      fontFamily: tokens.typography.families.semiBold,
                      color: tokens.colors.textPrimary,
                    },
                  ]}
                >
                  Cuenta de tu API Key (Recomendado)
                </Text>
                {bankAccountModeInput === 'API_KEY_DEFAULT' ? (
                  <AppIcon name="circle-check" size={18} color={tokens.colors.primary} />
                ) : null}
              </View>
              <Text
                style={[
                  styles.modeDesc,
                  {
                    fontFamily: tokens.typography.families.regular,
                    color: tokens.colors.textSecondary,
                  },
                ]}
              >
                Usa la cuenta bancaria vinculada a tu API Key directamente en portal.pey.mx.
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => setSelectedBankMode('REGISTERED_BANK_ACCOUNT')}
              testID="wizard-mode-registered"
              style={[
                styles.modeCard,
                {
                  borderRadius: tokens.radius.radiusCard,
                  borderColor:
                    bankAccountModeInput === 'REGISTERED_BANK_ACCOUNT'
                      ? tokens.colors.primary
                      : tokens.colors.border,
                  backgroundColor:
                    bankAccountModeInput === 'REGISTERED_BANK_ACCOUNT'
                      ? tokens.colors.lavenderSoft
                      : tokens.colors.background,
                },
              ]}
            >
              <View style={styles.modeCardHeader}>
                <Text
                  style={[
                    styles.modeTitle,
                    {
                      fontFamily: tokens.typography.families.semiBold,
                      color: tokens.colors.textPrimary,
                    },
                  ]}
                >
                  Registrar CLABE dedicada
                </Text>
                {bankAccountModeInput === 'REGISTERED_BANK_ACCOUNT' ? (
                  <AppIcon name="circle-check" size={18} color={tokens.colors.primary} />
                ) : null}
              </View>
              <Text
                style={[
                  styles.modeDesc,
                  {
                    fontFamily: tokens.typography.families.regular,
                    color: tokens.colors.textSecondary,
                  },
                ]}
              >
                Registra una CLABE de 18 dígitos vía API de Pey en Perfil → Métodos de pago.
              </Text>
            </Pressable>
          </View>

          <View style={{ gap: tokens.spacing.space2 + 2 }}>
            <AppButton
              variant="primary"
              label={updateMutation.isPending ? 'Guardando…' : 'Guardar API Key'}
              loading={updateMutation.isPending}
              disabled={!isConnected || isBusy}
              onPress={() => void handleSaveApiKey()}
              testID="wizard-save-key-button"
            />
            {status?.peyApiKeyConfigured ? (
              <AppButton
                variant="secondary"
                label="Ir al Paso 4"
                rightIcon="chevron-right"
                onPress={() => selectStep(4)}
                testID="wizard-step3-next"
              />
            ) : null}
            <AppButton
              variant="outlined"
              size="md"
              leftIcon="chevron-left"
              label="Paso anterior"
              disabled={isBusy}
              onPress={() => selectStep(2)}
              testID="wizard-prev-step-button"
            />
          </View>
        </AppCard>
      );
    }

    if (currentStep === 4) {
      const isConnected = Boolean(status?.connected);
      return (
        <AppCard variant="standard" padding="lg" style={{ gap: tokens.spacing.space4 }}>
          <AppBadge label="Paso 4 de 6" variant="lavender" icon="shield-check" />
          <Text
            style={[
              styles.stepTitle,
              { fontFamily: tokens.typography.families.bold, color: tokens.colors.textPrimary },
            ]}
          >
            Webhooks (Standard Webhooks)
          </Text>
          <Text
            style={[
              styles.stepDesc,
              {
                fontFamily: tokens.typography.families.regular,
                color: tokens.colors.textSecondary,
              },
            ]}
          >
            En portal.pey.mx → Desarrollador → Webhooks, pega esta URL exacta y luego copia abajo tu
            secreto whsec_...
          </Text>

          <View
            style={[
              styles.webhookBox,
              {
                backgroundColor: tokens.colors.surface,
                borderColor: tokens.colors.lavenderBorder,
                borderRadius: tokens.radius.radiusMD,
              },
            ]}
          >
            <Text
              style={[
                styles.infoLabel,
                {
                  fontFamily: tokens.typography.families.semiBold,
                  color: tokens.colors.textSecondary,
                },
              ]}
            >
              Tu URL única de Webhook
            </Text>
            <Text
              selectable
              testID="wizard-webhook-url"
              style={[
                styles.monoUrl,
                {
                  fontFamily: tokens.typography.families.medium,
                  color: tokens.colors.textPrimary,
                },
              ]}
            >
              {status?.webhookUrl ?? 'Conecta tu comercio en el Paso 2 primero'}
            </Text>
            <View style={styles.webhookActionsRow}>
              <AppButton
                variant="secondary"
                size="md"
                fullWidth={false}
                leftIcon={copiedWebhook ? 'check' : 'copy'}
                label={copiedWebhook ? 'Copiado' : 'Copiar URL'}
                disabled={!status?.webhookUrl}
                onPress={() => void handleCopyWebhook()}
                testID="wizard-copy-webhook-button"
              />
              <AppButton
                variant="outlined"
                size="md"
                fullWidth={false}
                leftIcon="external-link"
                label="Abrir portal.pey.mx"
                onPress={() => void Linking.openURL('https://portal.pey.mx')}
                testID="wizard-open-portal-button"
              />
            </View>
          </View>

          <AppInput
            label={
              status?.peyWebhookSecretConfigured
                ? 'Webhook Secret de Pey (Configurado — pega otro para actualizar)'
                : 'Webhook Secret de Pey (whsec_...)'
            }
            leftIcon="lock"
            isPassword
            value={whsecInput}
            onChangeText={setWhsecInput}
            autoCapitalize="none"
            autoCorrect={false}
            disabled={!isConnected}
            placeholder="whsec_..."
            testID="wizard-whsec-input"
          />

          <View style={{ gap: tokens.spacing.space2 + 2 }}>
            <AppButton
              variant="primary"
              label={updateMutation.isPending ? 'Guardando…' : 'Guardar Webhook Secret'}
              loading={updateMutation.isPending}
              disabled={!isConnected || isBusy}
              onPress={() => void handleSaveWebhookSecret()}
              testID="wizard-save-whsec-button"
            />
            {status?.peyWebhookSecretConfigured ? (
              <AppButton
                variant="secondary"
                label="Ir al Paso 5"
                rightIcon="chevron-right"
                onPress={() => selectStep(5)}
                testID="wizard-step4-next"
              />
            ) : null}
            {isConnected ? (
              <AppButton
                variant="outlined"
                size="md"
                leftIcon="rotate-cw"
                label="Rotar URL de Webhook"
                disabled={isBusy}
                onPress={() => setRotateSheetVisible(true)}
                testID="wizard-rotate-webhook-button"
              />
            ) : null}
            <AppButton
              variant="outlined"
              size="md"
              leftIcon="chevron-left"
              label="Paso anterior"
              disabled={isBusy}
              onPress={() => selectStep(3)}
              testID="wizard-prev-step-button"
            />
          </View>
        </AppCard>
      );
    }

    if (currentStep === 5) {
      const hasApiKey = Boolean(status?.peyApiKeyConfigured);
      const needsDedicatedBankActivation =
        status?.bankAccountMode === 'REGISTERED_BANK_ACCOUNT' && !status.bankAccountReady;

      return (
        <AppCard variant="standard" padding="lg" style={{ gap: tokens.spacing.space4 }}>
          <AppBadge label="Paso 5 de 6" variant="lavender" icon="refresh-cw" />
          <Text
            style={[
              styles.stepTitle,
              { fontFamily: tokens.typography.families.bold, color: tokens.colors.textPrimary },
            ]}
          >
            Verificar conexión real con Pey
          </Text>
          <Text
            style={[
              styles.stepDesc,
              {
                fontFamily: tokens.typography.families.regular,
                color: tokens.colors.textSecondary,
              },
            ]}
          >
            Validamos en vivo tu API Key contra api.pey.mx antes de habilitar los cobros CoDi.
          </Text>

          <AppCard variant="secondary" padding="md" style={{ gap: tokens.spacing.space2 }}>
            <View style={styles.statusRow}>
              <Text
                style={[
                  styles.infoValue,
                  {
                    fontFamily: tokens.typography.families.semiBold,
                    color: tokens.colors.textPrimary,
                  },
                ]}
              >
                Conectividad API Pey
              </Text>
              <AppBadge
                label={status?.peyConnectivityOk ? 'Conectado' : 'Pendiente'}
                variant={status?.peyConnectivityOk ? 'success' : 'warning'}
                icon={status?.peyConnectivityOk ? 'circle-check' : 'clock'}
                testID="wizard-connectivity-badge"
              />
            </View>
            <Text
              style={[
                styles.stepDesc,
                {
                  fontFamily: tokens.typography.families.regular,
                  color: tokens.colors.textSecondary,
                },
              ]}
            >
              {status?.peyConnectivityMessage ??
                'Toca "Probar conexión real con Pey" para validar tus credenciales.'}
            </Text>
          </AppCard>

          {needsDedicatedBankActivation ? (
            <AppCard variant="secondary" padding="md" style={{ gap: tokens.spacing.space2 }}>
              <AppBadge label="CLABE dedicada pendiente" variant="warning" icon="banknote" />
              <Text
                style={[
                  styles.stepDesc,
                  {
                    fontFamily: tokens.typography.families.regular,
                    color: tokens.colors.textSecondary,
                  },
                ]}
              >
                Elegiste usar una CLABE dedicada. Regístrala o verifica su estatus CoDi en Métodos
                de pago.
              </Text>
              {onOpenBankAccountPress ? (
                <AppButton
                  variant="outlined"
                  size="md"
                  label="Ir a Métodos de pago (CLABE)"
                  onPress={onOpenBankAccountPress}
                  testID="wizard-open-bank-button"
                />
              ) : null}
            </AppCard>
          ) : null}

          <View style={{ gap: tokens.spacing.space2 + 2 }}>
            <AppButton
              variant="primary"
              label={testMutation.isPending ? 'Probando conexión…' : 'Probar conexión real con Pey'}
              loading={testMutation.isPending}
              disabled={!hasApiKey || isBusy}
              onPress={() => void handleTestConnection()}
              testID="wizard-test-button"
            />
            {status?.readyForPayments ? (
              <AppButton
                variant="secondary"
                label="Ir al Paso 6"
                rightIcon="chevron-right"
                onPress={() => selectStep(6)}
                testID="wizard-step5-next"
              />
            ) : null}
            <AppButton
              variant="outlined"
              size="md"
              leftIcon="chevron-left"
              label="Paso anterior"
              disabled={isBusy}
              onPress={() => selectStep(4)}
              testID="wizard-prev-step-button"
            />
          </View>
        </AppCard>
      );
    }

    // Paso 6
    const isEnabled = Boolean(status?.codiEnabled && status?.readyForPayments);
    const checklist = [
      { label: 'URL única de Webhook generada', ok: Boolean(status?.connected) },
      { label: 'API Key de Pey cifrada', ok: Boolean(status?.peyApiKeyConfigured) },
      {
        label: 'Webhook Secret (whsec_) configurado',
        ok: Boolean(status?.peyWebhookSecretConfigured),
      },
      { label: 'Conexión real verificada con Pey', ok: Boolean(status?.peyConnectivityOk) },
      {
        label:
          status?.bankAccountMode === 'API_KEY_DEFAULT'
            ? 'Cuenta vinculada a tu API Key lista'
            : 'Cuenta CLABE dedicada activa en CoDi',
        ok: Boolean(status?.bankAccountReady),
      },
    ];

    return (
      <AppCard variant="standard" padding="lg" style={{ gap: tokens.spacing.space4 }}>
        <View style={styles.statusRow}>
          <AppBadge label="Paso 6 de 6" variant="lavender" icon="circle-check" />
          <AppBadge
            label={isEnabled ? 'CoDi Activo' : 'Listo para activar'}
            variant={isEnabled ? 'success' : 'neutral'}
            testID="wizard-final-status-badge"
          />
        </View>

        <Text
          style={[
            styles.stepTitle,
            { fontFamily: tokens.typography.families.bold, color: tokens.colors.textPrimary },
          ]}
        >
          Activar cobros CoDi en la app
        </Text>
        <Text
          style={[
            styles.stepDesc,
            {
              fontFamily: tokens.typography.families.regular,
              color: tokens.colors.textSecondary,
            },
          ]}
        >
          Cuando actives esta opción, podrás generar códigos QR CoDi desde Cobro rápido, POS y
          Dividir cuenta usando tus propias credenciales de Pey.
        </Text>

        <AppCard variant="secondary" padding="md" style={{ gap: tokens.spacing.space2 + 2 }}>
          {checklist.map((item, idx) => (
            <React.Fragment key={item.label}>
              {idx > 0 ? <AppDivider /> : null}
              <View style={styles.checkRow}>
                <AppIcon
                  name={item.ok ? 'circle-check' : 'clock'}
                  size={18}
                  color={item.ok ? tokens.colors.success : tokens.colors.warningText}
                />
                <Text
                  style={[
                    styles.checkLabel,
                    {
                      fontFamily: tokens.typography.families.medium,
                      color: tokens.colors.textPrimary,
                    },
                  ]}
                >
                  {item.label}
                </Text>
              </View>
            </React.Fragment>
          ))}
        </AppCard>

        <View style={{ gap: tokens.spacing.space2 + 2 }}>
          {!isEnabled ? (
            <AppButton
              variant="primary"
              label={updateMutation.isPending ? 'Activando…' : 'Activar cobros CoDi'}
              loading={updateMutation.isPending}
              disabled={!status?.readyForPayments || isBusy}
              onPress={() => void handleEnableCodi()}
              testID="wizard-enable-button"
            />
          ) : (
            <>
              {onGoToCollectPress ? (
                <AppButton
                  variant="primary"
                  leftIcon="qr-code"
                  label="Ir a cobrar"
                  onPress={onGoToCollectPress}
                  testID="wizard-go-collect-button"
                />
              ) : null}
              <AppButton
                variant="secondary"
                label="Volver a Mi perfil"
                onPress={onBackPress}
                testID="wizard-back-profile-button"
              />
            </>
          )}
          <AppButton
            variant="outlined"
            size="md"
            leftIcon="chevron-left"
            label="Paso anterior"
            disabled={isBusy}
            onPress={() => selectStep(5)}
            testID="wizard-prev-step-button"
          />
        </View>
      </AppCard>
    );
  };

  return (
    <ScreenContainer edges={['top', 'bottom']} scrollable>
      <View style={[styles.root, { gap: tokens.spacing.space4 }]}>
        <AppHeader
          title="Configuración CoDi"
          onBackPress={onBackPress}
          backTestID="wizard-back-button"
          testID="wizard-header"
        />

        <AppCard variant="selected" padding="md" style={{ gap: tokens.spacing.space2 + 2 }}>
          <View style={styles.statusRow}>
            <Text
              style={[
                styles.progressTitle,
                { fontFamily: tokens.typography.families.bold, color: tokens.colors.textPrimary },
              ]}
            >
              Asistente de configuración Pey
            </Text>
            <Text
              testID="wizard-progress-label"
              style={[
                styles.progressCount,
                { fontFamily: tokens.typography.families.semiBold, color: tokens.colors.primary },
              ]}
            >
              {`${completedCount} de 6 pasos`}
            </Text>
          </View>
          <View
            style={[
              styles.progressTrack,
              {
                backgroundColor: tokens.colors.background,
                borderRadius: tokens.radius.radiusFull,
              },
            ]}
          >
            <View
              style={[
                styles.progressFill,
                {
                  width: `${Math.max(8, progressPercent)}%`,
                  backgroundColor: tokens.colors.primary,
                  borderRadius: tokens.radius.radiusFull,
                },
              ]}
            />
          </View>
        </AppCard>

        {peyConfigQuery.isLoading && !status ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={tokens.colors.primary} />
            <Text
              style={[
                styles.stepDesc,
                {
                  fontFamily: tokens.typography.families.medium,
                  color: tokens.colors.textSecondary,
                },
              ]}
            >
              Cargando configuración…
            </Text>
          </View>
        ) : (
          renderStepContent()
        )}

        {feedbackInfo ? (
          <Text
            testID="wizard-feedback-info"
            style={[
              styles.feedbackText,
              { fontFamily: tokens.typography.families.medium, color: tokens.colors.success },
            ]}
          >
            {feedbackInfo}
          </Text>
        ) : null}

        {feedbackError ? (
          <Text
            testID="wizard-feedback-error"
            style={[
              styles.feedbackText,
              { fontFamily: tokens.typography.families.medium, color: tokens.colors.error },
            ]}
          >
            {feedbackError}
          </Text>
        ) : null}
      </View>

      <AppBottomSheet
        visible={rotateSheetVisible}
        onClose={() => setRotateSheetVisible(false)}
        title="¿Rotar URL de Webhook?"
        testID="wizard-rotate-modal"
      >
        <View style={{ gap: tokens.spacing.space4 }}>
          <Text
            style={[
              styles.stepDesc,
              {
                fontFamily: tokens.typography.families.regular,
                color: tokens.colors.textSecondary,
              },
            ]}
          >
            La URL anterior dejará de recibir notificaciones de pago inmediatamente. Deberás copiar
            la nueva URL en portal.pey.mx → Desarrollador → Webhooks.
          </Text>
          <View style={{ gap: tokens.spacing.space2 + 2 }}>
            <AppButton
              variant="destructive"
              label={rotateMutation.isPending ? 'Rotando…' : 'Sí, generar nueva URL'}
              loading={rotateMutation.isPending}
              disabled={rotateMutation.isPending}
              onPress={() => void handleConfirmRotateWebhook()}
              testID="wizard-rotate-confirm-button"
            />
            <AppButton
              variant="outlined"
              label="Cancelar"
              onPress={() => setRotateSheetVisible(false)}
              testID="wizard-rotate-cancel-button"
            />
          </View>
        </View>
      </AppBottomSheet>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  root: {
    paddingBottom: 24,
  },
  progressTitle: {
    fontSize: 15,
    lineHeight: 20,
  },
  progressCount: {
    fontSize: 13,
    lineHeight: 18,
  },
  progressTrack: {
    height: 8,
    width: '100%',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
  },
  stepHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepTitle: {
    fontSize: 20,
    lineHeight: 26,
  },
  stepDesc: {
    fontSize: 14,
    lineHeight: 20,
  },
  infoGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  infoCell: {
    flex: 1,
    padding: 12,
    gap: 4,
  },
  infoLabel: {
    fontSize: 12,
    lineHeight: 16,
  },
  infoValue: {
    fontSize: 15,
    lineHeight: 20,
  },
  sectionLabel: {
    fontSize: 13,
    lineHeight: 18,
  },
  modeCard: {
    borderWidth: 1.5,
    padding: 14,
    gap: 4,
  },
  modeCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  modeTitle: {
    fontSize: 14,
    lineHeight: 20,
    flex: 1,
  },
  modeDesc: {
    fontSize: 12,
    lineHeight: 17,
  },
  webhookBox: {
    borderWidth: 1,
    padding: 14,
    gap: 8,
  },
  monoUrl: {
    fontSize: 12,
    lineHeight: 18,
  },
  monoSmall: {
    fontSize: 12,
    lineHeight: 16,
  },
  webhookActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  checkLabel: {
    fontSize: 14,
    lineHeight: 20,
    flex: 1,
  },
  loadingWrap: {
    paddingVertical: 40,
    alignItems: 'center',
    gap: 12,
  },
  feedbackText: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
});
