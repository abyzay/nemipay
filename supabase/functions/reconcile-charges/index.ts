import {
  errorResponse,
  jsonResponse,
  logStructured,
  withEdgeErrorHandling,
} from '../_shared/errors.ts';
import { resolveMerchantDecryptedSecrets } from '../_shared/merchantPey.ts';
import { timingSafeEqualHashed } from '../_shared/money.ts';
import {
  defaultPeyAdapterFactory,
  type PeyAdapter,
  type PeyAdapterFactory,
} from '../_shared/pey.ts';
import { reconcileSingleAwaitingCharge } from '../_shared/reconcileLogic.ts';
import {
  createSupabaseAdminClient,
  createSupabaseEdgeRepository,
  type ChargeRow,
  type EdgeRepository,
} from '../_shared/supabaseAdmin.ts';

export interface ReconcileDeps {
  repo: EdgeRepository;
  createPeyAdapter: PeyAdapterFactory;
  getEncryptionKey?: () => string;
  getCronSecret?: () => string;
}

const RECONCILE_CONCURRENCY = 5;
const RECONCILE_LEASE_NAME = 'reconcile-charges';
const RECONCILE_LEASE_TTL_SECONDS = 25;

async function mapWithConcurrency<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  let nextIndex = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIndex < items.length) {
      const idx = nextIndex;
      nextIndex += 1;
      await worker(items[idx]);
    }
  });
  await Promise.all(runners);
}

export function createReconcileChargesHandler(deps: ReconcileDeps) {
  return withEdgeErrorHandling('reconcile_charges', async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') {
      return errorResponse(req, 405, 'METHOD_NOT_ALLOWED', 'Método no permitido.');
    }

    const expectedSecret = deps.getCronSecret?.() ?? Deno.env.get('CRON_SECRET') ?? '';
    const providedSecret = req.headers.get('x-cron-secret') ?? '';

    if (
      !expectedSecret ||
      !providedSecret ||
      !(await timingSafeEqualHashed(providedSecret, expectedSecret))
    ) {
      return errorResponse(req, 401, 'UNAUTHORIZED', 'Secreto de cron inválido.');
    }

    const leaseAcquired = await deps.repo.acquireReconcileLease(
      RECONCILE_LEASE_NAME,
      RECONCILE_LEASE_TTL_SECONDS
    );
    if (!leaseAcquired) {
      return jsonResponse(req, 200, {
        skipped: true,
        reason: 'LEASE_HELD',
      });
    }

    try {
      const nowMs = Date.now();
      const candidates = await deps.repo.listChargesForReconciliation(20);
      const merchantPeyCache = new Map<string, PeyAdapter | null>();
      const encryptionKey = deps.getEncryptionKey?.();
      let processed = 0;
      let transitioned = 0;

      const getMerchantPeyAdapter = async (merchantId: string): Promise<PeyAdapter | null> => {
        if (merchantPeyCache.has(merchantId)) {
          return merchantPeyCache.get(merchantId) ?? null;
        }
        try {
          const secrets = await resolveMerchantDecryptedSecrets(deps.repo, merchantId, encryptionKey);
          const adapter = secrets.apiKey
            ? deps.createPeyAdapter({ apiKey: secrets.apiKey })
            : null;
          merchantPeyCache.set(merchantId, adapter);
          return adapter;
        } catch (error) {
          logStructured('warn', 'reconcile.decrypt_secret_failed', {
            merchantId,
            error: error instanceof Error ? error.message : 'unknown',
          });
          merchantPeyCache.set(merchantId, null);
          return null;
        }
      };

      const processCharge = async (charge: ChargeRow): Promise<void> => {
        try {
          if (charge.status === 'CREATING') {
            const ageMs = nowMs - new Date(charge.created_at).getTime();
            if (ageMs < 60_000) {
              return;
            }

            const claimed = await deps.repo.claimCheckTurn(charge.id, 0);
            if (!claimed) {
              return;
            }
            processed += 1;

            if (claimed.pey_reference) {
              const merchantPey = await getMerchantPeyAdapter(claimed.merchant_id);
              if (!merchantPey) {
                logStructured('warn', 'reconcile.missing_api_key', {
                  chargeId: claimed.id,
                  merchantId: claimed.merchant_id,
                });
                return;
              }
              const tx = await merchantPey.getTransaction(claimed.pey_reference);
              if (tx.status === 'PAID') {
                if (tx.amountCents === null || tx.amountCents !== claimed.amount_cents) {
                  logStructured('warn', 'reconcile.amount_mismatch', {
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
                  if (reviewRow.status !== charge.status) {
                    transitioned += 1;
                  }
                  return;
                }

                const confirmedRow = await deps.repo.applyTransition({
                  chargeId: claimed.id,
                  to: 'CONFIRMED',
                  peyReference: claimed.pey_reference,
                  peyTransactionId: tx.transactionId,
                  paidAt: tx.paidAt,
                });
                if (confirmedRow.status !== charge.status) {
                  transitioned += 1;
                }
                return;
              }
            }

            const failedRow = await deps.repo.applyTransition({
              chargeId: claimed.id,
              to: 'FAILED',
              failureReason: 'CREATION_TIMEOUT',
            });
            if (failedRow.status !== charge.status) {
              transitioned += 1;
            }
            return;
          }

          if (charge.status === 'AWAITING_PAYMENT') {
            const expiresAtMs = new Date(charge.expires_at).getTime();
            const pastGrace = nowMs > expiresAtMs + 30_000;
            const lastCheckedMs = charge.last_checked_at
              ? new Date(charge.last_checked_at).getTime()
              : 0;
            const staleCheck = !charge.last_checked_at || nowMs - lastCheckedMs >= 20_000;

            if (!pastGrace && !staleCheck) {
              return;
            }

            const claimed = await deps.repo.claimCheckTurn(charge.id, pastGrace ? 0 : 20);
            if (!claimed) {
              return;
            }

            let merchantPey: PeyAdapter | null = null;
            if (claimed.pey_reference) {
              merchantPey = await getMerchantPeyAdapter(claimed.merchant_id);
              if (!merchantPey) {
                if (pastGrace) {
                  const expiredRow = await deps.repo.applyTransition({
                    chargeId: claimed.id,
                    to: 'EXPIRED',
                  });
                  if (expiredRow.status !== charge.status) {
                    transitioned += 1;
                  }
                }
                return;
              }
            }

            processed += 1;
            const updated = await reconcileSingleAwaitingCharge(
              claimed,
              deps.repo,
              merchantPey ?? deps.createPeyAdapter({}),
              nowMs
            );
            if (updated.status !== charge.status) {
              transitioned += 1;
            }
          }
        } catch (error) {
          logStructured('warn', 'reconcile.charge_error', {
            chargeId: charge.id,
            error: error instanceof Error ? error.message : 'unknown',
          });
        }
      };

      await mapWithConcurrency(candidates, RECONCILE_CONCURRENCY, processCharge);

      return jsonResponse(req, 200, {
        scanned: candidates.length,
        processed,
        transitioned,
        expiredBills: await deps.repo.expireStaleBills(),
      });
    } finally {
      try {
        await deps.repo.releaseReconcileLease(RECONCILE_LEASE_NAME);
      } catch {
        // Ignorar fallo al liberar lease; expirará por TTL
      }
    }
  });
}

if (import.meta.main) {
  const adminClient = createSupabaseAdminClient();
  const handler = createReconcileChargesHandler({
    repo: createSupabaseEdgeRepository(adminClient),
    createPeyAdapter: defaultPeyAdapterFactory,
  });
  Deno.serve(handler);
}
