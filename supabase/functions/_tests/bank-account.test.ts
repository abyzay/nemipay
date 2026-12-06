import { assertEquals } from 'jsr:@std/assert@1';
import { encryptSecret, generateWebhookToken } from '../_shared/crypto.ts';
import { sha256Hex } from '../_shared/money.ts';
import { signStandardWebhook } from '../_shared/pey.ts';
import { FakePeyAdapter } from '../_shared/peyFake.ts';
import { createChargeHandler } from '../create-charge/index.ts';
import { createManageBankAccountHandler } from '../manage-bank-account/index.ts';
import { createPeyWebhookHandler } from '../pey-webhook/index.ts';
import { InMemoryEdgeRepository } from './inMemoryRepo.ts';

const MERCHANT_A = '11111111-1111-1111-1111-111111111111';
const TEST_ENCRYPTION_KEY = 'test-master-encryption-key-32bytes';
const VALID_TEST_CLABE = '012180015826225713';

async function setup(options?: { bankAccountMode?: 'API_KEY_DEFAULT' | 'REGISTERED_BANK_ACCOUNT' }) {
  const repo = new InMemoryEdgeRepository();
  const pey = new FakePeyAdapter();
  const webhookToken = generateWebhookToken();

  await repo.upsertMerchantPeyConfig(MERCHANT_A, {
    webhook_token_hash: await sha256Hex(webhookToken),
    webhook_url: `https://test-project.supabase.co/functions/v1/pey-webhook/${webhookToken}`,
    bank_account_mode: options?.bankAccountMode ?? 'REGISTERED_BANK_ACCOUNT',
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

  const authenticate = async (req: Request) => {
    const auth = req.headers.get('authorization');
    if (auth === 'Bearer valid-a') return { userId: MERCHANT_A, email: 'a@nemipay.test' };
    return null;
  };

  return {
    repo,
    pey,
    webhookToken,
    manageBankAccount: createManageBankAccountHandler({
      authenticate,
      repo,
      createPeyAdapter: () => pey,
      getEncryptionKey: () => TEST_ENCRYPTION_KEY,
    }),
    createCharge: createChargeHandler({
      authenticate,
      repo,
      createPeyAdapter: () => pey,
      getEncryptionKey: () => TEST_ENCRYPTION_KEY,
    }),
    webhook: createPeyWebhookHandler({
      repo,
      createPeyAdapter: () => pey,
      getEncryptionKey: () => TEST_ENCRYPTION_KEY,
    }),
  };
}

Deno.test('manage-bank-account rechaza CLABE con dígito verificador inválido', async () => {
  const { manageBankAccount } = await setup();

  const res = await manageBankAccount(
    new Request('http://localhost/manage-bank-account', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        clabe: '012180015826225714',
        legalName: 'María López García',
        entityType: 'PERSON',
      }),
    })
  );

  assertEquals(res.status, 400);
  assertEquals((await res.json()).code, 'INVALID_CLABE');
});

Deno.test('manage-bank-account registra CLABE en Pey y persiste PENDING', async () => {
  const { manageBankAccount, repo, pey } = await setup();

  const res = await manageBankAccount(
    new Request('http://localhost/manage-bank-account', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        clabe: VALID_TEST_CLABE,
        legalName: 'María López García',
        entityType: 'PERSON',
        taxId: 'logm900101abc',
        bankName: 'BBVA',
      }),
    })
  );

  assertEquals(res.status, 201);
  const body = await res.json();
  assertEquals(body.bankAccount.clabe, VALID_TEST_CLABE);
  assertEquals(body.bankAccount.codiStatus, 'PENDING');
  assertEquals(body.bankAccount.taxId, 'LOGM900101ABC');
  assertEquals(pey.registerBankCalls, 1);

  const saved = await repo.getMerchantBankAccount(MERCHANT_A);
  assertEquals(saved?.codi_status, 'PENDING');
  assertEquals(saved?.pey_bank_account_id, body.bankAccount.peyBankAccountId);
});

Deno.test('manage-bank-account GET ?sync=1 actualiza estatus desde Pey', async () => {
  const { manageBankAccount, pey } = await setup();

  const postRes = await manageBankAccount(
    new Request('http://localhost/manage-bank-account', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        clabe: VALID_TEST_CLABE,
        legalName: 'María López García',
        entityType: 'PERSON',
      }),
    })
  );
  const postBody = await postRes.json();
  const peyBankId = postBody.bankAccount.peyBankAccountId as string;

  pey.bankAccounts.set(peyBankId, {
    peyBankAccountId: peyBankId,
    codiStatus: 'ACTIVE',
    errorMessage: null,
  });

  const syncRes = await manageBankAccount(
    new Request('http://localhost/manage-bank-account?sync=1', {
      method: 'GET',
      headers: { Authorization: 'Bearer valid-a' },
    })
  );
  assertEquals(syncRes.status, 200);
  const syncBody = await syncRes.json();
  assertEquals(syncBody.bankAccount.codiStatus, 'ACTIVE');
  assertEquals(pey.getBankCalls, 1);
});

