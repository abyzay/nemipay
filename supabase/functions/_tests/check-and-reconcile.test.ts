import { assertEquals } from 'jsr:@std/assert@1';
import { encryptSecret } from '../_shared/crypto.ts';
import { PeyHttpError } from '../_shared/pey.ts';
import { FakePeyAdapter } from '../_shared/peyFake.ts';
import type { ChargeRow } from '../_shared/supabaseAdmin.ts';
import { createCheckChargeHandler } from '../check-charge/index.ts';
import { createReconcileChargesHandler } from '../reconcile-charges/index.ts';
import { InMemoryEdgeRepository } from './inMemoryRepo.ts';

const MERCHANT_A = '11111111-1111-1111-1111-111111111111';
const TEST_ENCRYPTION_KEY = 'test-master-encryption-key-32bytes';

async function seedMerchantApiKey(repo: InMemoryEdgeRepository, merchantId = MERCHANT_A) {
  await repo.upsertMerchantPeyConfig(merchantId, {
    pey_api_key_configured: true,
    pey_webhook_secret_configured: true,
    pey_connectivity_ok: true,
    codi_enabled: true,
    onboarding_step: 6,
  });
  await repo.upsertMerchantPeySecrets(merchantId, {
    pey_api_key_enc: await encryptSecret('pey_live_merchant_a', TEST_ENCRYPTION_KEY, {
      merchantId,
      purpose: 'api_key',
    }),
  });
}

function seedAwaiting(repo: InMemoryEdgeRepository, overrides: Partial<ChargeRow> = {}): ChargeRow {
  const row: ChargeRow = {
    id: crypto.randomUUID(),
    merchant_id: MERCHANT_A,
    amount_cents: 5000,
    currency: 'MXN',
    concept: 'Prueba',
    items: null,
    status: 'AWAITING_PAYMENT',
    idempotency_key: crypto.randomUUID(),
    request_hash: 'h',
    pey_reference: `ref-${crypto.randomUUID().slice(0, 6)}`,
    pey_transaction_id: null,
    qr_payload: 'CODI://TEST',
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

Deno.test('check-charge respeta el intervalo mínimo de 10 s entre consultas a Pey', async () => {
  const repo = new InMemoryEdgeRepository();
  await seedMerchantApiKey(repo);
  const pey = new FakePeyAdapter();
  const charge = seedAwaiting(repo);

  const handler = createCheckChargeHandler({
    authenticate: async () => ({ userId: MERCHANT_A, email: 'a@nemipay.test' }),
    repo,
    createPeyAdapter: () => pey,
    getEncryptionKey: () => TEST_ENCRYPTION_KEY,
    minCheckIntervalSeconds: 10,
  });

  const r1 = await handler(
    new Request('http://localhost/check-charge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chargeId: charge.id }),
    })
  );
  assertEquals(r1.status, 200);
  assertEquals(pey.getCalls, 1);

  // Segunda llamada inmediata dentro de los 10 s NO consulta a Pey
  const r2 = await handler(
    new Request('http://localhost/check-charge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chargeId: charge.id }),
    })
  );
  assertEquals(r2.status, 200);
  assertEquals(pey.getCalls, 1);
});

Deno.test(
  'reconcile-charges rechaza peticiones sin x-cron-secret válido y reconcilia pendientes/expirados',
  async () => {
    const repo = new InMemoryEdgeRepository();
    await seedMerchantApiKey(repo);
    const pey = new FakePeyAdapter();
    const handler = createReconcileChargesHandler({
      repo,
      createPeyAdapter: () => pey,
      getEncryptionKey: () => TEST_ENCRYPTION_KEY,
      getCronSecret: () => 'super-cron-secret',
    });

    const unauthRes = await handler(
      new Request('http://localhost/reconcile-charges', {
        method: 'POST',
        headers: { 'x-cron-secret': 'wrong' },
      })
    );
    assertEquals(unauthRes.status, 401);

    const paidCharge = seedAwaiting(repo, {
      pey_reference: 'ref-paid',
      last_checked_at: new Date(Date.now() - 30_000).toISOString(),
    });
    pey.transactions.set('ref-paid', {
      status: 'PAID',
      peyReference: 'ref-paid',
      transactionId: 'tx-reconciled',
      amountCents: 5000,
      paidAt: new Date().toISOString(),
    });

    const expiredCharge = seedAwaiting(repo, {
      pey_reference: 'ref-expired',
      expires_at: new Date(Date.now() - 60_000).toISOString(),
    });

    const okRes = await handler(
      new Request('http://localhost/reconcile-charges', {
        method: 'POST',
        headers: { 'x-cron-secret': 'super-cron-secret' },
      })
    );
    assertEquals(okRes.status, 200);
    assertEquals((await repo.getChargeById(paidCharge.id))?.status, 'CONFIRMED');
    assertEquals((await repo.getChargeById(expiredCharge.id))?.status, 'EXPIRED');
  }
);

