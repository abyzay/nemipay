import { createSupabaseAuthResolver, type AuthResolver } from '../_shared/auth.ts';
import { handleCorsPreflight } from '../_shared/cors.ts';
import { encryptSecret, generateWebhookToken } from '../_shared/crypto.ts';
import {
  errorResponse,
  jsonResponse,
  logStructured,
  withEdgeErrorHandling,
} from '../_shared/errors.ts';
import { resolveMerchantDecryptedSecrets } from '../_shared/merchantPey.ts';
import { sha256Hex } from '../_shared/money.ts';
import { defaultPeyAdapterFactory, type PeyAdapterFactory } from '../_shared/pey.ts';
import { managePeyConfigBodySchema } from '../_shared/schemas.ts';
import {
  buildMerchantPeyStatusDto,
  createSupabaseAdminClient,
  createSupabaseEdgeRepository,
  type EdgeRepository,
  type MerchantPeyConfigRow,
} from '../_shared/supabaseAdmin.ts';

export interface ManagePeyConfigDeps {
  authenticate: AuthResolver;
  repo: EdgeRepository;
  createPeyAdapter: PeyAdapterFactory;
  getWebhookBaseUrl?: () => string;
  getEncryptionKey?: () => string;
}

function buildTentativeConfig(
  merchantId: string,
  existing: MerchantPeyConfigRow | null,
  patch: Partial<Omit<MerchantPeyConfigRow, 'merchant_id' | 'created_at' | 'updated_at'>>
): MerchantPeyConfigRow {
  const nowIso = new Date().toISOString();
  return {
    merchant_id: merchantId,
    webhook_token_hash: existing?.webhook_token_hash ?? null,
    webhook_url: existing?.webhook_url ?? null,
    bank_account_mode: existing?.bank_account_mode ?? 'API_KEY_DEFAULT',
    pey_api_key_configured: existing?.pey_api_key_configured ?? false,
    pey_webhook_secret_configured: existing?.pey_webhook_secret_configured ?? false,
    pey_connectivity_ok: existing?.pey_connectivity_ok ?? false,
    pey_connectivity_message: existing?.pey_connectivity_message ?? null,
    pey_connectivity_checked_at: existing?.pey_connectivity_checked_at ?? null,
    codi_enabled: existing?.codi_enabled ?? false,
    onboarding_step: existing?.onboarding_step ?? 1,
    last_webhook_at: existing?.last_webhook_at ?? null,
    created_at: existing?.created_at ?? nowIso,
    updated_at: nowIso,
    ...patch,
  };
}