Deno.test('pey-webhook bank.account.updated activa la cuenta bancaria del comercio', async () => {
  const { manageBankAccount, webhook, pey, repo, webhookToken } = await setup();

  const postRes = await manageBankAccount(
    new Request('http://localhost/manage-bank-account', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        clabe: VALID_TEST_CLABE,
        legalName: 'Tacos Nemi SA de CV',
        entityType: 'BUSINESS',
      }),
    })
  );
  const { bankAccount } = await postRes.json();

  const payload = {
    type: 'bank.account.updated',
    bankAccountId: bankAccount.peyBankAccountId,
    clabe: VALID_TEST_CLABE,
    name: 'Tacos Nemi SA de CV',
    codiStatus: 'ACTIVE',
  };
  const rawBody = JSON.stringify(payload);
  const webhookId = `wh-${crypto.randomUUID()}`;
  const ts = Math.floor(Date.now() / 1000);
  const sig = await signStandardWebhook(pey.webhookSecret, webhookId, ts, rawBody);

  const whRes = await webhook(
    new Request(`http://localhost/pey-webhook/${webhookToken}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'webhook-id': webhookId,
        'webhook-timestamp': String(ts),
        'webhook-signature': sig,
      },
      body: rawBody,
    })
  );

  assertEquals(whRes.status, 200);
  const whBody = await whRes.json();
  assertEquals(whBody.bankAccountUpdated, true);

  const updated = await repo.getMerchantBankAccount(MERCHANT_A);
  assertEquals(updated?.codi_status, 'ACTIVE');
});

Deno.test('create-charge soporta API_KEY_DEFAULT sin CLABE dedicada y exige CLABE activa en REGISTERED_BANK_ACCOUNT', async () => {
  // 1. Modo API_KEY_DEFAULT cobra sin bankAccountId
  const defaultSetup = await setup({ bankAccountMode: 'API_KEY_DEFAULT' });
  const resDefault = await defaultSetup.createCharge(
    new Request('http://localhost/create-charge', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-a',
        'Content-Type': 'application/json',
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({ amountCents: 5000 }),
    })
  );
  assertEquals(resDefault.status, 201);
  assertEquals(defaultSetup.pey.createdQrInputs[0].bankAccountId, undefined);

  // 2. Modo REGISTERED_BANK_ACCOUNT exige CLABE y estatus ACTIVE
  const { createCharge, manageBankAccount, pey, repo } = await setup({
    bankAccountMode: 'REGISTERED_BANK_ACCOUNT',
  });

  const resMissing = await createCharge(
    new Request('http://localhost/create-charge', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-a',
        'Content-Type': 'application/json',
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({ amountCents: 5000 }),
    })
  );
  assertEquals(resMissing.status, 412);
  assertEquals((await resMissing.json()).code, 'BANK_ACCOUNT_NOT_CONFIGURED');

  const postRes = await manageBankAccount(
    new Request('http://localhost/manage-bank-account', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        clabe: VALID_TEST_CLABE,
        legalName: 'María López',
        entityType: 'PERSON',
      }),
    })
  );
  const { bankAccount } = await postRes.json();

  const resPending = await createCharge(
    new Request('http://localhost/create-charge', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-a',
        'Content-Type': 'application/json',
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({ amountCents: 5000 }),
    })
  );
  assertEquals(resPending.status, 412);
  assertEquals((await resPending.json()).code, 'BANK_ACCOUNT_NOT_ACTIVE');

  await repo.updateBankAccountStatusByPeyId({
    peyBankAccountId: bankAccount.peyBankAccountId,
    codiStatus: 'ACTIVE',
    merchantId: MERCHANT_A,
  });

  const resActive = await createCharge(
    new Request('http://localhost/create-charge', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-a',
        'Content-Type': 'application/json',
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({ amountCents: 5000 }),
    })
  );
  assertEquals(resActive.status, 201);
  assertEquals(pey.createdQrInputs.length, 1);
  assertEquals(pey.createdQrInputs[0].bankAccountId, bankAccount.peyBankAccountId);
});

Deno.test('create-charge rechaza con 412 cuando el comercio no ha configurado su API Key / asistente', async () => {
  const repo = new InMemoryEdgeRepository();
  const pey = new FakePeyAdapter();
  const createCharge = createChargeHandler({
    authenticate: async () => ({ userId: MERCHANT_A, email: 'a@nemipay.test' }),
    repo,
    createPeyAdapter: () => pey,
    getEncryptionKey: () => TEST_ENCRYPTION_KEY,
  });

  const res = await createCharge(
    new Request('http://localhost/create-charge', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-a',
        'Content-Type': 'application/json',
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({ amountCents: 5000 }),
    })
  );
  assertEquals(res.status, 412);
  assertEquals((await res.json()).code, 'PEY_API_KEY_REQUIRED');
});
