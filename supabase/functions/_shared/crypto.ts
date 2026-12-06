const WEBHOOK_TOKEN_REGEX = /^wh_[A-Za-z0-9_-]{24,80}$/;
const CLABE_REGEX = /^\d{18}$/;
const CLABE_WEIGHTS = [3, 7, 1] as const;
const V2_HKDF_SALT = new TextEncoder().encode('nemipay-pey-secrets-v2');
const V2_HKDF_INFO = new TextEncoder().encode('aes-256-gcm');

export type SecretPurpose = 'api_key' | 'webhook_secret';

export interface SecretContext {
  merchantId: string;
  purpose: SecretPurpose;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function generateWebhookToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return `wh_${bytesToBase64Url(bytes)}`;
}

export function isValidWebhookToken(token: string): boolean {
  return WEBHOOK_TOKEN_REGEX.test(token.trim());
}

export function validateClabeChecksum(clabe: string): boolean {
  if (!CLABE_REGEX.test(clabe)) {
    return false;
  }

  let total = 0;
  for (let idx = 0; idx < 17; idx += 1) {
    const digit = Number.parseInt(clabe[idx], 10);
    const weight = CLABE_WEIGHTS[idx % 3];
    total += (digit * weight) % 10;
  }

  const expectedCheckDigit = (10 - (total % 10)) % 10;
  return Number.parseInt(clabe[17], 10) === expectedCheckDigit;
}

function resolveRawMasterKey(masterKeyRaw?: string): string {
  const raw = (masterKeyRaw ?? Deno.env.get('PEY_CREDENTIALS_ENCRYPTION_KEY') ?? '').trim();
  if (raw.length < 16) {
    throw new Error(
      'Falta PEY_CREDENTIALS_ENCRYPTION_KEY válida (mínimo 16 caracteres) en los secretos de Supabase.'
    );
  }
  return raw;
}

async function importAesKeyV1(masterKeyRaw?: string): Promise<CryptoKey> {
  const raw = resolveRawMasterKey(masterKeyRaw);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return await crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, [
    'decrypt',
  ]);
}

async function importAesKeyV2(masterKeyRaw?: string): Promise<CryptoKey> {
  const raw = resolveRawMasterKey(masterKeyRaw);
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(raw),
    'HKDF',
    false,
    ['deriveKey']
  );
  return await crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: V2_HKDF_SALT,
      info: V2_HKDF_INFO,
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

function buildSecretAad(context?: SecretContext): Uint8Array<ArrayBuffer> {
  const label = context ? `${context.merchantId}:${context.purpose}` : 'global';
  const encoded = new TextEncoder().encode(label);
  const copy = new ArrayBuffer(encoded.byteLength);
  new Uint8Array(copy).set(encoded);
  return new Uint8Array(copy);
}

export async function encryptSecret(
  plaintext: string,
  masterKeyRaw?: string,
  context?: SecretContext
): Promise<string> {
  const trimmed = plaintext.trim();
  if (!trimmed) {
    throw new Error('No se puede cifrar un secreto vacío.');
  }

  const key = await importAesKeyV2(masterKeyRaw);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const additionalData = buildSecretAad(context);

  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData },
    key,
    new TextEncoder().encode(trimmed)
  );

  return `v2:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(encrypted))}`;
}

export async function decryptSecret(
  ciphertext: string,
  masterKeyRaw?: string,
  context?: SecretContext
): Promise<string> {
  const parts = ciphertext.trim().split(':');
  const version = parts[0];
  if (parts.length !== 3 || (version !== 'v1' && version !== 'v2') || !parts[1] || !parts[2]) {
    throw new Error('Formato de secreto cifrado inválido.');
  }

  const iv = base64ToBytes(parts[1]);
  const encrypted = base64ToBytes(parts[2]);
  if (iv.length !== 12 || encrypted.length === 0) {
    throw new Error('Datos de secreto cifrado inválidos.');
  }

  if (version === 'v2') {
    const key = await importAesKeyV2(masterKeyRaw);
    const additionalData = buildSecretAad(context);
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData },
      key,
      encrypted
    );
    return new TextDecoder().decode(decrypted);
  }

  const legacyKey = await importAesKeyV1(masterKeyRaw);
  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, legacyKey, encrypted);
  return new TextDecoder().decode(decrypted);
}