export function createManagePeyConfigHandler(deps: ManagePeyConfigDeps) {
  return withEdgeErrorHandling('manage_pey_config', async (req: Request): Promise<Response> => {
    const preflight = handleCorsPreflight(req);
    if (preflight) return preflight;

    if (req.method !== 'GET' && req.method !== 'POST') {
      return errorResponse(req, 405, 'METHOD_NOT_ALLOWED', 'Método no permitido.');
    }

    const user = await deps.authenticate(req);
    if (!user) {
      return errorResponse(req, 401, 'UNAUTHORIZED', 'Sesión requerida.');
    }

    if (req.method === 'GET') {
      const allowedGet = await deps.repo.consumeRateLimit(
        user.userId,
        'pey_config_get',
        60,
        60
      );
      if (!allowedGet) {
        return errorResponse(
          req,
          429,
          'RATE_LIMITED',
          'Demasiadas consultas seguidas. Espera unos segundos.'
        );
      }

      const [config, bankAccount, merchantName] = await Promise.all([
        deps.repo.getMerchantPeyConfig(user.userId),
        deps.repo.getMerchantBankAccount(user.userId),
        deps.repo.getMerchantName(user.userId),
      ]);
      return jsonResponse(req, 200, buildMerchantPeyStatusDto(config, bankAccount, merchantName));
    }

    let rawJson: unknown;
    try {
      rawJson = await req.json();
    } catch {
      return errorResponse(req, 400, 'INVALID_JSON', 'Cuerpo JSON inválido.');
    }

    const parsed = managePeyConfigBodySchema.safeParse(rawJson);
    if (!parsed.success) {
      return errorResponse(
        req,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Datos de configuración Pey inválidos.',
        { issues: parsed.error.issues }
      );
    }

    const body = parsed.data;
    const encryptionKey = deps.getEncryptionKey?.();
    const resolveWebhookUrl = (token: string): string => {
      const baseUrl = (
        deps.getWebhookBaseUrl?.() ??
        Deno.env.get('PUBLIC_SUPABASE_URL') ??
        Deno.env.get('SUPABASE_URL') ??
        ''
      ).replace(/\/+$/, '');
      if (!baseUrl) {
        throw new Error('Falta SUPABASE_URL o PUBLIC_SUPABASE_URL para construir webhookUrl.');
      }
      return `${baseUrl}/functions/v1/pey-webhook/${token}`;
    };

    if (body.action === 'init') {
      const allowed = await deps.repo.consumeRateLimit(user.userId, 'pey_config_init', 10, 3600);
      if (!allowed) {
        return errorResponse(
          req,
          429,
          'RATE_LIMITED',
          'Has realizado varios intentos de conexión. Intenta más tarde.'
        );
      }

      if (body.merchantName) {
        await deps.repo.updateMerchantName(user.userId, body.merchantName);
      }

      const [existing, bankAccount, merchantName] = await Promise.all([
        deps.repo.getMerchantPeyConfig(user.userId),
        deps.repo.getMerchantBankAccount(user.userId),
        deps.repo.getMerchantName(user.userId),
      ]);

      if (existing?.webhook_url && existing.webhook_token_hash) {
        const nextStep = Math.max(existing.onboarding_step, 2);
        const updated =
          nextStep !== existing.onboarding_step
            ? await deps.repo.upsertMerchantPeyConfig(user.userId, { onboarding_step: nextStep })
            : existing;
        return jsonResponse(
          req,
          200,
          buildMerchantPeyStatusDto(updated, bankAccount, merchantName)
        );
      }

      const token = generateWebhookToken();
      const tokenHash = await sha256Hex(token);
      const webhookUrl = resolveWebhookUrl(token);

      const saved = await deps.repo.upsertMerchantPeyConfig(user.userId, {
        webhook_token_hash: tokenHash,
        webhook_url: webhookUrl,
        onboarding_step: Math.max(existing?.onboarding_step ?? 1, 2),
      });

      logStructured('info', 'pey_config.initialized', { merchantId: user.userId });

      return jsonResponse(req, 201, buildMerchantPeyStatusDto(saved, bankAccount, merchantName));
    }

    if (body.action === 'rotate_webhook') {
      const allowed = await deps.repo.consumeRateLimit(
        user.userId,
        'pey_config_rotate_webhook',
        5,
        3600
      );
      if (!allowed) {
        return errorResponse(
          req,
          429,
          'RATE_LIMITED',
          'Has rotado tu URL de webhook varias veces. Intenta en una hora.'
        );
      }

      const token = generateWebhookToken();
      const tokenHash = await sha256Hex(token);
      const webhookUrl = resolveWebhookUrl(token);

      const [existing, bankAccount, merchantName] = await Promise.all([
        deps.repo.getMerchantPeyConfig(user.userId),
        deps.repo.getMerchantBankAccount(user.userId),
        deps.repo.getMerchantName(user.userId),
      ]);

      const saved = await deps.repo.upsertMerchantPeyConfig(user.userId, {
        webhook_token_hash: tokenHash,
        webhook_url: webhookUrl,
        onboarding_step: Math.max(existing?.onboarding_step ?? 1, 2),
      });

      logStructured('info', 'pey_config.webhook_rotated', { merchantId: user.userId });

      return jsonResponse(req, 200, buildMerchantPeyStatusDto(saved, bankAccount, merchantName));
    }

    if (body.action === 'update') {
      const allowed = await deps.repo.consumeRateLimit(user.userId, 'pey_config_update', 30, 3600);
      if (!allowed) {
        return errorResponse(
          req,
          429,
          'RATE_LIMITED',
          'Demasiadas actualizaciones de configuración. Espera unos minutos.'
        );
      }

      const [existing, bankAccount, merchantName] = await Promise.all([
        deps.repo.getMerchantPeyConfig(user.userId),
        deps.repo.getMerchantBankAccount(user.userId),
        deps.repo.getMerchantName(user.userId),
      ]);

      if ((body.peyApiKey !== undefined || body.peyWebhookSecret !== undefined) && !existing?.webhook_url) {
        return errorResponse(
          req,
          412,
          'PEY_NOT_INITIALIZED',
          'Primero genera tu enlace de conexión en el Paso 2 del asistente.'
        );
      }

      const secretPatch: {
        pey_api_key_enc?: string;
        pey_webhook_secret_enc?: string;
      } = {};
      const configPatch: Partial<
        Omit<MerchantPeyConfigRow, 'merchant_id' | 'created_at' | 'updated_at'>
      > = {};

      let nextStep = existing?.onboarding_step ?? 1;

      if (body.peyApiKey !== undefined) {
        secretPatch.pey_api_key_enc = await encryptSecret(body.peyApiKey, encryptionKey, {
          merchantId: user.userId,
          purpose: 'api_key',
        });
        configPatch.pey_api_key_configured = true;
        configPatch.pey_connectivity_ok = false;
        configPatch.codi_enabled = false;
        configPatch.pey_connectivity_message =
          'API Key guardada. Ejecuta la verificación real en el Paso 5.';
        nextStep = Math.max(nextStep, 3);
      }

      if (body.peyWebhookSecret !== undefined) {
        secretPatch.pey_webhook_secret_enc = await encryptSecret(
          body.peyWebhookSecret,
          encryptionKey,
          { merchantId: user.userId, purpose: 'webhook_secret' }
        );
        configPatch.pey_webhook_secret_configured = true;
        nextStep = Math.max(nextStep, 4);
      }

      if (body.bankAccountMode !== undefined) {
        configPatch.bank_account_mode = body.bankAccountMode;
        if (
          body.bankAccountMode === 'REGISTERED_BANK_ACCOUNT' &&
          bankAccount?.codi_status !== 'ACTIVE'
        ) {
          configPatch.codi_enabled = false;
        }
      }

      if (body.codiEnabled !== undefined) {
        if (body.codiEnabled) {
          const tentative = buildTentativeConfig(user.userId, existing, {
            ...configPatch,
            onboarding_step: nextStep,
          });
          const tentativeDto = buildMerchantPeyStatusDto(tentative, bankAccount, merchantName);
          if (!tentativeDto.readyForPayments) {
            return errorResponse(
              req,
              412,
              'PEY_SETUP_INCOMPLETE',
              'Completa los pasos 1 al 5 antes de activar los cobros CoDi.'
            );
          }
          configPatch.codi_enabled = true;
          nextStep = 6;
        } else {
          configPatch.codi_enabled = false;
        }
      }

      if (Object.keys(secretPatch).length > 0) {
        await deps.repo.upsertMerchantPeySecrets(user.userId, secretPatch);
      }

      configPatch.onboarding_step = nextStep;
      const saved = await deps.repo.upsertMerchantPeyConfig(user.userId, configPatch);

      logStructured('info', 'pey_config.updated', {
        merchantId: user.userId,
        apiKeyUpdated: body.peyApiKey !== undefined,
        webhookSecretUpdated: body.peyWebhookSecret !== undefined,
        codiEnabled: saved.codi_enabled,
      });

      return jsonResponse(req, 200, buildMerchantPeyStatusDto(saved, bankAccount, merchantName));
    }

    // action === 'test'
    const allowed = await deps.repo.consumeRateLimit(user.userId, 'pey_config_test', 20, 60);
    if (!allowed) {
      return errorResponse(
        req,
        429,
        'RATE_LIMITED',
        'Espera unos segundos antes de volver a probar la conexión.'
      );
    }

    const [existing, existingBankAccount, merchantName, secrets] = await Promise.all([
      deps.repo.getMerchantPeyConfig(user.userId),
      deps.repo.getMerchantBankAccount(user.userId),
      deps.repo.getMerchantName(user.userId),
      resolveMerchantDecryptedSecrets(deps.repo, user.userId, encryptionKey),
    ]);

    if (!secrets.apiKey) {
      return errorResponse(
        req,
        412,
        'PEY_API_KEY_REQUIRED',
        'Guarda tu API Key de Pey en el Paso 3 antes de probar la conexión.'
      );
    }

    const pey = deps.createPeyAdapter({ apiKey: secrets.apiKey });
    const connectivity = await pey.checkConnectivity();

    let bankAccount = existingBankAccount;
    if (connectivity.ok && bankAccount && bankAccount.codi_status !== 'ACTIVE') {
      try {
        const remote = await pey.getBankAccount(bankAccount.pey_bank_account_id);
        if (remote.peyBankAccountId === bankAccount.pey_bank_account_id) {
          bankAccount =
            (await deps.repo.updateBankAccountStatusByPeyId({
              peyBankAccountId: bankAccount.pey_bank_account_id,
              codiStatus: remote.codiStatus,
              errorMessage: remote.errorMessage,
              merchantId: user.userId,
            })) ?? bankAccount;
        }
      } catch {
        // No bloquear verificación de conectividad si consulta de CLABE falla transitoriamente
      }
    }

    const saved = await deps.repo.upsertMerchantPeyConfig(user.userId, {
      pey_connectivity_ok: connectivity.ok,
      pey_connectivity_message: String(connectivity.message ?? '').slice(0, 200),
      pey_connectivity_checked_at: new Date().toISOString(),
      onboarding_step: connectivity.ok
        ? Math.max(existing?.onboarding_step ?? 1, 5)
        : (existing?.onboarding_step ?? 1),
    });

    logStructured('info', 'pey_config.tested', {
      merchantId: user.userId,
      ok: connectivity.ok,
    });

    return jsonResponse(req, 200, buildMerchantPeyStatusDto(saved, bankAccount, merchantName));
  });
}

if (import.meta.main) {
  const adminClient = createSupabaseAdminClient();
  const handler = createManagePeyConfigHandler({
    authenticate: createSupabaseAuthResolver(adminClient),
    repo: createSupabaseEdgeRepository(adminClient),
    createPeyAdapter: defaultPeyAdapterFactory,
  });
  Deno.serve(handler);
}
