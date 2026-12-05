import { z } from 'zod';
import { apiClient, ApiError } from '@/services/api';
import type { BankAccountMode } from '@/types/database';
import type { BankAccountRecord } from './bankAccountService';

export interface PeyWizardStep {
  id: number;
  title: string;
  completed: boolean;
  detail: string;
}

export interface MerchantPeyStatus {
  connected: boolean;
  merchantName: string | null;
  webhookUrl: string | null;
  bankAccountMode: BankAccountMode;
  peyApiKeyConfigured: boolean;
  peyWebhookSecretConfigured: boolean;
  peyConnectivityOk: boolean;
  peyConnectivityMessage: string | null;
  peyConnectivityCheckedAt: string | null;
  codiEnabled: boolean;
  onboardingStep: number;
  lastWebhookAt: string | null;
  bankAccount: BankAccountRecord | null;
  bankAccountReady: boolean;
  readyForPayments: boolean;
  wizard: PeyWizardStep[];
}

export interface UpdatePeyConfigInput {
  peyApiKey?: string;
  peyWebhookSecret?: string;
  bankAccountMode?: BankAccountMode;
  codiEnabled?: boolean;
}

const bankAccountDtoSchema = z.object({
  peyBankAccountId: z.string().min(1),
  alias: z.string(),
  legalName: z.string(),
  clabe: z.string(),
  bankName: z.string().nullable(),
  entityType: z.enum(['PERSON', 'BUSINESS']),
  taxId: z.string().nullable(),
  codiStatus: z.enum(['PENDING', 'PROCESSING', 'ACTIVE', 'ERROR']),
  errorMessage: z.string().nullable(),
  registeredAt: z.string(),
  activatedAt: z.string().nullable(),
});

const wizardStepSchema = z.object({
  id: z.number().int().min(1).max(6),
  title: z.string(),
  completed: z.boolean(),
  detail: z.string(),
});

const merchantPeyStatusSchema = z.object({
  connected: z.boolean(),
  merchantName: z.string().nullable(),
  webhookUrl: z.string().nullable(),
  bankAccountMode: z.enum(['API_KEY_DEFAULT', 'REGISTERED_BANK_ACCOUNT']),
  peyApiKeyConfigured: z.boolean(),
  peyWebhookSecretConfigured: z.boolean(),
  peyConnectivityOk: z.boolean(),
  peyConnectivityMessage: z.string().nullable(),
  peyConnectivityCheckedAt: z.string().nullable(),
  codiEnabled: z.boolean(),
  onboardingStep: z.number().int().min(1).max(6),
  lastWebhookAt: z.string().nullable(),
  bankAccount: bankAccountDtoSchema.nullable(),
  bankAccountReady: z.boolean(),
  readyForPayments: z.boolean(),
  wizard: z.array(wizardStepSchema),
});

export async function fetchPeyConfig(): Promise<MerchantPeyStatus> {
  return await apiClient.get<MerchantPeyStatus>('/manage-pey-config', {
    schema: merchantPeyStatusSchema,
  });
}

export async function initPeyConfig(merchantName?: string): Promise<MerchantPeyStatus> {
  return await apiClient.post<MerchantPeyStatus, { action: 'init'; merchantName?: string }>(
    '/manage-pey-config',
    {
      action: 'init',
      ...(merchantName?.trim() ? { merchantName: merchantName.trim() } : {}),
    },
    { schema: merchantPeyStatusSchema }
  );
}

export async function updatePeyConfig(input: UpdatePeyConfigInput): Promise<MerchantPeyStatus> {
  return await apiClient.post<MerchantPeyStatus, UpdatePeyConfigInput & { action: 'update' }>(
    '/manage-pey-config',
    {
      action: 'update',
      ...input,
    },
    { schema: merchantPeyStatusSchema }
  );
}

export async function testPeyConnection(): Promise<MerchantPeyStatus> {
  return await apiClient.post<MerchantPeyStatus, { action: 'test' }>(
    '/manage-pey-config',
    { action: 'test' },
    { schema: merchantPeyStatusSchema }
  );
}

export async function rotatePeyWebhook(): Promise<MerchantPeyStatus> {
  return await apiClient.post<MerchantPeyStatus, { action: 'rotate_webhook' }>(
    '/manage-pey-config',
    { action: 'rotate_webhook' },
    { schema: merchantPeyStatusSchema }
  );
}

const PEY_SETUP_REQUIRED_CODES = new Set([
  'PEY_API_KEY_REQUIRED',
  'PEY_WEBHOOK_SECRET_REQUIRED',
  'PEY_NOT_ENABLED',
  'PEY_NOT_INITIALIZED',
  'BANK_ACCOUNT_NOT_CONFIGURED',
  'BANK_ACCOUNT_NOT_ACTIVE',
]);

export function isPeySetupRequiredError(error: unknown): boolean {
  return (
    error instanceof ApiError && error.status === 412 && PEY_SETUP_REQUIRED_CODES.has(error.code)
  );
}
