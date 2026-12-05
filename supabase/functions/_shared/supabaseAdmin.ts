import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import type {
  BankAccountCodiStatus,
  BankAccountEntityType,
  BankAccountMode,
} from './schemas.ts';

export type ChargeStatus =
  | 'CREATING'
  | 'AWAITING_PAYMENT'
  | 'CONFIRMED'
  | 'EXPIRED'
  | 'FAILED'
  | 'CANCELLED'
  | 'UNDER_REVIEW';

export interface ChargeItemSnapshot {
  productId: string;
  name: string;
  priceCents: number;
  quantity: number;
}

export type SplitMode = 'EQUAL' | 'CUSTOM' | 'FREE';

export type BillStatus = 'OPEN' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED' | 'EXPIRED';

export interface ChargeRow {
  id: string;
  merchant_id: string;
  amount_cents: number;
  currency: string;
  concept: string;
  items: ChargeItemSnapshot[] | null;
  status: ChargeStatus;
  idempotency_key: string;
  request_hash: string;
  pey_reference: string | null;
  pey_transaction_id: string | null;
  qr_payload: string | null;
  expires_at: string;
  paid_at: string | null;
  paid_after_expiry: boolean;
  failure_reason: string | null;
  last_checked_at: string | null;
  bill_id?: string | null;
  participant_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface BillRow {
  id: string;
  merchant_id: string;
  concept: string;
  items: ChargeItemSnapshot[] | null;
  total_cents: number;
  split_mode: SplitMode;
  status: BillStatus;
  idempotency_key: string;
  request_hash: string;
  collected_cents: number;
  overpaid_cents: number;
  expires_at: string;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface BillParticipantRow {
  id: string;
  bill_id: string;
  position: number;
  label: string;
  share_cents: number | null;
  created_at: string;
}

export interface BillParticipantDto {
  id: string;
  position: number;
  label: string;
  shareCents: number | null;
}

export interface CreateBillRpcResult {
  isReplay: boolean;
  bill: BillRow;
  participants: BillParticipantRow[];
}

export interface ProductRow {
  id: string;
  merchant_id: string;
  name: string;
  price_cents: number;
  active: boolean;
}

export interface WebhookEventRow {
  id: string;
  webhook_id: string;
  type: string | null;
  payload: unknown;
  received_at: string;
  processed_at: string | null;
  error: string | null;
}

export interface MerchantBankAccountRow {
  merchant_id: string;
  pey_bank_account_id: string;
  alias: string;
  legal_name: string;
  clabe: string;
  bank_name: string | null;
  entity_type: BankAccountEntityType;
  tax_id: string | null;
  codi_status: BankAccountCodiStatus;
  error_message: string | null;
  registered_at: string;
  activated_at: string | null;
  updated_at: string;
}

export interface BankAccountDto {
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

export interface MerchantPeyConfigRow {
  merchant_id: string;
  webhook_token_hash: string | null;
  webhook_url: string | null;
  bank_account_mode: BankAccountMode;
  pey_api_key_configured: boolean;
  pey_webhook_secret_configured: boolean;
  pey_connectivity_ok: boolean;
  pey_connectivity_message: string | null;
  pey_connectivity_checked_at: string | null;
  codi_enabled: boolean;
  onboarding_step: number;
  last_webhook_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface MerchantPeySecretsRow {
  merchant_id: string;
  pey_api_key_enc: string | null;
  pey_webhook_secret_enc: string | null;
  updated_at: string;
}

export interface PeyWizardStepDto {
  id: number;
  title: string;
  completed: boolean;
  detail: string;
}

export interface MerchantPeyStatusDto {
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
  bankAccount: BankAccountDto | null;
  bankAccountReady: boolean;
  readyForPayments: boolean;
  wizard: PeyWizardStepDto[];
}

export function buildMerchantPeyStatusDto(
  config: MerchantPeyConfigRow | null,
  bankAccount: MerchantBankAccountRow | null,
  merchantName: string | null
): MerchantPeyStatusDto {
  const connected = Boolean(config?.webhook_url);
  const bankAccountMode: BankAccountMode = config?.bank_account_mode ?? 'API_KEY_DEFAULT';
  const peyApiKeyConfigured = Boolean(config?.pey_api_key_configured);
  const peyWebhookSecretConfigured = Boolean(config?.pey_webhook_secret_configured);
  const peyConnectivityOk = Boolean(config?.pey_connectivity_ok);
  const codiEnabled = Boolean(config?.codi_enabled);
  const onboardingStep = config?.onboarding_step ?? 1;
  const bankDto = bankAccount ? toBankAccountDto(bankAccount) : null;
  const bankAccountReady =
    bankAccountMode === 'API_KEY_DEFAULT' || bankDto?.codiStatus === 'ACTIVE';
  const readyForPayments = Boolean(
    connected &&
      peyApiKeyConfigured &&
      peyWebhookSecretConfigured &&
      peyConnectivityOk &&
      bankAccountReady
  );

  const step1Done = connected || onboardingStep >= 2;
  const step2Done = connected;
  const step3Done = peyApiKeyConfigured;
  const step4Done = peyWebhookSecretConfigured;
  const step5Done = peyConnectivityOk && bankAccountReady;
  const step6Done = readyForPayments && codiEnabled;

  return {
    connected,
    merchantName,
    webhookUrl: config?.webhook_url ?? null,
    bankAccountMode,
    peyApiKeyConfigured,
    peyWebhookSecretConfigured,
    peyConnectivityOk,
    peyConnectivityMessage: config?.pey_connectivity_message ?? null,
    peyConnectivityCheckedAt: config?.pey_connectivity_checked_at ?? null,
    codiEnabled,
    onboardingStep,
    lastWebhookAt: config?.last_webhook_at ?? null,
    bankAccount: bankDto,
    bankAccountReady,
    readyForPayments,
    wizard: [
      {
        id: 1,
        title: 'Bienvenida',
        completed: step1Done,
        detail: step1Done
          ? 'Negocio y moneda MXN verificados'
          : 'Revisa los datos de tu negocio en MXN',
      },
      {
        id: 2,
        title: 'Conectar comercio',
        completed: step2Done,
        detail: step2Done ? 'URL única de Webhook generada' : 'Genera tu enlace único en NemiPay',
      },
      {
        id: 3,
        title: 'Credenciales Pey',
        completed: step3Done,
        detail: step3Done
          ? 'API Key cifrada en el servidor'
          : 'Ingresa tu API Key de portal.pey.mx',
      },
      {
        id: 4,
        title: 'Webhooks',
        completed: step4Done,
        detail: step4Done ? 'whsec_ configurado' : 'Registra tu Webhook en portal.pey.mx',
      },
      {
        id: 5,
        title: 'Verificar conexión',
        completed: step5Done,
        detail: step5Done
          ? 'Conexión real verificada con Pey'
          : !peyConnectivityOk
            ? 'Prueba tu API Key en vivo'
            : 'Activa tu cuenta CLABE en CoDi',
      },
      {
        id: 6,
        title: 'Activar cobros CoDi',
        completed: step6Done,
        detail: step6Done ? 'Listo para cobrar con QR CoDi' : 'Habilita los cobros en la app',
      },
    ],
  };
}
export function toBankAccountDto(row: MerchantBankAccountRow): BankAccountDto {
  return {
    peyBankAccountId: row.pey_bank_account_id,
    alias: row.alias,
    legalName: row.legal_name,
    clabe: row.clabe,
    bankName: row.bank_name,
    entityType: row.entity_type,
    taxId: row.tax_id,
    codiStatus: row.codi_status,
    errorMessage: row.error_message,
    registeredAt: row.registered_at,
    activatedAt: row.activated_at,
  };
}

export interface ChargeDto {
  id: string;
  status: ChargeStatus;
  amountCents: number;
  currency: string;
  concept: string;
  items: ChargeItemSnapshot[] | null;
  qrPayload: string | null;
  expiresAt: string;
  paidAt: string | null;
  paidAfterExpiry: boolean;
  failureReason: string | null;
  billId: string | null;
  participantId: string | null;
  createdAt: string;
}

export function toChargeDto(row: ChargeRow): ChargeDto {
  return {
    id: row.id,
    status: row.status,
    amountCents: row.amount_cents,
    currency: row.currency,
    concept: row.concept,
    items: row.items,
    qrPayload: row.qr_payload,
    expiresAt: row.expires_at,
    paidAt: row.paid_at,
    paidAfterExpiry: row.paid_after_expiry,
    failureReason: row.failure_reason,
    billId: row.bill_id ?? null,
    participantId: row.participant_id ?? null,
    createdAt: row.created_at,
  };
}

export function toBillParticipantDto(row: BillParticipantRow): BillParticipantDto {
  return {
    id: row.id,
    position: row.position,
    label: row.label,
    shareCents: row.share_cents,
  };
}

export function createSupabaseAdminClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceRoleKey) {
    throw new Error('Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en el entorno.');
  }
  return createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

const CHARGE_COLUMNS =
  'id, merchant_id, amount_cents, currency, concept, items, status, idempotency_key, request_hash, pey_reference, pey_transaction_id, qr_payload, expires_at, paid_at, paid_after_expiry, failure_reason, last_checked_at, bill_id, participant_id, created_at, updated_at';

export interface ReserveShareRpcResult {
  isReplay: boolean;
  charge: ChargeRow;
}

export interface EdgeRepository {
  countRecentCharges(merchantId: string, sinceIso: string): Promise<number>;
  consumeRateLimit(
    merchantId: string,
    action: string,
    limit: number,
    windowSeconds: number
  ): Promise<boolean>;
  findChargeByIdempotencyKey(merchantId: string, idempotencyKey: string): Promise<ChargeRow | null>;
  findActiveProductsByIds(merchantId: string, productIds: string[]): Promise<ProductRow[]>;
  insertCreatingCharge(input: {
    merchantId: string;
    amountCents: number;
    concept: string;
    items: ChargeItemSnapshot[] | null;
    idempotencyKey: string;
    requestHash: string;
    expiresAt: string;
  }): Promise<ChargeRow>;
  getChargeById(chargeId: string): Promise<ChargeRow | null>;
  findChargeByPeyReference(peyReference: string): Promise<ChargeRow | null>;
  claimCheckTurn(chargeId: string, minAgeSeconds: number): Promise<ChargeRow | null>;
  applyTransition(params: {
    chargeId: string;
    to: ChargeStatus;
    peyReference?: string | null;
    peyTransactionId?: string | null;
    qrPayload?: string | null;
    paidAt?: string | null;
    failureReason?: string | null;
  }): Promise<ChargeRow>;
  claimWebhookEvent(input: {
    webhookId: string;
    type: string | null;
    payload: unknown;
    merchantId?: string | null;
  }): Promise<{ claimed: boolean; eventId: string | null }>;
  markWebhookProcessed(webhookId: string, error?: string | null): Promise<void>;
  acquireReconcileLease(name: string, ttlSeconds: number): Promise<boolean>;
  releaseReconcileLease(name: string): Promise<void>;
  listChargesForReconciliation(limit: number): Promise<ChargeRow[]>;
  createBill(input: {
    merchantId: string;
    concept: string;
    items: ChargeItemSnapshot[] | null;
    totalCents: number;
    splitMode: SplitMode;
    idempotencyKey: string;
    requestHash: string;
    ttlSeconds: number;
    people?: number | null;
    shares?: { label?: string; amountCents: number }[] | null;
  }): Promise<CreateBillRpcResult>;
  reserveShare(input: {
    merchantId: string;
    billId: string;
    participantId?: string | null;
    amountCents?: number | null;
    label?: string | null;
    idempotencyKey: string;
    requestHash: string;
    ttlSeconds: number;
    maxLiveShares: number;
  }): Promise<ReserveShareRpcResult>;
  cancelBill(merchantId: string, billId: string): Promise<BillRow>;
  expireStaleBills(): Promise<number>;
  getMerchantBankAccount(merchantId: string): Promise<MerchantBankAccountRow | null>;
  upsertMerchantBankAccount(input: {
    merchantId: string;
    peyBankAccountId: string;
    alias: string;
    legalName: string;
    clabe: string;
    bankName: string | null;
    entityType: BankAccountEntityType;
    taxId: string | null;
    codiStatus: BankAccountCodiStatus;
    errorMessage?: string | null;
  }): Promise<MerchantBankAccountRow>;
  updateBankAccountStatusByPeyId(input: {
    peyBankAccountId: string;
    codiStatus: BankAccountCodiStatus;
    errorMessage?: string | null;
    merchantId?: string;
  }): Promise<MerchantBankAccountRow | null>;
  getMerchantName(merchantId: string): Promise<string | null>;
  updateMerchantName(merchantId: string, name: string): Promise<void>;
  getMerchantPeyConfig(merchantId: string): Promise<MerchantPeyConfigRow | null>;
  findMerchantPeyConfigByWebhookTokenHash(
    tokenHash: string
  ): Promise<MerchantPeyConfigRow | null>;
  upsertMerchantPeyConfig(
    merchantId: string,
    patch: Partial<
      Omit<MerchantPeyConfigRow, 'merchant_id' | 'created_at' | 'updated_at'>
    >
  ): Promise<MerchantPeyConfigRow>;
  getMerchantPeySecrets(merchantId: string): Promise<MerchantPeySecretsRow | null>;
  upsertMerchantPeySecrets(
    merchantId: string,
    patch: {
      pey_api_key_enc?: string | null;
      pey_webhook_secret_enc?: string | null;
    }
  ): Promise<MerchantPeySecretsRow>;
}

export function createSupabaseEdgeRepository(client: SupabaseClient): EdgeRepository {
  return {
    async countRecentCharges(merchantId, sinceIso) {
      const { count, error } = await client
        .from('charges')
        .select('id', { count: 'exact', head: true })
        .eq('merchant_id', merchantId)
        .gte('created_at', sinceIso);
      if (error) throw new Error(error.message);
      return count ?? 0;
    },

    async consumeRateLimit(merchantId, action, limit, windowSeconds) {
      const { data, error } = await client.rpc('consume_merchant_rate_limit', {
        p_merchant_id: merchantId,
        p_action: action,
        p_limit: limit,
        p_window_seconds: windowSeconds,
      });
      if (error) throw new Error(error.message);
      return Boolean(data);
    },

    async findChargeByIdempotencyKey(merchantId, idempotencyKey) {
      const { data, error } = await client
        .from('charges')
        .select(CHARGE_COLUMNS)
        .eq('merchant_id', merchantId)
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as ChargeRow | null) ?? null;
    },

    async findActiveProductsByIds(merchantId, productIds) {
      const { data, error } = await client
        .from('products')
        .select('id, merchant_id, name, price_cents, active')
        .eq('merchant_id', merchantId)
        .eq('active', true)
        .in('id', productIds);
      if (error) throw new Error(error.message);
      return (data as ProductRow[]) ?? [];
    },

    async insertCreatingCharge(input) {
      const { data, error } = await client
        .from('charges')
        .insert({
          merchant_id: input.merchantId,
          amount_cents: input.amountCents,
          currency: 'MXN',
          concept: input.concept,
          items: input.items,
          status: 'CREATING',
          idempotency_key: input.idempotencyKey,
          request_hash: input.requestHash,
          expires_at: input.expiresAt,
        })
        .select(CHARGE_COLUMNS)
        .single();

      if (error) {
        const err = new Error(error.message) as Error & { code?: string };
        err.code = error.code;
        throw err;
      }
      return data as ChargeRow;
    },

    async getChargeById(chargeId) {
      const { data, error } = await client
        .from('charges')
        .select(CHARGE_COLUMNS)
        .eq('id', chargeId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as ChargeRow | null) ?? null;
    },

    async findChargeByPeyReference(peyReference) {
      const { data, error } = await client
        .from('charges')
        .select(CHARGE_COLUMNS)
        .eq('pey_reference', peyReference)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as ChargeRow | null) ?? null;
    },

    async claimCheckTurn(chargeId, minAgeSeconds) {
      const thresholdIso = new Date(Date.now() - minAgeSeconds * 1000).toISOString();
      const nowIso = new Date().toISOString();
      const { data, error } = await client
        .from('charges')
        .update({ last_checked_at: nowIso })
        .eq('id', chargeId)
        .in('status', ['AWAITING_PAYMENT', 'CREATING', 'EXPIRED', 'CANCELLED'])
        .or(`last_checked_at.is.null,last_checked_at.lt.${thresholdIso}`)
        .select(CHARGE_COLUMNS)
        .maybeSingle();

      if (error) throw new Error(error.message);
      return (data as ChargeRow | null) ?? null;
    },

    async applyTransition(params) {
      const { data, error } = await client.rpc('apply_charge_transition', {
        p_charge_id: params.chargeId,
        p_to: params.to,
        p_pey_reference: params.peyReference ?? null,
        p_pey_transaction_id: params.peyTransactionId ?? null,
        p_qr_payload: params.qrPayload ?? null,
        p_paid_at: params.paidAt ?? null,
        p_failure_reason: params.failureReason ?? null,
      });
      if (error) throw new Error(error.message);
      return data as ChargeRow;
    },

    async claimWebhookEvent(input) {
      const { data, error } = await client.rpc('claim_webhook_event', {
        p_webhook_id: input.webhookId,
        p_type: input.type,
        p_payload: input.payload,
        p_merchant_id: input.merchantId ?? null,
      });
      if (error) throw new Error(error.message);
      const res = data as { claimed?: boolean; event_id?: string | null } | null;
      return {
        claimed: Boolean(res?.claimed),
        eventId: res?.event_id ?? null,
      };
    },

    async markWebhookProcessed(webhookId, errorMessage = null) {
      const { error } = await client
        .from('webhook_events')
        .update({
          processed_at: errorMessage ? null : new Date().toISOString(),
          error: errorMessage,
          locked_until: null,
        })
        .eq('webhook_id', webhookId);

      if (error) throw new Error(error.message);
    },

    async acquireReconcileLease(name, ttlSeconds) {
      const { data, error } = await client.rpc('acquire_reconcile_lease', {
        p_name: name,
        p_ttl_seconds: ttlSeconds,
      });
      if (error) throw new Error(error.message);
      return Boolean(data);
    },

    async releaseReconcileLease(name) {
      const { error } = await client.rpc('release_reconcile_lease', {
        p_name: name,
      });
      if (error) throw new Error(error.message);
    },

    async listChargesForReconciliation(limit) {
      const { data, error } = await client.rpc('list_charges_for_reconciliation', {
        p_limit: limit,
      });
      if (error) throw new Error(error.message);
      return (data as ChargeRow[]) ?? [];
    },

    async createBill(input) {
      const { data, error } = await client.rpc('create_bill', {
        p_merchant_id: input.merchantId,
        p_concept: input.concept,
        p_items: input.items,
        p_total_cents: input.totalCents,
        p_split_mode: input.splitMode,
        p_idempotency_key: input.idempotencyKey,
        p_request_hash: input.requestHash,
        p_ttl_seconds: input.ttlSeconds,
        p_people: input.people ?? null,
        p_shares: input.shares ?? null,
      });
      if (error) throw new Error(error.message);
      const result = data as {
        is_replay: boolean;
        bill: BillRow;
        participants: BillParticipantRow[];
      };
      return {
        isReplay: Boolean(result.is_replay),
        bill: result.bill,
        participants: result.participants ?? [],
      };
    },

    async reserveShare(input) {
      const { data, error } = await client.rpc('reserve_share_v2', {
        p_merchant_id: input.merchantId,
        p_bill_id: input.billId,
        p_participant_id: input.participantId ?? null,
        p_amount_cents: input.amountCents ?? null,
        p_label: input.label ?? null,
        p_idempotency_key: input.idempotencyKey,
        p_request_hash: input.requestHash,
        p_ttl_seconds: input.ttlSeconds,
        p_max_live_shares: input.maxLiveShares,
      });
      if (error) throw new Error(error.message);
      const result = data as { is_replay: boolean; charge: ChargeRow };
      return {
        isReplay: Boolean(result.is_replay),
        charge: result.charge,
      };
    },

    async cancelBill(merchantId, billId) {
      const { data, error } = await client.rpc('cancel_bill', {
        p_merchant_id: merchantId,
        p_bill_id: billId,
      });
      if (error) throw new Error(error.message);
      return data as BillRow;
    },

    async expireStaleBills() {
      const { data, error } = await client.rpc('expire_stale_bills');
      if (error) throw new Error(error.message);
      return Number(data ?? 0);
    },

    async getMerchantBankAccount(merchantId) {
      const { data, error } = await client
        .from('merchant_bank_accounts')
        .select(
          'merchant_id, pey_bank_account_id, alias, legal_name, clabe, bank_name, entity_type, tax_id, codi_status, error_message, registered_at, activated_at, updated_at'
        )
        .eq('merchant_id', merchantId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as MerchantBankAccountRow | null) ?? null;
    },

    async upsertMerchantBankAccount(input) {
      const nowIso = new Date().toISOString();
      const { data, error } = await client
        .from('merchant_bank_accounts')
        .upsert(
          {
            merchant_id: input.merchantId,
            pey_bank_account_id: input.peyBankAccountId,
            alias: input.alias,
            legal_name: input.legalName,
            clabe: input.clabe,
            bank_name: input.bankName,
            entity_type: input.entityType,
            tax_id: input.taxId,
            codi_status: input.codiStatus,
            error_message: input.errorMessage ?? null,
            registered_at: nowIso,
            activated_at: input.codiStatus === 'ACTIVE' ? nowIso : null,
          },
          { onConflict: 'merchant_id' }
        )
        .select(
          'merchant_id, pey_bank_account_id, alias, legal_name, clabe, bank_name, entity_type, tax_id, codi_status, error_message, registered_at, activated_at, updated_at'
        )
        .single();
      if (error) throw new Error(error.message);

      // Mantener sincronizados clabe y bank_name en public.merchants para vistas de perfil
      const { error: merchantError } = await client
        .from('merchants')
        .update({
          clabe: input.clabe,
          bank_name: input.bankName,
        })
        .eq('id', input.merchantId);
      if (merchantError) throw new Error(merchantError.message);

      return data as MerchantBankAccountRow;
    },

    async updateBankAccountStatusByPeyId(input) {
      const patch: Record<string, unknown> = {
        codi_status: input.codiStatus,
        error_message: input.errorMessage ?? null,
      };
      if (input.codiStatus === 'ACTIVE') {
        patch.activated_at = new Date().toISOString();
      }

      let query = client
        .from('merchant_bank_accounts')
        .update(patch)
        .eq('pey_bank_account_id', input.peyBankAccountId);

      if (input.merchantId) {
        query = query.eq('merchant_id', input.merchantId);
      }

      const { data, error } = await query
        .select(
          'merchant_id, pey_bank_account_id, alias, legal_name, clabe, bank_name, entity_type, tax_id, codi_status, error_message, registered_at, activated_at, updated_at'
        )
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as MerchantBankAccountRow | null) ?? null;
    },

    async getMerchantName(merchantId) {
      const { data, error } = await client
        .from('merchants')
        .select('name')
        .eq('id', merchantId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      const row = data as { name?: string | null } | null;
      return row?.name ?? null;
    },

    async updateMerchantName(merchantId, name) {
      const { error } = await client
        .from('merchants')
        .update({ name })
        .eq('id', merchantId);
      if (error) throw new Error(error.message);
    },

    async getMerchantPeyConfig(merchantId) {
      const { data, error } = await client
        .from('merchant_pey_configs')
        .select(
          'merchant_id, webhook_token_hash, webhook_url, bank_account_mode, pey_api_key_configured, pey_webhook_secret_configured, pey_connectivity_ok, pey_connectivity_message, pey_connectivity_checked_at, codi_enabled, onboarding_step, last_webhook_at, created_at, updated_at'
        )
        .eq('merchant_id', merchantId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as MerchantPeyConfigRow | null) ?? null;
    },

    async findMerchantPeyConfigByWebhookTokenHash(tokenHash) {
      const { data, error } = await client
        .from('merchant_pey_configs')
        .select(
          'merchant_id, webhook_token_hash, webhook_url, bank_account_mode, pey_api_key_configured, pey_webhook_secret_configured, pey_connectivity_ok, pey_connectivity_message, pey_connectivity_checked_at, codi_enabled, onboarding_step, last_webhook_at, created_at, updated_at'
        )
        .eq('webhook_token_hash', tokenHash)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as MerchantPeyConfigRow | null) ?? null;
    },

    async upsertMerchantPeyConfig(merchantId, patch) {
      const { data, error } = await client
        .from('merchant_pey_configs')
        .upsert(
          {
            merchant_id: merchantId,
            ...patch,
          },
          { onConflict: 'merchant_id' }
        )
        .select(
          'merchant_id, webhook_token_hash, webhook_url, bank_account_mode, pey_api_key_configured, pey_webhook_secret_configured, pey_connectivity_ok, pey_connectivity_message, pey_connectivity_checked_at, codi_enabled, onboarding_step, last_webhook_at, created_at, updated_at'
        )
        .single();
      if (error) throw new Error(error.message);
      return data as MerchantPeyConfigRow;
    },

    async getMerchantPeySecrets(merchantId) {
      const { data, error } = await client
        .from('merchant_pey_secrets')
        .select('merchant_id, pey_api_key_enc, pey_webhook_secret_enc, updated_at')
        .eq('merchant_id', merchantId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as MerchantPeySecretsRow | null) ?? null;
    },

    async upsertMerchantPeySecrets(merchantId, patch) {
      const { data, error } = await client
        .from('merchant_pey_secrets')
        .upsert(
          {
            merchant_id: merchantId,
            ...patch,
          },
          { onConflict: 'merchant_id' }
        )
        .select('merchant_id, pey_api_key_enc, pey_webhook_secret_enc, updated_at')
        .single();
      if (error) throw new Error(error.message);
      return data as MerchantPeySecretsRow;
    },
  };
}
