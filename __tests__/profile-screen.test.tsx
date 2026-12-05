import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AppProviders } from '@/components/layout';
import { createQueryClient } from '@/config/queryClient';
import type { MerchantProfile } from '@/features/authentication/types';
import { ProfileScreen } from '@/features/profile/components';
import type { BankAccountRecord } from '@/features/profile/services/bankAccountService';
import type { MerchantPeyStatus } from '@/features/profile/services/peyConfigService';
import { useUiStore } from '@/stores';

const mockFetchMerchantProfile = jest.fn();
const mockUpdateMerchantProfile = jest.fn();
const mockFetchBankAccount = jest.fn();
const mockRegisterBankAccount = jest.fn();
const mockSyncBankAccountStatus = jest.fn();
const mockFetchPeyConfig = jest.fn();

jest.mock('@/features/authentication/services', () => {
  const actual = jest.requireActual('@/features/authentication/services');
  return {
    ...actual,
    fetchMerchantProfile: (...args: unknown[]) => mockFetchMerchantProfile(...args),
    updateMerchantProfile: (...args: unknown[]) => mockUpdateMerchantProfile(...args),
  };
});

jest.mock('@/features/profile/services/bankAccountService', () => {
  const actual = jest.requireActual('@/features/profile/services/bankAccountService');
  return {
    ...actual,
    fetchBankAccount: (...args: unknown[]) => mockFetchBankAccount(...args),
    registerBankAccount: (...args: unknown[]) => mockRegisterBankAccount(...args),
    syncBankAccountStatus: (...args: unknown[]) => mockSyncBankAccountStatus(...args),
  };
});

jest.mock('@/features/profile/services/peyConfigService', () => {
  const actual = jest.requireActual('@/features/profile/services/peyConfigService');
  return {
    ...actual,
    fetchPeyConfig: (...args: unknown[]) => mockFetchPeyConfig(...args),
  };
});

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

