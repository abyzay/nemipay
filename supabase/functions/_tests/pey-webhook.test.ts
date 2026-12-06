import { assertEquals } from 'jsr:@std/assert@1';
import { encryptSecret, generateWebhookToken } from '../_shared/crypto.ts';
import { sha256Hex } from '../_shared/money.ts';
import { signStandardWebhook } from '../_shared/pey.ts';
import { FakePeyAdapter } from '../_shared/peyFake.ts';
import type { ChargeRow } from '../_shared/supabaseAdmin.ts';
import { createPeyWebhookHandler } from '../pey-webhook/index.ts';
import { InMemoryEdgeRepository } from './inMemoryRepo.ts';

const MERCHANT_A = '11111111-1111-1111-1111-111111111111';
const MERCHANT_B = '22222222-2222-2222-2222-222222222222';
const TEST_ENCRYPTION_KEY = 'test-master-encryption-key-32bytes';

async function seedMerchantWebhook(
  repo: InMemoryEdgeRepository,
  merchantId: string,
  webhookSecret: string
): Promise<string> {
  const token = generateWebhookToken();
  await repo.upsertMerchantPeyConfig(merchantId, {
    webhook_token_hash: await sha256Hex(token),
    webhook_url: `https://test-project.supabase.co/functions/v1/pey-webhook/${token}`,
    pey_api_key_configured: true,
    pey_webhook_secret_configured: true,
    pey_connectivity_ok: true,
    codi_enabled: true,
    onboarding_step: 6,
  });
  await repo.upsertMerchantPeySecrets(merchantId, {
    pey_api_key_enc: await encryptSecret('pey_live_test_key_1234', TEST_ENCRYPTION_KEY, {
      merchantId,
      purpose: 'api_key',
    }),
    pey_webhook_secret_enc: await encryptSecret(webhookSecret, TEST_ENCRYPTION_KEY, {
      merchantId,
      purpose: 'webhook_secret',
    }),
  });
  return token;
}

function seedCharge(repo: InMemoryEdgeRepository, overrides: Partial<ChargeRow> = {}): ChargeRow {
  const id = overrides.id ?? crypto.randomUUID();
  const row: ChargeRow = {
    id,
    merchant_id: MERCHANT_A,
    amount_cents: 8000,
    currency: 'MXN',
    concept: 'Cobro NemiPay',
    items: null,
    status: 'AWAITING_PAYMENT',
    idempotency_key: crypto.randomUUID(),
    request_hash: 'hash',
    pey_reference: 'qr-ref-1',
    pey_transaction_id: null,
    qr_payload: 'CODI://QR',
    expires_at: new Date(Date.now() + 600_000).toISOString(),
    paid_at: null,
    paid_after_expiry: false,
    failure_reason: null,
    last_checked_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
  repo.charges.set(row.id, row);
  return row;
}

async function makeSignedRequest(
  token: string,
  secret: string,
  webhookId: string,
  payload: Record<string, unknown>
): Promise<Request> {
  const rawBody = JSON.stringify(payload);
  const ts = Math.floor(Date.now() / 1000);
  const sig = await signStandardWebhook(secret, webhookId, ts, rawBody);
  return new Request(`http://localhost/pey-webhook/${token}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'webhook-id': webhookId,
      'webhook-timestamp': String(ts),
      'webhook-signature': sig,
    },
    body: rawBody,
  });
}

Deno.test('pey-webhook devuelve 404 para token faltante o desconocido y 401 para firma inválida', async () => {
  const repo = new InMemoryEdgeRepository();
  const pey = new FakePeyAdapter();
  const tokenA = await seedMerchantWebhook(repo, MERCHANT_A, pey.webhookSecret);
  const handler = createPeyWebhookHandler({
    repo,
    createPeyAdapter: () => pey,
    getEncryptionKey: () => TEST_ENCRYPTION_KEY,
  });

  const missingTokenRes = await handler(
    new Request('http://localhost/pey-webhook', {
      method: 'POST',
      body: '{}',
    })
  );
  assertEquals(missingTokenRes.status, 404);

  const unknownTokenRes = await handler(
    new Request(`http://localhost/pey-webhook/${generateWebhookToken()}`, {
      method: 'POST',
      body: '{}',
    })
  );
  assertEquals(unknownTokenRes.status, 404);

  const badSigRes = await handler(
    new Request(`http://localhost/pey-webhook/${tokenA}`, {
      method: 'POST',
      headers: {
        'webhook-id': 'msg_bad',
        'webhook-timestamp': String(Math.floor(Date.now() / 1000)),
        'webhook-signature': 'v1,invalidSignatureBase64==',
      },
      body: JSON.stringify({ type: 'codi.qr.payment_received' }),
    })
  );
  assertEquals(badSigRes.status, 401);
});

