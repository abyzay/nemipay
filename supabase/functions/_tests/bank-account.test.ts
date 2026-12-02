import { assertEquals } from 'jsr:@std/assert@1';
import { signStandardWebhook } from '../_shared/pey.ts';
import { FakePeyAdapter } from '../_shared/peyFake.ts';
import { createChargeHandler } from '../create-charge/index.ts';
import { createManageBankAccountHandler } from '../manage-bank-account/index.ts';
import { createPeyWebhookHandler } from '../pey-webhook/index.ts';
import { InMemoryEdgeRepository } from './inMemoryRepo.ts';

const MERCHANT_A = '11111111-1111-1111-1111-111111111111';

function setup() {
  const repo = new InMemoryEdgeRepository();
  const pey = new FakePeyAdapter();
  const authenticate = async (req: Request) => {
    const auth = req.headers.get('authorization');
    if (auth === 'Bearer valid-a') return { userId: MERCHANT_A, email: 'a@nemipay.test' };
    return null;
  };

  return {
    repo,
    pey,
    manageBankAccount: createManageBankAccountHandler({ authenticate, repo, pey }),
    createCharge: createChargeHandler({ authenticate, repo, pey }),
    webhook: createPeyWebhookHandler({ repo, pey }),
  };
}

Deno.test('manage-bank-account registra CLABE en Pey y persiste PENDING', async () => {
  const { manageBankAccount, repo, pey } = setup();

  const res = await manageBankAccount(
    new Request('http://localhost/manage-bank-account', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        clabe: '012180015544332211',
        legalName: 'María López García',
        entityType: 'PERSON',
        taxId: 'logm900101abc',
        bankName: 'BBVA',
      }),
    })
  );

  assertEquals(res.status, 201);
  const body = await res.json();
  assertEquals(body.bankAccount.clabe, '012180015544332211');
  assertEquals(body.bankAccount.codiStatus, 'PENDING');
  assertEquals(body.bankAccount.taxId, 'LOGM900101ABC');
  assertEquals(pey.registerBankCalls, 1);

  const saved = await repo.getMerchantBankAccount(MERCHANT_A);
  assertEquals(saved?.codi_status, 'PENDING');
  assertEquals(saved?.pey_bank_account_id, body.bankAccount.peyBankAccountId);
});

Deno.test('manage-bank-account GET ?sync=1 actualiza estatus desde Pey', async () => {
  const { manageBankAccount, pey } = setup();

  const postRes = await manageBankAccount(
    new Request('http://localhost/manage-bank-account', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        clabe: '012180015544332211',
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
  const { manageBankAccount, webhook, pey, repo } = setup();

  const postRes = await manageBankAccount(
    new Request('http://localhost/manage-bank-account', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        clabe: '012180015544332211',
        legalName: 'Tacos Nemi SA de CV',
        entityType: 'BUSINESS',
      }),
    })
  );
  const { bankAccount } = await postRes.json();

  const payload = {
    type: 'bank.account.updated',
    bankAccountId: bankAccount.peyBankAccountId,
    clabe: '012180015544332211',
    name: 'Tacos Nemi SA de CV',
    codiStatus: 'ACTIVE',
  };
  const rawBody = JSON.stringify(payload);
  const webhookId = `wh-${crypto.randomUUID()}`;
  const ts = Math.floor(Date.now() / 1000);
  const sig = await signStandardWebhook(pey.webhookSecret, webhookId, ts, rawBody);

  const whRes = await webhook(
    new Request('http://localhost/pey-webhook', {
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

Deno.test('create-charge exige cuenta CLABE activa y envía bankAccountId a Pey', async () => {
  const { createCharge, manageBankAccount, pey, repo } = setup();

  // 1. Sin cuenta CLABE -> 412 BANK_ACCOUNT_NOT_CONFIGURED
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
  const missingBody = await resMissing.json();
  assertEquals(missingBody.code, 'BANK_ACCOUNT_NOT_CONFIGURED');

  // 2. Cuenta PENDING -> 412 BANK_ACCOUNT_NOT_ACTIVE
  const postRes = await manageBankAccount(
    new Request('http://localhost/manage-bank-account', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        clabe: '012180015544332211',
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
  const pendingBody = await resPending.json();
  assertEquals(pendingBody.code, 'BANK_ACCOUNT_NOT_ACTIVE');

  // 3. Cuenta ACTIVE -> 201 y pasa bankAccountId a Pey
  await repo.updateBankAccountStatusByPeyId({
    peyBankAccountId: bankAccount.peyBankAccountId,
    codiStatus: 'ACTIVE',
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
