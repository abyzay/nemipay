import { z } from 'zod';
import { apiClient } from '@/services/api';
import { supabase } from '@/services/supabase';
import type { BankAccountCodiStatus, BankAccountEntityType, Database } from '@/types/database';

export interface BankAccountRecord {
  peyBankAccountId: string;
  alias: string;
  legalName: string;
  clabe: string;
  bankName: string | null;
  entityType: BankAccountEntityType;
  taxId: string | null;
  codiStatus: BankAccountCodiStatus;
  errorMessage: string | null;
  registeredAt: string;
  activatedAt: string | null;
}

export interface RegisterBankAccountInput {
  clabe: string;
  legalName: string;
  entityType: BankAccountEntityType;
  taxId?: string;
  bankName?: string;
  alias?: string;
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

const manageBankAccountResponseSchema = z.object({
  bankAccount: bankAccountDtoSchema.nullable(),
});

type DbBankAccountRow = Database['public']['Tables']['merchant_bank_accounts']['Row'];

function mapDbRowToBankAccount(row: DbBankAccountRow): BankAccountRecord {
  return {
    peyBankAccountId: row.pey_bank_account_id,
    alias: row.alias,
    legalName: row.legal_name,
    clabe: row.clabe,
    bankName: row.bank_name ?? null,
    entityType: row.entity_type,
    taxId: row.tax_id ?? null,
    codiStatus: row.codi_status,
    errorMessage: row.error_message ?? null,
    registeredAt: row.registered_at,
    activatedAt: row.activated_at ?? null,
  };
}

export async function fetchBankAccount(userId: string): Promise<BankAccountRecord | null> {
  const { data, error } = await supabase
    .from('merchant_bank_accounts')
    .select(
      'merchant_id, pey_bank_account_id, alias, legal_name, clabe, bank_name, entity_type, tax_id, codi_status, error_message, registered_at, activated_at, updated_at'
    )
    .eq('merchant_id', userId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  if (!data) {
    return null;
  }

  return mapDbRowToBankAccount(data);
}

export async function registerBankAccount(
  input: RegisterBankAccountInput
): Promise<BankAccountRecord> {
  const payload: RegisterBankAccountInput = {
    clabe: input.clabe.replace(/\D/g, ''),
    legalName: input.legalName.trim(),
    entityType: input.entityType,
    ...(input.taxId?.trim() ? { taxId: input.taxId.trim().toUpperCase() } : {}),
    ...(input.bankName?.trim() ? { bankName: input.bankName.trim() } : {}),
    ...(input.alias?.trim() ? { alias: input.alias.trim() } : {}),
  };

  const result = await apiClient.post<
    { bankAccount: BankAccountRecord | null },
    RegisterBankAccountInput
  >('/manage-bank-account', payload, {
    schema: manageBankAccountResponseSchema,
  });

  if (!result.bankAccount) {
    throw new Error('No se recibió confirmación de la cuenta bancaria.');
  }

  return result.bankAccount;
}

export async function syncBankAccountStatus(): Promise<BankAccountRecord | null> {
  const result = await apiClient.get<{ bankAccount: BankAccountRecord | null }>(
    '/manage-bank-account',
    {
      params: { sync: '1' },
      schema: manageBankAccountResponseSchema,
    }
  );
  return result.bankAccount;
}
