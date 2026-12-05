import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import {
  decryptSecret,
  encryptSecret,
  isValidWebhookToken,
  validateClabeChecksum,
} from '../_shared/crypto.ts';
import { FakePeyAdapter } from '../_shared/peyFake.ts';
import { createManagePeyConfigHandler } from '../manage-pey-config/index.ts';
import { InMemoryEdgeRepository } from './inMemoryRepo.ts';

const MERCHANT_A = '11111111-1111-1111-1111-111111111111';
const TEST_ENCRYPTION_KEY = 'test-master-encryption-key-32bytes';

function setup() {
  const repo = new InMemoryEdgeRepository();
  repo.merchantNames.set(MERCHANT_A, 'Tacos Nemi');
  const pey = new FakePeyAdapter();

  const handler = createManagePeyConfigHandler({
    authenticate: async (req) => {
      if (req.headers.get('authorization') === 'Bearer valid-a') {
        return { userId: MERCHANT_A, email: 'a@nemipay.test' };
      }
      return null;
    },
    repo,
    createPeyAdapter: () => pey,
    getWebhookBaseUrl: () => 'https://test-project.supabase.co',
    getEncryptionKey: () => TEST_ENCRYPTION_KEY,
  });

  return { repo, pey, handler };
}

Deno.test('crypto: AES-256-GCM cifra, descifra y rechaza ciphertext alterado', async () => {
  const secret = 'whsec_dGVzdC1zZWNyZXQtMzItYnl0ZXMtbG9uZy0xMjM0NTY=';
  const encrypted = await encryptSecret(secret, TEST_ENCRYPTION_KEY);
  assertEquals(encrypted.startsWith('v1:'), true);
  assertEquals(encrypted.includes(secret), false);

  const decrypted = await decryptSecret(encrypted, TEST_ENCRYPTION_KEY);
  assertEquals(decrypted, secret);

  await assertRejects(async () => {
    await decryptSecret(`${encrypted.slice(0, -2)}AA`, TEST_ENCRYPTION_KEY);
  });
});

Deno.test('validateClabeChecksum valida CLABE oficial Pey y rechaza dígito verificador incorrecto', () => {
  assertEquals(validateClabeChecksum('012180015826225713'), true);
  assertEquals(validateClabeChecksum('012180015826225714'), false);
  assertEquals(validateClabeChecksum('12345'), false);
});

Deno.test('manage-pey-config ejecuta el flujo completo de 6 pasos y rotación de webhook', async () => {
  const { repo, pey, handler } = setup();

  // Estado inicial (GET)
  const initialRes = await handler(
    new Request('http://localhost/manage-pey-config', {
      method: 'GET',
      headers: { Authorization: 'Bearer valid-a' },
    })
  );
  assertEquals(initialRes.status, 200);
  const initialDto = await initialRes.json();
  assertEquals(initialDto.connected, false);
  assertEquals(initialDto.onboardingStep, 1);
  assertEquals(initialDto.wizard.length, 6);
  assertEquals(initialDto.wizard[0].completed, false);

  // No permite guardar API Key antes de inicializar (Paso 2)
  const prematureRes = await handler(
    new Request('http://localhost/manage-pey-config', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update', peyApiKey: 'pey_live_1234567890' }),
    })
  );
  assertEquals(prematureRes.status, 412);
  assertEquals((await prematureRes.json()).code, 'PEY_NOT_INITIALIZED');

  // Paso 2: init genera webhookUrl única
  const initRes = await handler(
    new Request('http://localhost/manage-pey-config', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'init', merchantName: 'Taquería Nemi' }),
    })
  );
  assertEquals(initRes.status, 201);
  const initDto = await initRes.json();
  assertEquals(initDto.connected, true);
  assertEquals(initDto.merchantName, 'Taquería Nemi');
  assertEquals(initDto.onboardingStep, 2);
  const token = String(initDto.webhookUrl).split('/pey-webhook/')[1];
  assertEquals(isValidWebhookToken(token), true);

  // Paso 3: guardar API Key cifrada + modo API_KEY_DEFAULT
  const keyRes = await handler(
    new Request('http://localhost/manage-pey-config', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update',
        peyApiKey: 'pey_live_abcdef123456',
        bankAccountMode: 'API_KEY_DEFAULT',
      }),
    })
  );
  assertEquals(keyRes.status, 200);
  const keyDto = await keyRes.json();
  assertEquals(keyDto.peyApiKeyConfigured, true);
  assertEquals(keyDto.onboardingStep, 3);
  const storedSecrets = await repo.getMerchantPeySecrets(MERCHANT_A);
  assertEquals(storedSecrets?.pey_api_key_enc?.startsWith('v1:'), true);
  assertEquals(
    await decryptSecret(storedSecrets!.pey_api_key_enc!, TEST_ENCRYPTION_KEY),
    'pey_live_abcdef123456'
  );

  // Paso 4: guardar Webhook Secret whsec_...
  const whsecRes = await handler(
    new Request('http://localhost/manage-pey-config', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update',
        peyWebhookSecret: pey.webhookSecret,
      }),
    })
  );
  assertEquals(whsecRes.status, 200);
  const whsecDto = await whsecRes.json();
  assertEquals(whsecDto.peyWebhookSecretConfigured, true);
  assertEquals(whsecDto.onboardingStep, 4);

  // No permite activar Paso 6 antes de probar conexión en Paso 5
  const incompleteEnableRes = await handler(
    new Request('http://localhost/manage-pey-config', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update', codiEnabled: true }),
    })
  );
  assertEquals(incompleteEnableRes.status, 412);
  assertEquals((await incompleteEnableRes.json()).code, 'PEY_SETUP_INCOMPLETE');

  // Paso 5: probar conexión fallida y luego exitosa
  pey.connectivityOk = false;
  pey.connectivityMessage = 'Error al validar API Key en Pey (401): Unauthorized';
  const failTestRes = await handler(
    new Request('http://localhost/manage-pey-config', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'test' }),
    })
  );
  assertEquals(failTestRes.status, 200);
  const failTestDto = await failTestRes.json();
  assertEquals(failTestDto.peyConnectivityOk, false);
  assertEquals(failTestDto.readyForPayments, false);

  pey.connectivityOk = true;
  pey.connectivityMessage = 'Conexión verificada con Pey CoDi API.';
  const okTestRes = await handler(
    new Request('http://localhost/manage-pey-config', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'test' }),
    })
  );
  assertEquals(okTestRes.status, 200);
  const okTestDto = await okTestRes.json();
  assertEquals(okTestDto.peyConnectivityOk, true);
  assertEquals(okTestDto.readyForPayments, true);
  assertEquals(okTestDto.onboardingStep, 5);

  // Paso 6: activar cobros CoDi
  const enableRes = await handler(
    new Request('http://localhost/manage-pey-config', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update', codiEnabled: true }),
    })
  );
  assertEquals(enableRes.status, 200);
  const enableDto = await enableRes.json();
  assertEquals(enableDto.codiEnabled, true);
  assertEquals(enableDto.onboardingStep, 6);
  assertEquals(enableDto.wizard.every((w: { completed: boolean }) => w.completed), true);

  // Rotar URL de webhook genera un token distinto
  const rotateRes = await handler(
    new Request('http://localhost/manage-pey-config', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'rotate_webhook' }),
    })
  );
  assertEquals(rotateRes.status, 200);
  const rotateDto = await rotateRes.json();
  assertEquals(rotateDto.webhookUrl !== initDto.webhookUrl, true);
});
