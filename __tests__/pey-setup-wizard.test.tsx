import React from 'react';
import * as Clipboard from 'expo-clipboard';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AppProviders } from '@/components/layout';
import { createQueryClient } from '@/config/queryClient';
import { PeySetupWizardScreen } from '@/features/profile/components';
import type { MerchantPeyStatus } from '@/features/profile/services/peyConfigService';
import { useUiStore } from '@/stores';

const mockFetchMerchantProfile = jest.fn();
const mockFetchPeyConfig = jest.fn();
const mockInitPeyConfig = jest.fn();
const mockUpdatePeyConfig = jest.fn();
const mockTestPeyConnection = jest.fn();
const mockRotatePeyWebhook = jest.fn();

jest.mock('@/features/authentication/services', () => {
  const actual = jest.requireActual('@/features/authentication/services');
  return {
    ...actual,
    fetchMerchantProfile: (...args: unknown[]) => mockFetchMerchantProfile(...args),
  };
});

jest.mock('@/features/profile/services/peyConfigService', () => {
  const actual = jest.requireActual('@/features/profile/services/peyConfigService');
  return {
    ...actual,
    fetchPeyConfig: (...args: unknown[]) => mockFetchPeyConfig(...args),
    initPeyConfig: (...args: unknown[]) => mockInitPeyConfig(...args),
    updatePeyConfig: (...args: unknown[]) => mockUpdatePeyConfig(...args),
    testPeyConnection: (...args: unknown[]) => mockTestPeyConnection(...args),
    rotatePeyWebhook: (...args: unknown[]) => mockRotatePeyWebhook(...args),
  };
});

function buildStatus(overrides: Partial<MerchantPeyStatus> = {}): MerchantPeyStatus {
  const base: MerchantPeyStatus = {
    connected: false,
    merchantName: 'Taquería Nemi',
    webhookUrl: null,
    bankAccountMode: 'API_KEY_DEFAULT',
    peyApiKeyConfigured: false,
    peyWebhookSecretConfigured: false,
    peyConnectivityOk: false,
    peyConnectivityMessage: null,
    peyConnectivityCheckedAt: null,
    codiEnabled: false,
    onboardingStep: 1,
    lastWebhookAt: null,
    bankAccount: null,
    bankAccountReady: true,
    readyForPayments: false,
    wizard: [
      { id: 1, title: 'Bienvenida', completed: false, detail: '' },
      { id: 2, title: 'Conectar comercio', completed: false, detail: '' },
      { id: 3, title: 'Credenciales Pey', completed: false, detail: '' },
      { id: 4, title: 'Webhooks', completed: false, detail: '' },
      { id: 5, title: 'Verificar conexión', completed: false, detail: '' },
      { id: 6, title: 'Activar cobros CoDi', completed: false, detail: '' },
    ],
    ...overrides,
  };
  return base;
}

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <AppProviders
      client={createQueryClient()}
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      {ui}
    </AppProviders>
  );
}

