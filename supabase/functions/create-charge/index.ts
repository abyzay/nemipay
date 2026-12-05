import { createSupabaseAuthResolver, type AuthResolver } from '../_shared/auth.ts';
import { requestPeyQrForCharge, resolveOrderTotalAndConcept } from '../_shared/chargeFlow.ts';
import { handleCorsPreflight } from '../_shared/cors.ts';
import { errorResponse, jsonResponse, withEdgeErrorHandling } from '../_shared/errors.ts';
import { resolveMerchantPeyForCharge } from '../_shared/merchantPey.ts';
import { sha256Hex } from '../_shared/money.ts';
import { defaultPeyAdapterFactory, type PeyAdapterFactory } from '../_shared/pey.ts';
import {
  createChargeBodySchema,
  uuidSchema,
  type CreateChargeBodyInput,
  type CreateChargeItemInput,
} from '../_shared/schemas.ts';
import {
  createSupabaseAdminClient,
  createSupabaseEdgeRepository,
  toChargeDto,
  type EdgeRepository,
} from '../_shared/supabaseAdmin.ts';

export interface CreateChargeDeps {
  authenticate: AuthResolver;
  repo: EdgeRepository;
  createPeyAdapter: PeyAdapterFactory;
  getEncryptionKey?: () => string;
  getMaxChargeCents?: () => number;
  getChargeTtlSeconds?: () => number;
  getRateLimitPerMinute?: () => number;
}

export function createChargeHandler(deps: CreateChargeDeps) {
  return withEdgeErrorHandling('create_charge', async (req: Request): Promise<Response> => {
    const preflight = handleCorsPreflight(req);
    if (preflight) return preflight;

    if (req.method !== 'POST') {
      return errorResponse(req, 405, 'METHOD_NOT_ALLOWED', 'Método no permitido.');
    }

    const user = await deps.authenticate(req);
    if (!user) {
      return errorResponse(req, 401, 'UNAUTHORIZED', 'Sesión requerida.');
    }

    const rawIdempotencyKey = req.headers.get('idempotency-key')?.trim() ?? '';
    const keyParsed = uuidSchema.safeParse(rawIdempotencyKey);
    if (!keyParsed.success) {
      return errorResponse(
        req,
        400,
        'INVALID_IDEMPOTENCY_KEY',
        'El header Idempotency-Key debe ser un UUID válido.'
      );
    }
    const idempotencyKey: string = keyParsed.data;

    let rawJson: unknown;
    try {
      rawJson = await req.json();
    } catch {
      return errorResponse(req, 400, 'INVALID_JSON', 'Cuerpo JSON inválido.');
    }

    const bodyParsed = createChargeBodySchema.safeParse(rawJson);
    if (!bodyParsed.success) {
      return errorResponse(req, 400, 'VALIDATION_ERROR', 'Datos de cobro inválidos.', {
        issues: bodyParsed.error.issues,
      });
    }

    const maxChargeCents =
      deps.getMaxChargeCents?.() ??
      (Number.parseInt(Deno.env.get('MAX_CHARGE_CENTS') ?? '9999900', 10) || 9999900);
    const ttlSeconds =
      deps.getChargeTtlSeconds?.() ??
      (Number.parseInt(Deno.env.get('CHARGE_TTL_SECONDS') ?? '600', 10) || 600);
    const rateLimitPerMinute = deps.getRateLimitPerMinute?.() ?? 30;

    const payload: CreateChargeBodyInput = bodyParsed.data;
    const canonicalBody =
      'items' in payload && payload.items
        ? {
            mode: 'items',
            items: payload.items.map((item: CreateChargeItemInput) => ({
              productId: item.productId,
              quantity: item.quantity,
            })),
          }
        : {
            mode: 'free',
            amountCents: payload.amountCents,
            concept: (payload.concept ?? 'Cobro NemiPay').trim(),
          };
    const requestHash = await sha256Hex(JSON.stringify(canonicalBody));

    const existing = await deps.repo.findChargeByIdempotencyKey(user.userId, idempotencyKey);
    if (existing) {
      if (existing.request_hash !== requestHash) {
        return errorResponse(
          req,
          409,
          'IDEMPOTENCY_CONFLICT',
          'La llave de idempotencia ya fue usada con datos distintos.'
        );
      }
      return jsonResponse(req, 200, toChargeDto(existing));
    }

    const [allowedByRate, peyResolved, resolved] = await Promise.all([
      deps.repo.consumeRateLimit(user.userId, 'create_charge', rateLimitPerMinute, 60),
      resolveMerchantPeyForCharge({
        req,
        repo: deps.repo,
        merchantId: user.userId,
        createPeyAdapter: deps.createPeyAdapter,
        encryptionKey: deps.getEncryptionKey?.(),
      }),
      resolveOrderTotalAndConcept({
        req,
        repo: deps.repo,
        merchantId: user.userId,
        payload:
          'items' in payload && payload.items
            ? { items: payload.items }
            : { amountCents: payload.amountCents!, concept: payload.concept },
        minAmountCents: 2,
        maxChargeCents,
      }),
    ]);

    if (!allowedByRate) {
      return errorResponse(
        req,
        429,
        'RATE_LIMITED',
        'Demasiados cobros en el último minuto. Espera unos segundos.'
      );
    }
    if (!peyResolved.ok) {
      return peyResolved.response;
    }
    if (!resolved.ok) {
      return resolved.response;
    }

    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();

    let createdCharge;
    try {
      createdCharge = await deps.repo.insertCreatingCharge({
        merchantId: user.userId,
        amountCents: resolved.amountCents,
        concept: resolved.concept,
        items: resolved.itemsSnapshot,
        idempotencyKey,
        requestHash,
        expiresAt,
      });
    } catch (err) {
      // Posible carrera concurrente con la misma idempotency_key
      const raceExisting = await deps.repo.findChargeByIdempotencyKey(user.userId, idempotencyKey);
      if (raceExisting) {
        if (raceExisting.request_hash !== requestHash) {
          return errorResponse(
            req,
            409,
            'IDEMPOTENCY_CONFLICT',
            'La llave de idempotencia ya fue usada con datos distintos.'
          );
        }
        return jsonResponse(req, 200, toChargeDto(raceExisting));
      }
      throw err;
    }

    const qrFlow = await requestPeyQrForCharge({
      req,
      repo: deps.repo,
      pey: peyResolved.pey,
      charge: createdCharge,
      merchantId: user.userId,
      bankAccountId: peyResolved.bankAccountId,
    });
    if (!qrFlow.ok) {
      return qrFlow.response;
    }

    return jsonResponse(req, 201, toChargeDto(qrFlow.charge));
  });
}

if (import.meta.main) {
  const adminClient = createSupabaseAdminClient();
  const handler = createChargeHandler({
    authenticate: createSupabaseAuthResolver(adminClient),
    repo: createSupabaseEdgeRepository(adminClient),
    createPeyAdapter: defaultPeyAdapterFactory,
  });
  Deno.serve(handler);
}
