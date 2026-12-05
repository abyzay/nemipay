const WEBHOOK_TOKEN_REGEX = /^wh_[A-Za-z0-9_-]{24,80}$/;
const CLABE_REGEX = /^\d{18}$/;
const CLABE_WEIGHTS = [3, 7, 1] as const;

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

async function importAesKey(masterKeyRaw?: string): Promise<CryptoKey> {
  const raw = (masterKeyRaw ?? Deno.env.get('PEY_CREDENTIALS_ENCRYPTION_KEY') ?? '').trim();
  if (raw.length < 16) {
    throw new Error(
      'Falta PEY_CREDENTIALS_ENCRYPTION_KEY válida (mínimo 16 caracteres) en los secretos de Supabase.'
    );
  }

  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return await crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptSecret(plaintext: string, masterKeyRaw?: string): Promise<string> {
  const trimmed = plaintext.trim();
  if (!trimmed) {
    throw new Error('No se puede cifrar un secreto vacío.');
  }

  const key = await importAesKey(masterKeyRaw);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);

  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(trimmed)
  );

  return `v1:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(encrypted))}`;
}

export async function decryptSecret(ciphertext: string, masterKeyRaw?: string): Promise<string> {
  const parts = ciphertext.trim().split(':');
  if (parts.length !== 3 || parts[0] !== 'v1' || !parts[1] || !parts[2]) {
    throw new Error('Formato de secreto cifrado inválido.');
  }

  const iv = base64ToBytes(parts[1]);
  const encrypted = base64ToBytes(parts[2]);
  if (iv.length !== 12 || encrypted.length === 0) {
    throw new Error('Datos de secreto cifrado inválidos.');
  }

  const key = await importAesKey(masterKeyRaw);
  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, encrypted);
  return new TextDecoder().decode(decrypted);
}