describe('ProfileScreen (Mi perfil)', () => {
  let merchantState: MerchantProfile;
  let bankAccountState: BankAccountRecord | null;
  let peyStatusState: MerchantPeyStatus;

  beforeEach(() => {
    jest.clearAllMocks();
    useUiStore.setState({
      authenticatedUser: {
        id: 'merchant-1',
        email: 'demo@nemipay.mx',
        displayName: 'Tacos Nemi',
      },
      sessionStatus: 'authenticated',
      shiftActive: false,
    });

    merchantState = {
      id: 'merchant-1',
      name: 'Tacos Nemi',
      ownerName: 'María López',
      phone: '+52 55 1234 5678',
      clabe: null,
      bankName: null,
      notificationsEnabled: true,
      voiceAnnouncementsEnabled: true,
      createdAt: '2026-11-25T00:00:00.000Z',
    };
    bankAccountState = null;
    peyStatusState = {
      connected: false,
      merchantName: 'Tacos Nemi',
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
    };

    mockFetchPeyConfig.mockImplementation(async () => ({ ...peyStatusState }));

    mockFetchMerchantProfile.mockImplementation(async () => ({ ...merchantState }));
    mockUpdateMerchantProfile.mockImplementation(async (_id, patch) => {
      merchantState = {
        ...merchantState,
        ...patch,
      };
      return { ...merchantState };
    });
    mockFetchBankAccount.mockImplementation(async () =>
      bankAccountState ? { ...bankAccountState } : null
    );
    mockRegisterBankAccount.mockImplementation(async (input) => {
      bankAccountState = {
        peyBankAccountId: 'ba-test-1',
        alias: input.alias ?? 'Tacos Nemi',
        legalName: input.legalName,
        clabe: input.clabe,
        bankName: input.bankName ?? null,
        entityType: input.entityType,
        taxId: input.taxId ?? null,
        codiStatus: 'PENDING',
        errorMessage: null,
        registeredAt: '2026-12-01T00:00:00.000Z',
        activatedAt: null,
      };
      return { ...bankAccountState };
    });
    mockSyncBankAccountStatus.mockImplementation(async () => {
      if (!bankAccountState) return null;
      bankAccountState = {
        ...bankAccountState,
        codiStatus: 'ACTIVE',
        activatedAt: '2026-12-01T00:05:00.000Z',
      };
      return { ...bankAccountState };
    });
  });

  it('muestra botón Iniciar configuración, edita Mis datos y configura cuenta CLABE de 18 dígitos', async () => {
    const onOpenSetupWizardPress = jest.fn();
    await renderWithProviders(
      <ProfileScreen
        onBackPress={jest.fn()}
        onOpenSetupWizardPress={onOpenSetupWizardPress}
        onLogoutPress={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('profile-merchant-name')).toHaveTextContent('María López');
    });

    expect(screen.getByTestId('profile-pey-setup-card')).toBeOnTheScreen();
    expect(screen.getByTestId('profile-start-setup-button')).toHaveTextContent(
      'Iniciar configuración'
    );
    await fireEvent.press(screen.getByTestId('profile-start-setup-button'));
    expect(onOpenSetupWizardPress).toHaveBeenCalledTimes(1);

    expect(screen.getByTestId('profile-backdrop')).toBeOnTheScreen();
    expect(screen.getByTestId('profile-business-subtitle')).toHaveTextContent('Tacos Nemi');
    expect(screen.getByTestId('profile-contact-subtitle')).toHaveTextContent('+52 55 1234 5678');
    expect(screen.getByTestId('profile-menu-data')).toBeOnTheScreen();
    expect(screen.getByTestId('profile-menu-payment')).toBeOnTheScreen();
    expect(screen.getByTestId('profile-menu-notifications')).toBeOnTheScreen();
    expect(screen.getByTestId('profile-menu-help')).toBeOnTheScreen();
    expect(screen.getByTestId('profile-logout-button')).toBeOnTheScreen();
    expect(screen.getByTestId('profile-footer-logo')).toBeOnTheScreen();

    // Editar Mis datos
    await fireEvent.press(screen.getByTestId('profile-menu-data'));
    expect(screen.getByTestId('profile-data-modal')).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByTestId('profile-data-owner-input'), 'María González');
    await fireEvent.changeText(screen.getByTestId('profile-data-phone-input'), '+52 55 9999 0000');
    await fireEvent.press(screen.getByTestId('profile-data-save-button'));

    await waitFor(() => {
      expect(mockUpdateMerchantProfile).toHaveBeenCalledWith(
        'merchant-1',
        expect.objectContaining({
          name: 'Tacos Nemi',
          ownerName: 'María González',
          phone: '+52 55 9999 0000',
        })
      );
      expect(screen.getByTestId('profile-merchant-name')).toHaveTextContent('María González');
    });

    // Configurar Cuenta CLABE (valida 18 dígitos)
    await fireEvent.press(screen.getByTestId('profile-menu-payment'));
    expect(screen.getByTestId('profile-payment-method-modal')).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByTestId('profile-clabe-input'), '012180');
    await fireEvent.press(screen.getByTestId('profile-clabe-save-button'));
    expect(screen.getByTestId('profile-sheet-error')).toHaveTextContent(
      'La cuenta CLABE debe tener exactamente 18 dígitos.'
    );

    await fireEvent.changeText(screen.getByTestId('profile-clabe-input'), '012180015826225713');
    await fireEvent.press(screen.getByTestId('profile-entity-business-chip'));
    await fireEvent.changeText(screen.getByTestId('profile-tax-id-input'), 'nem260101abc');
    await fireEvent.press(screen.getByTestId('profile-bank-chip-BBVA'));
    await fireEvent.press(screen.getByTestId('profile-clabe-save-button'));

    await waitFor(() => {
      expect(mockRegisterBankAccount).toHaveBeenCalledWith({
        clabe: '012180015826225713',
        legalName: 'María González',
        entityType: 'BUSINESS',
        taxId: 'NEM260101ABC',
        bankName: 'BBVA',
        alias: 'Tacos Nemi',
      });
      expect(screen.getByTestId('profile-bank-status-badge')).toHaveTextContent(
        'En verificación con Banxico'
      );
    });

    await fireEvent.press(screen.getByTestId('profile-bank-sync-button'));
    await waitFor(() => {
      expect(mockSyncBankAccountStatus).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('profile-bank-status-badge')).toHaveTextContent(
        'Cuenta activa en CoDi'
      );
      expect(screen.getByText('Activa · •••• 5713')).toBeOnTheScreen();
    });
  });

  it('permite gestionar notificaciones, turno y confirmar cerrar sesión', async () => {
    const onLogoutPress = jest.fn();
    await renderWithProviders(
      <ProfileScreen onBackPress={jest.fn()} onLogoutPress={onLogoutPress} />
    );

    await waitFor(() => {
      expect(screen.getByTestId('profile-menu-notifications')).toBeOnTheScreen();
    });

    await fireEvent.press(screen.getByTestId('profile-menu-notifications'));
    expect(screen.getByTestId('profile-notifications-modal')).toBeOnTheScreen();

    await fireEvent(screen.getByTestId('profile-notifications-switch'), 'valueChange', false);
    await waitFor(() => {
      expect(mockUpdateMerchantProfile).toHaveBeenCalledWith('merchant-1', {
        notificationsEnabled: false,
      });
    });

    await fireEvent.press(screen.getByTestId('profile-shift-toggle-button'));
    await waitFor(() => {
      expect(useUiStore.getState().shiftActive).toBe(true);
    });

    await fireEvent.press(screen.getByTestId('profile-notifications-close-button'));

    // Cerrar sesión con confirmación
    await fireEvent.press(screen.getByTestId('profile-logout-button'));
    expect(screen.getByTestId('profile-logout-modal')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('profile-logout-confirm-button'));
    expect(onLogoutPress).toHaveBeenCalledTimes(1);
  });
});
