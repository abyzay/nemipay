import { createSupabaseAuthResolver, type AuthResolver } from '../_shared/auth.ts';
import { handleCorsPreflight } from '../_shared/cors.ts';
import {
  errorResponse,
  jsonResponse,
  logStructured,
  withEdgeErrorHandling,
} from '../_shared/errors.ts';
import { PeyHttpError, RealPeyAdapter, type PeyAdapter } from '../_shared/pey.ts';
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
  pey: PeyAdapter;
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

        try {
          const remote = await deps.pey.getBankAccount(current.pey_bank_account_id);
          const updated =
            (await deps.repo.updateBankAccountStatusByPeyId({
              peyBankAccountId: remote.peyBankAccountId,
              codiStatus: remote.codiStatus,
              errorMessage: remote.errorMessage,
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

      const input = parsed.data;
      const alias = input.alias ?? input.bankName ?? `Cuenta ••••${input.clabe.slice(-4)}`;

      try {
        const registered = await deps.pey.registerBankAccount({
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

        logStructured('info', 'bank_account.registered', {
          merchantId: user.userId,
          peyBankAccountId: saved.pey_bank_account_id,
          codiStatus: saved.codi_status,
        });

        return jsonResponse(req, 201, { bankAccount: toBankAccountDto(saved) });
      } catch (error) {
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
    pey: new RealPeyAdapter(),
  });
  Deno.serve(handler);
}