Deno.test('pey-webhook aísla comercios: token del comercio A no confirma cobros del comercio B', async () => {
  const repo = new InMemoryEdgeRepository();
  const pey = new FakePeyAdapter();
  const tokenA = await seedMerchantWebhook(repo, MERCHANT_A, pey.webhookSecret);
  const chargeB = seedCharge(repo, { merchant_id: MERCHANT_B, pey_reference: 'qr-ref-b' });

  const handler = createPeyWebhookHandler({
    repo,
    createPeyAdapter: () => pey,
    getEncryptionKey: () => TEST_ENCRYPTION_KEY,
  });

  const res = await handler(
    await makeSignedRequest(tokenA, pey.webhookSecret, 'msg_cross_tenant', {
      type: 'codi.qr.payment_received',
      amount: 80,
      codiQrId: chargeB.pey_reference,
      transactionId: 'tx-cross-1',
      datePaid: Math.floor(Date.now() / 1000),
      metadata: { externalMetadata: { chargeId: chargeB.id, merchantId: MERCHANT_B } },
    })
  );
  assertEquals(res.status, 200);
  assertEquals((await res.json()).matched, false);
  assertEquals((await repo.getChargeById(chargeB.id))?.status, 'AWAITING_PAYMENT');
});

Deno.test('pey-webhook deduplica webhook_id repetido y confirma una sola vez', async () => {
  const repo = new InMemoryEdgeRepository();
  const pey = new FakePeyAdapter();
  const tokenA = await seedMerchantWebhook(repo, MERCHANT_A, pey.webhookSecret);
  const handler = createPeyWebhookHandler({
    repo,
    createPeyAdapter: () => pey,
    getEncryptionKey: () => TEST_ENCRYPTION_KEY,
  });
  const charge = seedCharge(repo);

  const payload = {
    type: 'codi.qr.payment_received',
    amount: 80,
    codiQrId: charge.pey_reference,
    transactionId: 'tx-001',
    datePaid: Math.floor(Date.now() / 1000),
    metadata: { externalMetadata: { chargeId: charge.id, merchantId: MERCHANT_A } },
  };

  const r1 = await handler(await makeSignedRequest(tokenA, pey.webhookSecret, 'msg_dup_1', payload));
  const r2 = await handler(await makeSignedRequest(tokenA, pey.webhookSecret, 'msg_dup_1', payload));

  assertEquals(r1.status, 200);
  assertEquals(r2.status, 200);
  assertEquals(repo.transitionCallsToConfirmed, 1);
  assertEquals((await repo.getChargeById(charge.id))?.status, 'CONFIRMED');
  assertEquals(Boolean((await repo.getMerchantPeyConfig(MERCHANT_A))?.last_webhook_at), true);
});

Deno.test('pey-webhook marca UNDER_REVIEW si el monto no coincide', async () => {
  const repo = new InMemoryEdgeRepository();
  const pey = new FakePeyAdapter();
  const tokenA = await seedMerchantWebhook(repo, MERCHANT_A, pey.webhookSecret);
  const handler = createPeyWebhookHandler({
    repo,
    createPeyAdapter: () => pey,
    getEncryptionKey: () => TEST_ENCRYPTION_KEY,
  });
  const charge = seedCharge(repo, { amount_cents: 8000 });

  const res = await handler(
    await makeSignedRequest(tokenA, pey.webhookSecret, 'msg_mismatch', {
      type: 'codi.qr.payment_received',
      amount: 75,
      codiQrId: charge.pey_reference,
      transactionId: 'tx-002',
      datePaid: Math.floor(Date.now() / 1000),
      metadata: { externalMetadata: { chargeId: charge.id } },
    })
  );

  assertEquals(res.status, 200);
  assertEquals((await repo.getChargeById(charge.id))?.status, 'UNDER_REVIEW');
});

Deno.test(
  'pey-webhook registra pago tardío tras expirar con paid_after_expiry = true',
  async () => {
    const repo = new InMemoryEdgeRepository();
    const pey = new FakePeyAdapter();
    const tokenA = await seedMerchantWebhook(repo, MERCHANT_A, pey.webhookSecret);
    const handler = createPeyWebhookHandler({
      repo,
      createPeyAdapter: () => pey,
      getEncryptionKey: () => TEST_ENCRYPTION_KEY,
    });
    const charge = seedCharge(repo, {
      status: 'EXPIRED',
      expires_at: new Date(Date.now() - 120_000).toISOString(),
    });

    const res = await handler(
      await makeSignedRequest(tokenA, pey.webhookSecret, 'msg_late', {
        type: 'codi.qr.payment_received',
        amount: 80,
        codiQrId: charge.pey_reference,
        transactionId: 'tx-003',
        datePaid: Math.floor(Date.now() / 1000),
        metadata: { externalMetadata: { chargeId: charge.id } },
      })
    );

    assertEquals(res.status, 200);
    const updated = await repo.getChargeById(charge.id);
    assertEquals(updated?.status, 'CONFIRMED');
    assertEquals(updated?.paid_after_expiry, true);
  }
);

