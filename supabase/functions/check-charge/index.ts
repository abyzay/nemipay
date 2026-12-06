import { createSupabaseAuthResolver, type AuthResolver } from '../_shared/auth.ts';
import { handleCorsPreflight } from '../_shared/cors.ts';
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
import { reconcileSingleAwaitingCharge } from '../_shared/reconcileLogic.ts';
import { chargeIdBodySchema } from '../_shared/schemas.ts';
import {
  createSupabaseAdminClient,
  createSupabaseEdgeRepository,
  toChargeDto,
  type EdgeRepository,
} from '../_shared/supabaseAdmin.ts';

export interface CheckChargeDeps {
  authenticate: AuthResolver;
  repo: EdgeRepository;
  createPeyAdapter: PeyAdapterFactory;
  getEncryptionKey?: () => string;
  minCheckIntervalSeconds?: number;
}

const TERMINAL_OR_REVIEW = new Set(['CONFIRMED', 'FAILED', 'UNDER_REVIEW']);

export function createCheckChargeHandler(deps: CheckChargeDeps) {
  return withEdgeErrorHandling('check_charge', async (req: Request): Promise<Response> => {
    const preflight = handleCorsPreflight(req);
    if (preflight) return preflight;

    if (req.method !== 'POST') {
      return errorResponse(req, 405, 'METHOD_NOT_ALLOWED', 'Método no permitido.');
    }

    const user = await deps.authenticate(req);
    if (!user) {
      return errorResponse(req, 401, 'UNAUTHORIZED', 'Sesión requerida.');
    }

    const allowedByRate = await deps.repo.consumeRateLimit(user.userId, 'check_charge', 60, 60);
    if (!allowedByRate) {
      return errorResponse(
        req,
        429,
        'RATE_LIMITED',
        'Demasiadas consultas seguidas. Espera unos segundos.'
      );
    }

    let rawJson: unknown;
    try {
      rawJson = await req.json();
    } catch {
      return errorResponse(req, 400, 'INVALID_JSON', 'Cuerpo JSON inválido.');
    }

    const parsed = chargeIdBodySchema.safeParse(rawJson);
    if (!parsed.success) {
      return errorResponse(req, 400, 'VALIDATION_ERROR', 'chargeId inválido.');
    }

    const charge = await deps.repo.getChargeById(parsed.data.chargeId);
    if (!charge || charge.merchant_id !== user.userId) {
      return errorResponse(req, 404, 'CHARGE_NOT_FOUND', 'Cobro no encontrado.');
    }

    if (TERMINAL_OR_REVIEW.has(charge.status)) {
      return jsonResponse(req, 200, toChargeDto(charge));
    }

    const minInterval = deps.minCheckIntervalSeconds ?? 10;
    const claimed = await deps.repo.claimCheckTurn(charge.id, minInterval);
    if (!claimed) {
      return jsonResponse(req, 200, toChargeDto(charge));
    }

    try {
      if (claimed.status === 'AWAITING_PAYMENT') {
        let pey = deps.createPeyAdapter({});
        if (claimed.pey_reference) {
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
          pey = peyResolved.pey;
        }
        const updated = await reconcileSingleAwaitingCharge(claimed, deps.repo, pey);
        return jsonResponse(req, 200, toChargeDto(updated));
      }

      if ((claimed.status === 'EXPIRED' || claimed.status === 'CANCELLED') && claimed.pey_reference) {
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
        const tx = await peyResolved.pey.getTransaction(claimed.pey_reference);
        if (tx.status === 'PAID') {
          if (tx.amountCents === null || tx.amountCents !== claimed.amount_cents) {
            logStructured('warn', 'check_charge.amount_mismatch', {
              chargeId: claimed.id,
              expectedCents: claimed.amount_cents,
              receivedCents: tx.amountCents,
            });
            const reviewRow = await deps.repo.applyTransition({
              chargeId: claimed.id,
              to: 'UNDER_REVIEW',
              peyReference: claimed.pey_reference,
              peyTransactionId: tx.transactionId,
              failureReason: 'AMOUNT_MISMATCH',
            });
            return jsonResponse(req, 200, toChargeDto(reviewRow));
          }

          const updated = await deps.repo.applyTransition({
            chargeId: claimed.id,
            to: 'CONFIRMED',
            peyReference: claimed.pey_reference,
            peyTransactionId: tx.transactionId,
            paidAt: tx.paidAt,
          });
          return jsonResponse(req, 200, toChargeDto(updated));
        }
      }
    } catch (error) {
      if (error instanceof PeyHttpError || (error instanceof Error && error.name === 'AbortError')) {
        logStructured('warn', 'check_charge.pey_error', {
          chargeId: claimed.id,
          reason: error.message,
        });
        return errorResponse(
          req,
          502,
          'PEY_UNAVAILABLE',
          'No pudimos consultar el estado del pago en este momento.'
        );
      }
      throw error;
    }

    return jsonResponse(req, 200, toChargeDto(claimed));
  });
}

if (import.meta.main) {
  const adminClient = createSupabaseAdminClient();
  const handler = createCheckChargeHandler({
    authenticate: createSupabaseAuthResolver(adminClient),
    repo: createSupabaseEdgeRepository(adminClient),
    createPeyAdapter: defaultPeyAdapterFactory,
  });
  Deno.serve(handler);
}
