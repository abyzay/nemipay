import { createSupabaseAuthResolver, type AuthResolver } from '../_shared/auth.ts';
import { handleCorsPreflight } from '../_shared/cors.ts';
import { validateClabeChecksum } from '../_shared/crypto.ts';
import {
  errorResponse,
  jsonResponse,
  logStructured,
  withEdgeErrorHandling,
} from '../_shared/errors.ts';
import { resolveMerchantPeyApiAdapter } from '../_shared/merchantPey.ts';
import {
  defaultPeyAdapterFactory,
  PeyHttpError,
  type PeyAdapterFactory,
} from '../_shared/pey.ts';
import { registerBankAccountBodySchema } from '../_shared/schemas.ts';
import {
  createSupabaseAdminClient,
  createSupabaseEdgeRepository,
  toBankAccountDto,
  type EdgeRepository,
} from '../_shared/supabaseAdmin.ts';

export interface ManageBankAccountDeps {
  authenticate: AuthResolver;
  repo: EdgeRepository;
  createPeyAdapter: PeyAdapterFactory;
  getEncryptionKey?: () => string;
  getRegisterLimitPerHour?: () => number;
  getSyncLimitPerMinute?: () => number;
}

export function createManageBankAccountHandler(deps: ManageBankAccountDeps) {
  return withEdgeErrorHandling(
    'manage_bank_account',
    async (req: Request): Promise<Response> => {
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
        const current = await deps.repo.getMerchantBankAccount(user.userId);
        if (!current) {
          return jsonResponse(req, 200, { bankAccount: null });
        }

        const url = new URL(req.url);
        const shouldSync = url.searchParams.get('sync') === '1';
        if (!shouldSync) {
          return jsonResponse(req, 200, { bankAccount: toBankAccountDto(current) });
        }

        const syncLimit = deps.getSyncLimitPerMinute?.() ?? 10;
        const allowed = await deps.repo.consumeRateLimit(
          user.userId,
          'sync_bank_account',
          syncLimit,
          60
        );
        if (!allowed) {
          return errorResponse(
            req,
            429,
            'RATE_LIMITED',
            'Espera unos segundos antes de volver a consultar el estatus.'
          );
        }

        const peyResolved = await resolveMerchantPeyApiAdapter({
          req,
          repo: deps.repo,
          merchantId: user.userId,
          createPeyAdapter: deps.createPeyAdapter,
          encryptionKey: deps.getEncryptionKey?.(),
        });
        if (!peyResolved.ok) {
          return peyResolved.response;
        }

        try {
          const remote = await peyResolved.pey.getBankAccount(current.pey_bank_account_id);
          if (remote.peyBankAccountId !== current.pey_bank_account_id) {
            logStructured('warn', 'bank_account.sync_id_mismatch', {
              merchantId: user.userId,
              expectedId: current.pey_bank_account_id,
              receivedId: remote.peyBankAccountId,
            });
            return errorResponse(
              req,
              502,
              'PEY_REJECTED',
              'La respuesta de Pey no coincide con tu cuenta bancaria registrada.'
            );
          }
          const updated =
            (await deps.repo.updateBankAccountStatusByPeyId({
              peyBankAccountId: current.pey_bank_account_id,
              codiStatus: remote.codiStatus,
              errorMessage: remote.errorMessage,
              merchantId: user.userId,
            })) ?? current;

          return jsonResponse(req, 200, { bankAccount: toBankAccountDto(updated) });
        } catch (error) {
          if (error instanceof PeyHttpError) {
            logStructured('warn', 'bank_account.sync_failed', {
              merchantId: user.userId,
              status: error.status,
            });
            return errorResponse(
              req,
              502,
              error.isRetryable ? 'PEY_UNAVAILABLE' : 'PEY_REJECTED',
              'No pudimos consultar el estatus de tu cuenta en Pey en este momento.'
            );
          }
          if (error instanceof Error && error.name === 'AbortError') {
            return errorResponse(
              req,
              502,
              'PEY_UNAVAILABLE',
              'Pey tardó demasiado en responder. Intenta de nuevo.'
            );
          }
          throw error;
        }
      }

      // POST: registrar o actualizar cuenta CLABE en Pey
      let rawJson: unknown;
      try {
        rawJson = await req.json();
      } catch {
        return errorResponse(req, 400, 'INVALID_JSON', 'Cuerpo JSON inválido.');
      }

      const parsed = registerBankAccountBodySchema.safeParse(rawJson);
      if (!parsed.success) {
        return errorResponse(
          req,
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Datos de cuenta bancaria inválidos.',
          { issues: parsed.error.issues }
        );
      }

      const input = parsed.data;
      if (!validateClabeChecksum(input.clabe)) {
        return errorResponse(
          req,
          400,
          'INVALID_CLABE',
          'La cuenta CLABE de 18 dígitos no es válida (dígito verificador incorrecto).'
        );
      }

      const peyResolved = await resolveMerchantPeyApiAdapter({
        req,
        repo: deps.repo,
        merchantId: user.userId,
        createPeyAdapter: deps.createPeyAdapter,
        encryptionKey: deps.getEncryptionKey?.(),
      });
      if (!peyResolved.ok) {
        return peyResolved.response;
      }

      const registerLimit = deps.getRegisterLimitPerHour?.() ?? 5;
      const allowed = await deps.repo.consumeRateLimit(
        user.userId,
        'register_bank_account',
        registerLimit,
        3600
      );
      if (!allowed) {
        return errorResponse(
          req,
          429,
          'RATE_LIMITED',
          'Has realizado varios intentos de registro. Intenta de nuevo en una hora.'
        );
      }

      const alias = input.alias ?? input.bankName ?? `Cuenta ••••${input.clabe.slice(-4)}`;

      try {
        const registered = await peyResolved.pey.registerBankAccount({
          alias,
          name: input.legalName,
          clabe: input.clabe,
          entity: input.entityType,
          taxId: input.taxId,
        });

        const saved = await deps.repo.upsertMerchantBankAccount({
          merchantId: user.userId,
          peyBankAccountId: registered.peyBankAccountId,
          alias,
          legalName: input.legalName,
          clabe: input.clabe,
          bankName: input.bankName ?? null,
          entityType: input.entityType,
          taxId: input.taxId ?? null,
          codiStatus: registered.codiStatus,
          errorMessage: null,
        });

        await deps.repo.upsertMerchantPeyConfig(user.userId, {
          bank_account_mode: 'REGISTERED_BANK_ACCOUNT',
        });

        logStructured('info', 'bank_account.registered', {
          merchantId: user.userId,
          peyBankAccountId: saved.pey_bank_account_id,
          codiStatus: saved.codi_status,
        });

        return jsonResponse(req, 201, { bankAccount: toBankAccountDto(saved) });
      } catch (error) {
        if (error instanceof Error && error.message.toLowerCase().includes('duplicate key')) {
          return errorResponse(
            req,
            409,
            'BANK_ACCOUNT_ALREADY_LINKED',
            'Esta cuenta bancaria ya está vinculada a otro comercio en NemiPay.'
          );
        }
        if (error instanceof PeyHttpError) {
          logStructured('warn', 'bank_account.register_failed', {
            merchantId: user.userId,
            status: error.status,
          });
          return errorResponse(
            req,
            502,
            error.isRetryable ? 'PEY_UNAVAILABLE' : 'PEY_REJECTED',
            error.isRetryable
              ? 'Pey no está disponible en este momento. Intenta de nuevo.'
              : 'Pey rechazó los datos de la cuenta bancaria. Verifica CLABE, nombre legal y RFC.'
          );
        }
        if (error instanceof Error && error.name === 'AbortError') {
          return errorResponse(
            req,
            502,
            'PEY_UNAVAILABLE',
            'Pey tardó demasiado en responder. Intenta de nuevo.'
          );
        }
        throw error;
      }
    }
  );
}

if (import.meta.main) {
  const adminClient = createSupabaseAdminClient();
  const handler = createManageBankAccountHandler({
    authenticate: createSupabaseAuthResolver(adminClient),
    repo: createSupabaseEdgeRepository(adminClient),
    createPeyAdapter: defaultPeyAdapterFactory,
  });
  Deno.serve(handler);
}
