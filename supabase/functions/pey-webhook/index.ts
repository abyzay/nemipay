import {
  errorResponse,
  jsonResponse,
  logStructured,
  withEdgeErrorHandling,
} from '../_shared/errors.ts';
import {
  RealPeyAdapter,
  WebhookSignatureError,
  type PeyAdapter,
  type VerifiedPeyWebhook,
} from '../_shared/pey.ts';
import {
  createSupabaseAdminClient,
  createSupabaseEdgeRepository,
  type EdgeRepository,
} from '../_shared/supabaseAdmin.ts';

export interface PeyWebhookDeps {
  repo: EdgeRepository;
  pey: PeyAdapter;
}

export function createPeyWebhookHandler(deps: PeyWebhookDeps) {
  return withEdgeErrorHandling('pey_webhook', async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') {
      return errorResponse(req, 405, 'METHOD_NOT_ALLOWED', 'Método no permitido.');
    }

    // Leer el cuerpo crudo ANTES de parsear JSON (la firma HMAC usa el texto exacto).
    const rawBody = await req.text();

    let verified: VerifiedPeyWebhook;
    try {
      verified = await deps.pey.verifyWebhook(rawBody, req.headers);
    } catch (error) {
      if (error instanceof WebhookSignatureError) {
        logStructured('warn', 'webhook.invalid_signature', {
          webhookId: req.headers.get('webhook-id') ?? null,
          reason: error.message,
        });
        return errorResponse(req, 401, 'INVALID_SIGNATURE', 'Firma de webhook inválida.');
      }

      const webhookId = req.headers.get('webhook-id')?.trim() ?? null;
      const reason = error instanceof Error ? error.message : 'invalid_payload';
      logStructured('warn', 'webhook.invalid_payload', {
        webhookId,
        reason,
      });

      if (webhookId) {
        try {
          const { claimed } = await deps.repo.claimWebhookEvent({
            webhookId,
            type: null,
            payload: { rawBody },
          });
          if (claimed) {
            await deps.repo.markWebhookProcessed(webhookId, reason);
          }
        } catch {
          // Ignorar fallo secundario de auditoría
        }
      }

      return errorResponse(req, 400, 'INVALID_WEBHOOK_PAYLOAD', 'Payload de webhook inválido.');
    }

    const { claimed } = await deps.repo.claimWebhookEvent({
      webhookId: verified.webhookId,
      type: verified.type,
      payload: verified.rawPayload,
    });

    if (!claimed) {
      return jsonResponse(req, 200, { received: true, deduplicated: true });
    }

    try {
      if (verified.type === 'bank.account.updated') {
        if (!verified.bankAccountId || !verified.codiStatus) {
          logStructured('warn', 'webhook.bank_account_missing_fields', {
            webhookId: verified.webhookId,
          });
          await deps.repo.markWebhookProcessed(verified.webhookId, 'BANK_ACCOUNT_MISSING_FIELDS');
          return jsonResponse(req, 200, { received: true, bankAccountUpdated: false });
        }

        const updatedAccount = await deps.repo.updateBankAccountStatusByPeyId({
          peyBankAccountId: verified.bankAccountId,
          codiStatus: verified.codiStatus,
          errorMessage: verified.errorMessage,
        });

        logStructured('info', 'webhook.bank_account_updated', {
          webhookId: verified.webhookId,
          peyBankAccountId: verified.bankAccountId,
          codiStatus: verified.codiStatus,
          matched: Boolean(updatedAccount),
        });

        await deps.repo.markWebhookProcessed(verified.webhookId, null);
        return jsonResponse(req, 200, {
          received: true,
          bankAccountUpdated: Boolean(updatedAccount),
        });
      }

      if (verified.type !== 'codi.qr.payment_received') {
        logStructured('info', 'webhook.ignored_event_type', {
          webhookId: verified.webhookId,
          type: verified.type,
        });
        await deps.repo.markWebhookProcessed(verified.webhookId, null);
        return jsonResponse(req, 200, { received: true, ignored: true });
      }

      let charge = verified.chargeId ? await deps.repo.getChargeById(verified.chargeId) : null;
      if (!charge && verified.peyReference) {
        charge = await deps.repo.findChargeByPeyReference(verified.peyReference);
      }

      if (!charge) {
        logStructured('warn', 'webhook.charge_not_found', {
          webhookId: verified.webhookId,
          chargeId: verified.chargeId,
          peyReference: verified.peyReference,
        });
        await deps.repo.markWebhookProcessed(verified.webhookId, 'CHARGE_NOT_FOUND');
        return jsonResponse(req, 200, { received: true, matched: false });
      }

      if (
        charge.pey_reference &&
        verified.peyReference &&
        charge.pey_reference !== verified.peyReference
      ) {
        logStructured('warn', 'webhook.pey_reference_mismatch', {
          webhookId: verified.webhookId,
          chargeId: charge.id,
        });
        const reviewRow = await deps.repo.applyTransition({
          chargeId: charge.id,
          to: 'UNDER_REVIEW',
          peyTransactionId: verified.transactionId,
          failureReason: 'PEY_REFERENCE_MISMATCH',
        });
        await deps.repo.markWebhookProcessed(verified.webhookId, null);
        return jsonResponse(req, 200, { received: true, status: reviewRow.status });
      }

      if (verified.amountCents === null || verified.amountCents !== charge.amount_cents) {
        logStructured('warn', 'webhook.amount_mismatch', {
          webhookId: verified.webhookId,
          chargeId: charge.id,
          expectedCents: charge.amount_cents,
          receivedCents: verified.amountCents,
        });
        const reviewRow = await deps.repo.applyTransition({
          chargeId: charge.id,
          to: 'UNDER_REVIEW',
          peyReference: verified.peyReference ?? charge.pey_reference,
          peyTransactionId: verified.transactionId,
          failureReason: 'AMOUNT_MISMATCH',
        });
        await deps.repo.markWebhookProcessed(verified.webhookId, null);
        return jsonResponse(req, 200, { received: true, status: reviewRow.status });
      }

      const updated = await deps.repo.applyTransition({
        chargeId: charge.id,
        to: 'CONFIRMED',
        peyReference: verified.peyReference ?? charge.pey_reference,
        peyTransactionId: verified.transactionId,
        paidAt: verified.paidAt,
      });

      await deps.repo.markWebhookProcessed(verified.webhookId, null);
      if (updated.status === 'CONFIRMED') {
        logStructured('info', 'webhook.charge_confirmed', {
          webhookId: verified.webhookId,
          chargeId: updated.id,
          paidAfterExpiry: updated.paid_after_expiry,
        });
      } else {
        logStructured('warn', 'webhook.transition_not_applied', {
          webhookId: verified.webhookId,
          chargeId: updated.id,
          status: updated.status,
        });
      }

      return jsonResponse(req, 200, { received: true, status: updated.status });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'INTERNAL_ERROR';
      await deps.repo.markWebhookProcessed(verified.webhookId, message);
      logStructured('error', 'webhook.processing_failed', {
        webhookId: verified.webhookId,
        error: message,
      });
      return errorResponse(req, 500, 'WEBHOOK_PROCESSING_FAILED', 'Error procesando webhook.');
    }
  });
}

if (import.meta.main) {
  const adminClient = createSupabaseAdminClient();
  const handler = createPeyWebhookHandler({
    repo: createSupabaseEdgeRepository(adminClient),
    pey: new RealPeyAdapter(),
  });
  Deno.serve(handler);
}