Deno.test(
  'pey-webhook maneja eventos desconocidos sin romper y dos webhooks simultáneos hacen una sola transición',
  async () => {
    const repo = new InMemoryEdgeRepository();
    const pey = new FakePeyAdapter();
    const tokenA = await seedMerchantWebhook(repo, MERCHANT_A, pey.webhookSecret);
    const handler = createPeyWebhookHandler({
      repo,
      createPeyAdapter: () => pey,
      getEncryptionKey: () => TEST_ENCRYPTION_KEY,
    });
    const charge = seedCharge(repo);

    const unknownRes = await handler(
      await makeSignedRequest(tokenA, pey.webhookSecret, 'msg_unknown_ev', {
        type: 'codi.qr.expired',
        codiQrId: charge.pey_reference,
      })
    );
    assertEquals(unknownRes.status, 200);
    assertEquals((await repo.getChargeById(charge.id))?.status, 'AWAITING_PAYMENT');

    const paymentPayload = {
      type: 'codi.qr.payment_received',
      amount: 80,
      codiQrId: charge.pey_reference,
      transactionId: 'tx-concurrent',
      datePaid: Math.floor(Date.now() / 1000),
      metadata: { externalMetadata: { chargeId: charge.id } },
    };

    const [resA, resB] = await Promise.all([
      handler(await makeSignedRequest(tokenA, pey.webhookSecret, 'msg_c1', paymentPayload)),
      handler(await makeSignedRequest(tokenA, pey.webhookSecret, 'msg_c2', paymentPayload)),
    ]);

    assertEquals(resA.status, 200);
    assertEquals(resB.status, 200);
    assertEquals(repo.transitionCallsToConfirmed, 1);
  }
);

Deno.test(
  'pey-webhook confirma cobro aún en estado CREATING y permite reintentar tras error transitorio',
  async () => {
    const repo = new InMemoryEdgeRepository();
    const pey = new FakePeyAdapter();
    const tokenA = await seedMerchantWebhook(repo, MERCHANT_A, pey.webhookSecret);
    const charge = seedCharge(repo, { status: 'CREATING', pey_reference: null });

    let shouldFail = true;
    const flakyRepo = Object.create(repo) as InMemoryEdgeRepository;
    flakyRepo.applyTransition = async (params) => {
      if (shouldFail) {
        shouldFail = false;
        throw new Error('DB_TRANSIENT_ERROR');
      }
      return await repo.applyTransition(params);
    };

    const handler = createPeyWebhookHandler({
      repo: flakyRepo,
      createPeyAdapter: () => pey,
      getEncryptionKey: () => TEST_ENCRYPTION_KEY,
    });
    const payload = {
      type: 'codi.qr.payment_received',
      amount: 80,
      codiQrId: 'qr-late-creating',
      transactionId: 'tx-creating-1',
      datePaid: Math.floor(Date.now() / 1000),
      metadata: { externalMetadata: { chargeId: charge.id } },
    };

    const r1 = await handler(await makeSignedRequest(tokenA, pey.webhookSecret, 'msg_retry_1', payload));
    assertEquals(r1.status, 500);
    assertEquals((await repo.getChargeById(charge.id))?.status, 'CREATING');

    const r2 = await handler(await makeSignedRequest(tokenA, pey.webhookSecret, 'msg_retry_1', payload));
    assertEquals(r2.status, 200);
    assertEquals((await repo.getChargeById(charge.id))?.status, 'CONFIRMED');
  }
);

