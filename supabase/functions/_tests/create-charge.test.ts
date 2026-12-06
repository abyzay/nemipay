import { assertEquals, assertThrows } from 'jsr:@std/assert@1';
import { encryptSecret } from '../_shared/crypto.ts';
import { FakePeyAdapter } from '../_shared/peyFake.ts';
import { createChargeHandler } from '../create-charge/index.ts';
import { InMemoryEdgeRepository } from './inMemoryRepo.ts';

const MERCHANT_A = '11111111-1111-1111-1111-111111111111';
const MERCHANT_B = '22222222-2222-2222-2222-222222222222';
const PROD_1 = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const PROD_2 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const PROD_INACTIVE = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const PROD_OTHER = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const TEST_ENCRYPTION_KEY = 'test-master-encryption-key-32bytes';

async function setup() {
  const repo = new InMemoryEdgeRepository();
  repo.products.set(PROD_1, {
    id: PROD_1,
    merchant_id: MERCHANT_A,
    name: 'Agua 600ml',
    price_cents: 1500,
    active: true,
  });
  repo.products.set(PROD_2, {
    id: PROD_2,
    merchant_id: MERCHANT_A,
    name: 'Fruta picada',
    price_cents: 4500,
    active: true,
  });
  repo.products.set(PROD_INACTIVE, {
    id: PROD_INACTIVE,
    merchant_id: MERCHANT_A,
    name: 'Inactivo',
    price_cents: 2000,
    active: false,
  });
  repo.products.set(PROD_OTHER, {
    id: PROD_OTHER,
    merchant_id: MERCHANT_B,
    name: 'Ajeno',
    price_cents: 3000,
    active: true,
  });

  const nowIso = new Date().toISOString();
  repo.bankAccounts.set(MERCHANT_A, {
    merchant_id: MERCHANT_A,
    pey_bank_account_id: 'ba-merchant-a-active',
    alias: 'Cuenta Principal',
    legal_name: 'Comercio A SA',
    clabe: '012180015826225713',
    bank_name: 'BBVA',
    entity_type: 'BUSINESS',
    tax_id: null,
    codi_status: 'ACTIVE',
    error_message: null,
    registered_at: nowIso,
    activated_at: nowIso,
    updated_at: nowIso,
  });

  const pey = new FakePeyAdapter();
  await repo.upsertMerchantPeyConfig(MERCHANT_A, {
    webhook_token_hash: 'hash-a',
    webhook_url: 'https://test-project.supabase.co/functions/v1/pey-webhook/wh_test_a',
    bank_account_mode: 'REGISTERED_BANK_ACCOUNT',
    pey_api_key_configured: true,
    pey_webhook_secret_configured: true,
    pey_connectivity_ok: true,
    codi_enabled: true,
    onboarding_step: 6,
  });
  await repo.upsertMerchantPeySecrets(MERCHANT_A, {
    pey_api_key_enc: await encryptSecret('pey_live_merchant_a', TEST_ENCRYPTION_KEY, {
      merchantId: MERCHANT_A,
      purpose: 'api_key',
    }),
    pey_webhook_secret_enc: await encryptSecret(pey.webhookSecret, TEST_ENCRYPTION_KEY, {
      merchantId: MERCHANT_A,
      purpose: 'webhook_secret',
    }),
  });

  const handler = createChargeHandler({
    authenticate: async (req) => {
      const auth = req.headers.get('authorization');
      if (auth === 'Bearer valid-a') return { userId: MERCHANT_A, email: 'a@nemipay.test' };
      return null;
    },
    repo,
    createPeyAdapter: () => pey,
    getEncryptionKey: () => TEST_ENCRYPTION_KEY,
  });

  return { repo, pey, handler };
}

Deno.test('FakePeyAdapter se niega a cargarse si APP_ENV=production', () => {
  const prev = Deno.env.get('APP_ENV');
  Deno.env.set('APP_ENV', 'production');
  try {
    assertThrows(() => new FakePeyAdapter(), Error, 'APP_ENV=production');
  } finally {
    if (prev === undefined) Deno.env.delete('APP_ENV');
    else Deno.env.set('APP_ENV', prev);
  }
});

Deno.test('create-charge rechaza sin JWT con 401', async () => {
  const { handler } = await setup();
  const res = await handler(
    new Request('http://localhost/create-charge', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({ amountCents: 5000 }),
    })
  );
  assertEquals(res.status, 401);
});

