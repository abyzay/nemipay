import { isValidWebhookToken } from '../_shared/crypto.ts';
import {
  errorResponse,
  jsonResponse,
  logStructured,
  withEdgeErrorHandling,
} from '../_shared/errors.ts';
import { resolveMerchantDecryptedSecrets } from '../_shared/merchantPey.ts';
import { sha256Hex } from '../_shared/money.ts';
import {
  defaultPeyAdapterFactory,
  WebhookSignatureError,
  type PeyAdapterFactory,
  type VerifiedPeyWebhook,
} from '../_shared/pey.ts';
import {
  createSupabaseAdminClient,
  createSupabaseEdgeRepository,
  type EdgeRepository,
} from '../_shared/supabaseAdmin.ts';

export interface PeyWebhookDeps {
  repo: EdgeRepository;
  createPeyAdapter: PeyAdapterFactory;
  getEncryptionKey?: () => string;
}

const MAX_WEBHOOK_BODY_BYTES = 64 * 1024;

class PayloadTooLargeError extends Error {}

async function readRequestTextWithLimit(req: Request, maxBytes: number): Promise<string> {
  const contentLength = Number.parseInt(req.headers.get('content-length') ?? '', 10);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new PayloadTooLargeError('Payload demasiado grande.');
  }

  if (!req.body) {
    return await req.text();
  }

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          throw new PayloadTooLargeError('Payload demasiado grande.');
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder().decode(combined);
}

function extractWebhookTokenFromRequest(req: Request): string | null {
  const pathname = new URL(req.url).pathname;
  const marker = '/pey-webhook/';
  const idx = pathname.indexOf(marker);
  if (idx === -1) {
    return null;
  }
  const rest = pathname.slice(idx + marker.length).replace(/^\/+|\/+$/g, '');
  if (!rest || rest.includes('/')) {
    return null;
  }
  return rest;
}