Deno.test(
  'pey-webhook devuelve 400 (no 401) si firma es válida pero payload es inválido, y detecta pey_reference distinto',
  async () => {
    const repo = new InMemoryEdgeRepository();
    const pey = new FakePeyAdapter();
    const tokenA = await seedMerchantWebhook(repo, MERCHANT_A, pey.webhookSecret);
    const handler = createPeyWebhookHandler({
      repo,
      createPeyAdapter: () => pey,
      getEncryptionKey: () => TEST_ENCRYPTION_KEY,
    });

    const ts = Math.floor(Date.now() / 1000);
    const badRaw = '{invalid-json';
    const badSig = await signStandardWebhook(pey.webhookSecret, 'msg_bad_json', ts, badRaw);
    const badRes = await handler(
      new Request(`http://localhost/pey-webhook/${tokenA}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'webhook-id': 'msg_bad_json',
          'webhook-timestamp': String(ts),
          'webhook-signature': badSig,
        },
        body: badRaw,
      })
    );
    assertEquals(badRes.status, 400);
    assertEquals(repo.webhookEvents.get(`${MERCHANT_A}:msg_bad_json`)?.processed_at, null);

    const charge = seedCharge(repo, { pey_reference: 'expected-ref' });
    const mismatchRes = await handler(
      await makeSignedRequest(tokenA, pey.webhookSecret, 'msg_ref_mismatch', {
        type: 'codi.qr.payment_received',
        amount: 80,
        codiQrId: 'different-ref',
        transactionId: 'tx-ref-bad',
        datePaid: ts,
        metadata: { externalMetadata: { chargeId: charge.id } },
      })
    );
    assertEquals(mismatchRes.status, 200);
    const updated = await repo.getChargeById(charge.id);
    assertEquals(updated?.status, 'UNDER_REVIEW');
    assertEquals(updated?.failure_reason, 'PEY_REFERENCE_MISMATCH');
  }
);

Deno.test(
  'pey-webhook aísla webhook_id por comercio, rechaza secreto inválido con 401 sin escribir DB y limita payload > 64KB',
  async () => {
    const repo = new InMemoryEdgeRepository();
    const pey = new FakePeyAdapter();
    const tokenA = await seedMerchantWebhook(repo, MERCHANT_A, pey.webhookSecret);
    const tokenB = await seedMerchantWebhook(repo, MERCHANT_B, pey.webhookSecret);

    // Comercio B con secreto mal formado no debe escribir webhook_events al fallar verificación
    await repo.upsertMerchantPeySecrets(MERCHANT_B, {
      pey_webhook_secret_enc: await encryptSecret('whsec_bad!!secret', TEST_ENCRYPTION_KEY, {
        merchantId: MERCHANT_B,
        purpose: 'webhook_secret',
      }),
    });

    const handler = createPeyWebhookHandler({
      repo,
      createPeyAdapter: () => pey,
      getEncryptionKey: () => TEST_ENCRYPTION_KEY,
    });

    const badSecretRes = await handler(
      new Request(`http://localhost/pey-webhook/${tokenB}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'webhook-id': 'msg_bad_whsec',
          'webhook-timestamp': String(Math.floor(Date.now() / 1000)),
          'webhook-signature': 'v1,dummy',
        },
        body: '{}',
      })
    );
    assertEquals(badSecretRes.status, 401);
    assertEquals(repo.webhookEvents.has(`${MERCHANT_B}:msg_bad_whsec`), false);

    // Restaurar secreto válido en B y verificar que el mismo webhook_id se procesa por separado en A y B
    await repo.upsertMerchantPeySecrets(MERCHANT_B, {
      pey_webhook_secret_enc: await encryptSecret(pey.webhookSecret, TEST_ENCRYPTION_KEY, {
        merchantId: MERCHANT_B,
        purpose: 'webhook_secret',
      }),
    });

    const chargeA = seedCharge(repo, { merchant_id: MERCHANT_A, pey_reference: 'ref-iso-a' });
    const chargeB = seedCharge(repo, { merchant_id: MERCHANT_B, pey_reference: 'ref-iso-b' });
    const ts = Math.floor(Date.now() / 1000);

    const resB = await handler(
      await makeSignedRequest(tokenB, pey.webhookSecret, 'msg_shared_id', {
        type: 'codi.qr.payment_received',
        amount: 80,
        codiQrId: chargeB.pey_reference,
        transactionId: 'tx-iso-b',
        datePaid: ts,
        metadata: { externalMetadata: { chargeId: chargeB.id, merchantId: MERCHANT_B } },
      })
    );
    assertEquals(resB.status, 200);
    assertEquals((await repo.getChargeById(chargeB.id))?.status, 'CONFIRMED');

    const resA = await handler(
      await makeSignedRequest(tokenA, pey.webhookSecret, 'msg_shared_id', {
        type: 'codi.qr.payment_received',
        amount: 80,
        codiQrId: chargeA.pey_reference,
        transactionId: 'tx-iso-a',
        datePaid: ts,
        metadata: { externalMetadata: { chargeId: chargeA.id, merchantId: MERCHANT_A } },
      })
    );
    assertEquals(resA.status, 200);
    assertEquals((await resA.json()).deduplicated, undefined);
    assertEquals((await repo.getChargeById(chargeA.id))?.status, 'CONFIRMED');

    // Rechaza payload > 64 KB antes de verificar firma
    const oversized = await handler(
      new Request(`http://localhost/pey-webhook/${tokenA}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: 'x'.repeat(70 * 1024),
      })
    );
    assertEquals(oversized.status, 413);
  }
);