Deno.test(
  'create-charge idempotencia: misma key mismo body -> 200; distinto body -> 409',
  async () => {
    const { handler, pey } = await setup();
    const key = crypto.randomUUID();

    const res1 = await handler(
      new Request('http://localhost/create-charge', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid-a',
          'Content-Type': 'application/json',
          'Idempotency-Key': key,
        },
        body: JSON.stringify({ amountCents: 8000, concept: 'Corte' }),
      })
    );
    assertEquals(res1.status, 201);
    const dto1 = await res1.json();
    assertEquals(dto1.amountCents, 8000);
    assertEquals(dto1.status, 'AWAITING_PAYMENT');
    assertEquals(pey.createCalls, 1);

    const res2 = await handler(
      new Request('http://localhost/create-charge', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid-a',
          'Content-Type': 'application/json',
          'Idempotency-Key': key,
        },
        body: JSON.stringify({ amountCents: 8000, concept: 'Corte' }),
      })
    );
    assertEquals(res2.status, 200);
    const dto2 = await res2.json();
    assertEquals(dto2.id, dto1.id);
    assertEquals(pey.createCalls, 1);

    const resConflict = await handler(
      new Request('http://localhost/create-charge', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid-a',
          'Content-Type': 'application/json',
          'Idempotency-Key': key,
        },
        body: JSON.stringify({ amountCents: 9000, concept: 'Corte' }),
      })
    );
    assertEquals(resConflict.status, 409);
  }
);

Deno.test(
  'create-charge calcula total en servidor y snapshot no cambia si cambia el precio',
  async () => {
    const { handler, repo } = await setup();

    const res = await handler(
      new Request('http://localhost/create-charge', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid-a',
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({
          items: [
            { productId: PROD_1, quantity: 2 }, // 2 * 1500 = 3000
            { productId: PROD_2, quantity: 1 }, // 1 * 4500 = 4500
          ],
        }),
      })
    );

    assertEquals(res.status, 201);
    const dto = await res.json();
    assertEquals(dto.amountCents, 7500);
    assertEquals(dto.concept, '2× Agua 600ml, 1× Fruta picada');

    // Cambiar el precio del producto en BD no altera el cobro previo
    repo.products.get(PROD_1)!.price_cents = 9900;
    const savedCharge = await repo.getChargeById(dto.id);
    assertEquals(savedCharge?.amount_cents, 7500);
    assertEquals(savedCharge?.items?.[0].priceCents, 1500);
  }
);

Deno.test(
  'create-charge rechaza items y amountCents juntos, productos ajenos/inactivos y cantidades inválidas',
  async () => {
    const { handler } = await setup();

    const bothRes = await handler(
      new Request('http://localhost/create-charge', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid-a',
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({
          amountCents: 1000,
          items: [{ productId: PROD_1, quantity: 1 }],
        }),
      })
    );
    assertEquals(bothRes.status, 400);

    for (const productId of [PROD_INACTIVE, PROD_OTHER, 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee']) {
      const badProdRes = await handler(
        new Request('http://localhost/create-charge', {
          method: 'POST',
          headers: {
            Authorization: 'Bearer valid-a',
            'Content-Type': 'application/json',
            'Idempotency-Key': crypto.randomUUID(),
          },
          body: JSON.stringify({
            items: [{ productId, quantity: 1 }],
          }),
        })
      );
      assertEquals(badProdRes.status, 400);
    }

    for (const quantity of [0, 100]) {
      const badQtyRes = await handler(
        new Request('http://localhost/create-charge', {
          method: 'POST',
          headers: {
            Authorization: 'Bearer valid-a',
            'Content-Type': 'application/json',
            'Idempotency-Key': crypto.randomUUID(),
          },
          body: JSON.stringify({
            items: [{ productId: PROD_1, quantity }],
          }),
        })
      );
      assertEquals(badQtyRes.status, 400);
    }
  }
);

Deno.test('create-charge permite cobros desde $0.02 MXN (2 centavos) y rechaza $0.01 MXN', async () => {
  const { handler, repo } = await setup();

  const tooLowRes = await handler(
    new Request('http://localhost/create-charge', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-a',
        'Content-Type': 'application/json',
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({ amountCents: 1, concept: 'Muy bajo' }),
    })
  );
  assertEquals(tooLowRes.status, 400);

  const minFreeRes = await handler(
    new Request('http://localhost/create-charge', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-a',
        'Content-Type': 'application/json',
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({ amountCents: 2, concept: 'Micro cobro' }),
    })
  );
  assertEquals(minFreeRes.status, 201);
  const minFreeDto = await minFreeRes.json();
  assertEquals(minFreeDto.amountCents, 2);

  const microProdId = 'eeeeeeee-1111-2222-3333-444444444444';
  repo.products.set(microProdId, {
    id: microProdId,
    merchant_id: MERCHANT_A,
    name: 'Producto micro',
    price_cents: 2,
    active: true,
  });

  const itemRes = await handler(
    new Request('http://localhost/create-charge', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-a',
        'Content-Type': 'application/json',
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({
        items: [{ productId: microProdId, quantity: 1 }],
      }),
    })
  );
  assertEquals(itemRes.status, 201);
  const itemDto = await itemRes.json();
  assertEquals(itemDto.amountCents, 2);
});