describe('PeySetupWizardScreen (Asistente de 6 pasos)', () => {
  let state: MerchantPeyStatus;

  beforeEach(() => {
    jest.clearAllMocks();
    useUiStore.setState({
      authenticatedUser: {
        id: 'merchant-1',
        email: 'demo@nemipay.mx',
        displayName: 'Taquería Nemi',
      },
      sessionStatus: 'authenticated',
      shiftActive: false,
    });

    state = buildStatus();

    mockFetchMerchantProfile.mockResolvedValue({
      id: 'merchant-1',
      name: 'Taquería Nemi',
      createdAt: '2026-12-01T00:00:00.000Z',
    });

    mockFetchPeyConfig.mockImplementation(async () => ({ ...state }));

    mockInitPeyConfig.mockImplementation(async (merchantName?: string) => {
      state = buildStatus({
        connected: true,
        merchantName: merchantName ?? 'Taquería Nemi',
        webhookUrl: 'https://test-project.supabase.co/functions/v1/pey-webhook/wh_token_123456',
        onboardingStep: 2,
        wizard: [
          { id: 1, title: 'Bienvenida', completed: true, detail: '' },
          { id: 2, title: 'Conectar comercio', completed: true, detail: '' },
          { id: 3, title: 'Credenciales Pey', completed: false, detail: '' },
          { id: 4, title: 'Webhooks', completed: false, detail: '' },
          { id: 5, title: 'Verificar conexión', completed: false, detail: '' },
          { id: 6, title: 'Activar cobros CoDi', completed: false, detail: '' },
        ],
      });
      return { ...state };
    });

    mockUpdatePeyConfig.mockImplementation(async (input) => {
      const apiKeyConfigured = state.peyApiKeyConfigured || Boolean(input.peyApiKey);
      const whsecConfigured = state.peyWebhookSecretConfigured || Boolean(input.peyWebhookSecret);
      const mode = input.bankAccountMode ?? state.bankAccountMode;
      const codiEnabled = input.codiEnabled ?? state.codiEnabled;
      const connectivityOk = input.peyApiKey ? false : state.peyConnectivityOk;
      const ready =
        state.connected && apiKeyConfigured && whsecConfigured && connectivityOk && state.bankAccountReady;

      state = buildStatus({
        ...state,
        bankAccountMode: mode,
        peyApiKeyConfigured: apiKeyConfigured,
        peyWebhookSecretConfigured: whsecConfigured,
        peyConnectivityOk: connectivityOk,
        codiEnabled,
        readyForPayments: ready,
        onboardingStep: codiEnabled ? 6 : whsecConfigured ? 4 : apiKeyConfigured ? 3 : 2,
        wizard: [
          { id: 1, title: 'Bienvenida', completed: true, detail: '' },
          { id: 2, title: 'Conectar comercio', completed: state.connected, detail: '' },
          { id: 3, title: 'Credenciales Pey', completed: apiKeyConfigured, detail: '' },
          { id: 4, title: 'Webhooks', completed: whsecConfigured, detail: '' },
          { id: 5, title: 'Verificar conexión', completed: connectivityOk, detail: '' },
          { id: 6, title: 'Activar cobros CoDi', completed: ready && codiEnabled, detail: '' },
        ],
      });
      return { ...state };
    });

    mockTestPeyConnection.mockImplementation(async () => {
      state = buildStatus({
        ...state,
        peyConnectivityOk: true,
        peyConnectivityMessage: 'Conexión verificada con Pey CoDi API.',
        readyForPayments: true,
        onboardingStep: 5,
        wizard: [
          { id: 1, title: 'Bienvenida', completed: true, detail: '' },
          { id: 2, title: 'Conectar comercio', completed: true, detail: '' },
          { id: 3, title: 'Credenciales Pey', completed: true, detail: '' },
          { id: 4, title: 'Webhooks', completed: true, detail: '' },
          { id: 5, title: 'Verificar conexión', completed: true, detail: '' },
          { id: 6, title: 'Activar cobros CoDi', completed: false, detail: '' },
        ],
      });
      return { ...state };
    });
  });

  it('recorre los 6 pasos: bienvenida, generar webhook, API key, whsec_, prueba real y activación', async () => {
    const onGoToCollectPress = jest.fn();
    renderWithProviders(
      <PeySetupWizardScreen onBackPress={jest.fn()} onGoToCollectPress={onGoToCollectPress} />
    );

    // Paso 1: Bienvenida
    await waitFor(() => {
      expect(screen.getByTestId('wizard-step1-next')).toBeOnTheScreen();
    });
    expect(screen.getByTestId('wizard-progress-label')).toHaveTextContent('0 de 6 pasos');
    await fireEvent.press(screen.getByTestId('wizard-step1-next'));

    // Paso 2: Generar enlace de Webhook
    expect(screen.getByTestId('wizard-init-button')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('wizard-init-button'));

    await waitFor(() => {
      expect(mockInitPeyConfig).toHaveBeenCalledWith('Taquería Nemi');
      expect(screen.getByTestId('wizard-api-key-input')).toBeOnTheScreen();
    });

    // Paso 3: Guardar API Key y modo API_KEY_DEFAULT
    await fireEvent.changeText(
      screen.getByTestId('wizard-api-key-input'),
      'pey_live_secret_123456'
    );
    await fireEvent.press(screen.getByTestId('wizard-mode-default'));
    await fireEvent.press(screen.getByTestId('wizard-save-key-button'));

    await waitFor(() => {
      expect(mockUpdatePeyConfig).toHaveBeenCalledWith({
        peyApiKey: 'pey_live_secret_123456',
        bankAccountMode: 'API_KEY_DEFAULT',
      });
      expect(screen.getByTestId('wizard-webhook-url')).toHaveTextContent(
        'https://test-project.supabase.co/functions/v1/pey-webhook/wh_token_123456'
      );
    });

    // Paso 4: Copiar URL y guardar whsec_
    await fireEvent.press(screen.getByTestId('wizard-copy-webhook-button'));
    await waitFor(() => {
      expect(Clipboard.setStringAsync).toHaveBeenCalledWith(
        'https://test-project.supabase.co/functions/v1/pey-webhook/wh_token_123456'
      );
    });

    await fireEvent.changeText(
      screen.getByTestId('wizard-whsec-input'),
      'whsec_dGVzdC1zZWNyZXQtMzItYnl0ZXMtbG9uZy0xMjM0NTY='
    );
    await fireEvent.press(screen.getByTestId('wizard-save-whsec-button'));

    await waitFor(() => {
      expect(mockUpdatePeyConfig).toHaveBeenCalledWith({
        peyWebhookSecret: 'whsec_dGVzdC1zZWNyZXQtMzItYnl0ZXMtbG9uZy0xMjM0NTY=',
      });
      expect(screen.getByTestId('wizard-test-button')).toBeOnTheScreen();
    });

    // Paso 5: Probar conexión real
    await fireEvent.press(screen.getByTestId('wizard-test-button'));

    await waitFor(() => {
      expect(mockTestPeyConnection).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('wizard-enable-button')).toBeOnTheScreen();
    });

    // Paso 6: Activar cobros CoDi
    await fireEvent.press(screen.getByTestId('wizard-enable-button'));

    await waitFor(() => {
      expect(mockUpdatePeyConfig).toHaveBeenCalledWith({ codiEnabled: true });
      expect(screen.getByTestId('wizard-progress-label')).toHaveTextContent('6 de 6 pasos');
      expect(screen.getByTestId('wizard-go-collect-button')).toBeOnTheScreen();
    });

    await fireEvent.press(screen.getByTestId('wizard-go-collect-button'));
    expect(onGoToCollectPress).toHaveBeenCalledTimes(1);
  });
});