Deno.test(
  'reconcile-charges valida monto en CREATING (fail-closed) y respeta lease de concurrencia',
  async () => {
    const repo = new InMemoryEdgeRepository();
    await seedMerchantApiKey(repo);
    const pey = new FakePeyAdapter();
    const handler = createReconcileChargesHandler({
      repo,
      createPeyAdapter: () => pey,
      getEncryptionKey: () => TEST_ENCRYPTION_KEY,
      getCronSecret: () => 'super-cron-secret',
    });

    const creatingMismatch = seedAwaiting(repo, {
      status: 'CREATING',
      pey_reference: 'ref-creating-bad',
      amount_cents: 5000,
      created_at: new Date(Date.now() - 90_000).toISOString(),
    });
    pey.transactions.set('ref-creating-bad', {
      status: 'PAID',
      peyReference: 'ref-creating-bad',
      transactionId: 'tx-mismatch',
      amountCents: null,
      paidAt: new Date().toISOString(),
    });

    repo.leaseHeld = true;
    const skippedRes = await handler(
      new Request('http://localhost/reconcile-charges', {
        method: 'POST',
        headers: { 'x-cron-secret': 'super-cron-secret' },
      })
    );
    assertEquals(skippedRes.status, 200);
    assertEquals((await skippedRes.json()).skipped, true);

    repo.leaseHeld = false;
    const runRes = await handler(
      new Request('http://localhost/reconcile-charges', {
        method: 'POST',
        headers: { 'x-cron-secret': 'super-cron-secret' },
      })
    );
    assertEquals(runRes.status, 200);
    const updated = await repo.getChargeById(creatingMismatch.id);
    assertEquals(updated?.status, 'UNDER_REVIEW');
    assertEquals(updated?.failure_reason, 'AMOUNT_MISMATCH');
  }
);

Deno.test(
  'check-charge marca UNDER_REVIEW ante discrepancia en EXPIRED y devuelve 502 controlado si Pey falla',
  async () => {
    const repo = new InMemoryEdgeRepository();
    await seedMerchantApiKey(repo);
    const pey = new FakePeyAdapter();

    const expiredPaidBad = seedAwaiting(repo, {
      status: 'EXPIRED',
      pey_reference: 'ref-exp-mismatch',
      amount_cents: 5000,
      expires_at: new Date(Date.now() - 60_000).toISOString(),
    });
    pey.transactions.set('ref-exp-mismatch', {
      status: 'PAID',
      peyReference: 'ref-exp-mismatch',
      transactionId: 'tx-exp-bad',
      amountCents: 4000,
      paidAt: new Date().toISOString(),
    });

    const handler = createCheckChargeHandler({
      authenticate: async () => ({ userId: MERCHANT_A, email: 'a@nemipay.test' }),
      repo,
      createPeyAdapter: () => pey,
      getEncryptionKey: () => TEST_ENCRYPTION_KEY,
      minCheckIntervalSeconds: 0,
    });

    const resMismatch = await handler(
      new Request('http://localhost/check-charge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chargeId: expiredPaidBad.id }),
      })
    );
    assertEquals(resMismatch.status, 200);
    assertEquals((await resMismatch.json()).status, 'UNDER_REVIEW');

    const awaitingCharge = seedAwaiting(repo, { pey_reference: 'ref-fail-pey' });
    pey.getTransaction = async () => {
      throw new PeyHttpError(503, 'Upstream down');
    };

    const resFail = await handler(
      new Request('http://localhost/check-charge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chargeId: awaitingCharge.id }),
      })
    );
    assertEquals(resFail.status, 502);
    assertEquals((await resFail.json()).code, 'PEY_UNAVAILABLE');
  }
);