export function createPeyWebhookHandler(deps: PeyWebhookDeps) {
  return withEdgeErrorHandling('pey_webhook', async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') {
      return errorResponse(req, 405, 'METHOD_NOT_ALLOWED', 'Método no permitido.');
    }

    const webhookToken = extractWebhookTokenFromRequest(req);
    if (!webhookToken || !isValidWebhookToken(webhookToken)) {
      return errorResponse(req, 404, 'WEBHOOK_ENDPOINT_NOT_FOUND', 'Webhook endpoint no encontrado.');
    }

    const tokenHash = await sha256Hex(webhookToken.trim());
    const config = await deps.repo.findMerchantPeyConfigByWebhookTokenHash(tokenHash);
    if (!config) {
      return errorResponse(req, 404, 'WEBHOOK_ENDPOINT_NOT_FOUND', 'Webhook endpoint no encontrado.');
    }

    const merchantId = config.merchant_id;
    const secrets = await resolveMerchantDecryptedSecrets(
      deps.repo,
      merchantId,
      deps.getEncryptionKey?.()
    );
    if (!secrets.webhookSecret) {
      return errorResponse(
        req,
        401,
        'WEBHOOK_SECRET_NOT_CONFIGURED',
        'Webhook secret no configurado para este comercio.'
      );
    }

    // Leer el cuerpo crudo con tope estricto ANTES de parsear JSON (la firma HMAC usa el texto exacto).
    let rawBody: string;
    try {
      rawBody = await readRequestTextWithLimit(req, MAX_WEBHOOK_BODY_BYTES);
    } catch (error) {
      if (error instanceof PayloadTooLargeError) {
        return errorResponse(req, 413, 'PAYLOAD_TOO_LARGE', 'Cuerpo de webhook demasiado grande.');
      }
      throw error;
    }

    const pey = deps.createPeyAdapter({ webhookSecret: secrets.webhookSecret });

    let verified: VerifiedPeyWebhook;
    try {
      verified = await pey.verifyWebhook(rawBody, req.headers);
    } catch (error) {
      if (error instanceof WebhookSignatureError) {
        logStructured('warn', 'webhook.invalid_signature', {
          merchantId,
          webhookId: req.headers.get('webhook-id') ?? null,
          reason: error.message,
        });
        return errorResponse(req, 401, 'INVALID_SIGNATURE', 'Firma de webhook inválida.');
      }

      const webhookId = req.headers.get('webhook-id')?.trim() ?? null;
      const reason = error instanceof Error ? error.message : 'invalid_payload';
      logStructured('warn', 'webhook.invalid_payload', {
        merchantId,
        webhookId,
        reason,
      });

      if (webhookId) {
        try {
          const { claimed } = await deps.repo.claimWebhookEvent({
            webhookId,
            type: null,
            payload: { rawBody },
            merchantId,
          });
          if (claimed) {
            await deps.repo.markWebhookProcessed(webhookId, reason, merchantId);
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
      merchantId,
    });

    if (!claimed) {
      return jsonResponse(req, 200, { received: true, deduplicated: true });
    }

    try {
      await deps.repo.upsertMerchantPeyConfig(merchantId, {
        last_webhook_at: new Date().toISOString(),
      });

      if (verified.type === 'bank.account.updated') {
        if (!verified.bankAccountId || !verified.codiStatus) {
          logStructured('warn', 'webhook.bank_account_missing_fields', {
            merchantId,
            webhookId: verified.webhookId,
          });
          await deps.repo.markWebhookProcessed(
            verified.webhookId,
            'BANK_ACCOUNT_MISSING_FIELDS',
            merchantId
          );
          return jsonResponse(req, 200, { received: true, bankAccountUpdated: false });
        }

        const updatedAccount = await deps.repo.updateBankAccountStatusByPeyId({
          peyBankAccountId: verified.bankAccountId,
          codiStatus: verified.codiStatus,
          errorMessage: verified.errorMessage,
          merchantId,
        });

        logStructured('info', 'webhook.bank_account_updated', {
          merchantId,
          webhookId: verified.webhookId,
          peyBankAccountId: verified.bankAccountId,
          codiStatus: verified.codiStatus,
          matched: Boolean(updatedAccount),
        });

        await deps.repo.markWebhookProcessed(verified.webhookId, null, merchantId);
        return jsonResponse(req, 200, {
          received: true,
          bankAccountUpdated: Boolean(updatedAccount),
        });
      }

      if (verified.type !== 'codi.qr.payment_received') {
        logStructured('info', 'webhook.ignored_event_type', {
          merchantId,
          webhookId: verified.webhookId,
          type: verified.type,
        });
        await deps.repo.markWebhookProcessed(verified.webhookId, null, merchantId);
        return jsonResponse(req, 200, { received: true, ignored: true });
      }

      if (verified.merchantId && verified.merchantId !== merchantId) {
        logStructured('warn', 'webhook.cross_tenant_mismatch', {
          merchantId,
          payloadMerchantId: verified.merchantId,
          webhookId: verified.webhookId,
        });
        await deps.repo.markWebhookProcessed(verified.webhookId, 'CROSS_TENANT_MISMATCH', merchantId);
        return jsonResponse(req, 200, { received: true, matched: false });
      }

      let charge = verified.chargeId ? await deps.repo.getChargeById(verified.chargeId) : null;
      if (!charge && verified.peyReference) {
        charge = await deps.repo.findChargeByPeyReference(verified.peyReference);
      }

      if (!charge || charge.merchant_id !== merchantId) {
        logStructured('warn', 'webhook.charge_not_found', {
          merchantId,
          webhookId: verified.webhookId,
          chargeId: verified.chargeId,
          peyReference: verified.peyReference,
        });
        await deps.repo.markWebhookProcessed(verified.webhookId, 'CHARGE_NOT_FOUND', merchantId);
        return jsonResponse(req, 200, { received: true, matched: false });
      }

      if (
        charge.pey_reference &&
        verified.peyReference &&
        charge.pey_reference !== verified.peyReference
      ) {
        logStructured('warn', 'webhook.pey_reference_mismatch', {
          merchantId,
          webhookId: verified.webhookId,
          chargeId: charge.id,
        });
        const reviewRow = await deps.repo.applyTransition({
          chargeId: charge.id,
          to: 'UNDER_REVIEW',
          peyTransactionId: verified.transactionId,
          failureReason: 'PEY_REFERENCE_MISMATCH',
        });
        await deps.repo.markWebhookProcessed(verified.webhookId, null, merchantId);
        return jsonResponse(req, 200, { received: true, status: reviewRow.status });
      }

      if (verified.amountCents === null || verified.amountCents !== charge.amount_cents) {
        logStructured('warn', 'webhook.amount_mismatch', {
          merchantId,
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
        await deps.repo.markWebhookProcessed(verified.webhookId, null, merchantId);
        return jsonResponse(req, 200, { received: true, status: reviewRow.status });
      }

      const updated = await deps.repo.applyTransition({
        chargeId: charge.id,
        to: 'CONFIRMED',
        peyReference: verified.peyReference ?? charge.pey_reference,
        peyTransactionId: verified.transactionId,
        paidAt: verified.paidAt,
      });

      await deps.repo.markWebhookProcessed(verified.webhookId, null, merchantId);
      if (updated.status === 'CONFIRMED') {
        logStructured('info', 'webhook.charge_confirmed', {
          merchantId,
          webhookId: verified.webhookId,
          chargeId: updated.id,
          paidAfterExpiry: updated.paid_after_expiry,
        });
      } else {
        logStructured('warn', 'webhook.transition_not_applied', {
          merchantId,
          webhookId: verified.webhookId,
          chargeId: updated.id,
          status: updated.status,
        });
      }

      return jsonResponse(req, 200, { received: true, status: updated.status });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'INTERNAL_ERROR';
      await deps.repo.markWebhookProcessed(verified.webhookId, message, merchantId);
      logStructured('error', 'webhook.processing_failed', {
        merchantId,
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
    createPeyAdapter: defaultPeyAdapterFactory,
  });
  Deno.serve(handler);
}
