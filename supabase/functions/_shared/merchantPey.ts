import { decryptSecret } from './crypto.ts';
import { errorResponse } from './errors.ts';
import type { PeyAdapter, PeyAdapterFactory } from './pey.ts';
import type { EdgeRepository } from './supabaseAdmin.ts';

export interface DecryptedMerchantPeySecrets {
  apiKey: string | null;
  webhookSecret: string | null;
}

export async function resolveMerchantDecryptedSecrets(
  repo: EdgeRepository,
  merchantId: string,
  encryptionKey?: string
): Promise<DecryptedMerchantPeySecrets> {
  const row = await repo.getMerchantPeySecrets(merchantId);
  if (!row) {
    return { apiKey: null, webhookSecret: null };
  }

  const [apiKey, webhookSecret] = await Promise.all([
    row.pey_api_key_enc
      ? decryptSecret(row.pey_api_key_enc, encryptionKey, { merchantId, purpose: 'api_key' })
      : Promise.resolve(null),
    row.pey_webhook_secret_enc
      ? decryptSecret(row.pey_webhook_secret_enc, encryptionKey, {
          merchantId,
          purpose: 'webhook_secret',
        })
      : Promise.resolve(null),
  ]);

  return { apiKey, webhookSecret };
}

export type ResolveMerchantPeyForChargeResult =
  | { ok: true; pey: PeyAdapter; bankAccountId: string | undefined }
  | { ok: false; response: Response };

export async function resolveMerchantPeyForCharge(params: {
  req: Request;
  repo: EdgeRepository;
  merchantId: string;
  createPeyAdapter: PeyAdapterFactory;
  encryptionKey?: string;
}): Promise<ResolveMerchantPeyForChargeResult> {
  const { req, repo, merchantId, createPeyAdapter, encryptionKey } = params;

  const [config, secrets] = await Promise.all([
    repo.getMerchantPeyConfig(merchantId),
    resolveMerchantDecryptedSecrets(repo, merchantId, encryptionKey),
  ]);

  if (!config || !config.pey_api_key_configured || !secrets.apiKey) {
    return {
      ok: false,
      response: errorResponse(
        req,
        412,
        'PEY_API_KEY_REQUIRED',
        'Configura tu API Key de Pey en Perfil → Iniciar configuración para poder cobrar.'
      ),
    };
  }

  if (!config.pey_webhook_secret_configured || !secrets.webhookSecret) {
    return {
      ok: false,
      response: errorResponse(
        req,
        412,
        'PEY_WEBHOOK_SECRET_REQUIRED',
        'Configura tu Webhook Secret (whsec_) de Pey en Perfil → Iniciar configuración.'
      ),
    };
  }

  if (!config.pey_connectivity_ok) {
    return {
      ok: false,
      response: errorResponse(
        req,
        412,
        'PEY_CONNECTIVITY_REQUIRED',
        'Verifica tu conexión con Pey en el Paso 5 del asistente en Perfil.'
      ),
    };
  }

  if (!config.codi_enabled) {
    return {
      ok: false,
      response: errorResponse(
        req,
        412,
        'PEY_NOT_ENABLED',
        'Activa los cobros CoDi en el Paso 6 del asistente en Perfil.'
      ),
    };
  }

  let bankAccountId: string | undefined;
  if (config.bank_account_mode === 'REGISTERED_BANK_ACCOUNT') {
    const bankAccount = await repo.getMerchantBankAccount(merchantId);
    if (!bankAccount) {
      return {
        ok: false,
        response: errorResponse(
          req,
          412,
          'BANK_ACCOUNT_NOT_CONFIGURED',
          'Registra tu cuenta CLABE en Perfil → Métodos de pago para empezar a cobrar con CoDi.'
        ),
      };
    }

    if (bankAccount.codi_status !== 'ACTIVE') {
      const statusMessages: Record<'PENDING' | 'PROCESSING' | 'ERROR', string> = {
        PENDING:
          'Tu cuenta CLABE está en proceso de alta ante Banxico. Intenta verificar el estatus en Perfil.',
        PROCESSING:
          'Tu cuenta CLABE se está procesando ante Banxico. Podrás cobrar en cuanto quede activa.',
        ERROR:
          'Tu cuenta CLABE presentó un error en CoDi. Revisa y vuelve a registrarla en Perfil → Métodos de pago.',
      };
      return {
        ok: false,
        response: errorResponse(
          req,
          412,
          'BANK_ACCOUNT_NOT_ACTIVE',
          statusMessages[bankAccount.codi_status],
          { codiStatus: bankAccount.codi_status }
        ),
      };
    }

    bankAccountId = bankAccount.pey_bank_account_id;
  }

  return {
    ok: true,
    pey: createPeyAdapter({
      apiKey: secrets.apiKey,
      webhookSecret: secrets.webhookSecret,
    }),
    bankAccountId,
  };
}

export type ResolveMerchantPeyApiAdapterResult =
  | { ok: true; pey: PeyAdapter }
  | { ok: false; response: Response };

export async function resolveMerchantPeyApiAdapter(params: {
  req: Request;
  repo: EdgeRepository;
  merchantId: string;
  createPeyAdapter: PeyAdapterFactory;
  encryptionKey?: string;
}): Promise<ResolveMerchantPeyApiAdapterResult> {
  const { req, repo, merchantId, createPeyAdapter, encryptionKey } = params;
  const secrets = await resolveMerchantDecryptedSecrets(repo, merchantId, encryptionKey);

  if (!secrets.apiKey) {
    return {
      ok: false,
      response: errorResponse(
        req,
        412,
        'PEY_API_KEY_REQUIRED',
        'Configura tu API Key de Pey en Perfil → Iniciar configuración primero.'
      ),
    };
  }

  return {
    ok: true,
    pey: createPeyAdapter({ apiKey: secrets.apiKey }),
  };
}
