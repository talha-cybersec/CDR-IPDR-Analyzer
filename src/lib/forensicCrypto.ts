export interface EncryptedVaultEnvelope {
  format: 'CDR_IPDR_VAULT_V1';
  alg: 'AES-256-GCM';
  kdf: 'PBKDF2-SHA256';
  iterations: 120000;
  exportedAt: string;
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export function arrayBufferToBase64(buf: ArrayBuffer): string {
  return toBase64(new Uint8Array(buf));
}

export function base64ToUint8Array(b64: string): Uint8Array {
  return fromBase64(b64);
}

export async function sha256Hex(input: string | ArrayBuffer): Promise<string> {
  const data: BufferSource =
    typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const hashBuf = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(hashBuf);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptVaultPackage(payload: unknown, password: string): Promise<string> {
  if (!password || password.length < 6) {
    throw new Error('Vault password must be at least 6 characters.');
  }
  const serializedPayload = JSON.stringify(payload);
  const payloadSha256 = await sha256Hex(serializedPayload);
  const innerJson = JSON.stringify({ payload, payloadSha256 });

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const iterations = 120000;
  const key = await deriveAesKey(password, salt, iterations);

  const encryptedBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    new TextEncoder().encode(innerJson)
  );

  const envelope: EncryptedVaultEnvelope = {
    format: 'CDR_IPDR_VAULT_V1',
    alg: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations,
    exportedAt: new Date().toISOString(),
    saltB64: toBase64(salt),
    ivB64: toBase64(iv),
    ciphertextB64: toBase64(new Uint8Array(encryptedBuf)),
  };

  return JSON.stringify(envelope, null, 2);
}

export async function decryptVaultPackage<T>(
  vaultJson: string,
  password: string
): Promise<{ payload: T; payloadSha256: string }> {
  let envelope: EncryptedVaultEnvelope;
  try {
    envelope = JSON.parse(vaultJson) as EncryptedVaultEnvelope;
  } catch {
    throw new Error('Invalid vault file: not valid JSON.');
  }

  if (envelope?.format !== 'CDR_IPDR_VAULT_V1' || !envelope.saltB64 || !envelope.ivB64 || !envelope.ciphertextB64) {
    throw new Error('Unsupported or corrupted vault file format.');
  }

  const salt = fromBase64(envelope.saltB64);
  const iv = fromBase64(envelope.ivB64);
  const ciphertext = fromBase64(envelope.ciphertextB64);
  const key = await deriveAesKey(password, salt, envelope.iterations || 120000);

  let plaintextBuf: ArrayBuffer;
  try {
    plaintextBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(ciphertext)
    );
  } catch {
    throw new Error('Decryption failed: incorrect password or tampered vault file.');
  }

  const innerText = new TextDecoder().decode(plaintextBuf);
  const parsed = JSON.parse(innerText) as { payload: T; payloadSha256: string };
  const verifiedHash = await sha256Hex(JSON.stringify(parsed.payload));
  if (verifiedHash !== parsed.payloadSha256) {
    throw new Error('Vault integrity mismatch: payload SHA-256 verification failed.');
  }

  return parsed;
}

async function importHmacKey(secretKey: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secretKey),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function signAuditCheckpoint(
  payload: object,
  secretKey: string
): Promise<string> {
  if (!secretKey || secretKey.length < 4) {
    throw new Error('Checkpoint signing key must be at least 4 characters.');
  }
  const key = await importHmacKey(secretKey);
  const sig = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(JSON.stringify(payload))
  );
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifyAuditCheckpointSignature(
  payload: object,
  signatureHex: string,
  secretKey: string
): Promise<boolean> {
  if (!secretKey || !/^[0-9a-f]+$/i.test(signatureHex) || signatureHex.length % 2 !== 0) {
    return false;
  }
  const sigBytes = new Uint8Array(signatureHex.length / 2);
  for (let i = 0; i < sigBytes.length; i++) {
    sigBytes[i] = parseInt(signatureHex.slice(i * 2, i * 2 + 2), 16);
  }
  const key = await importHmacKey(secretKey);
  return crypto.subtle.verify(
    'HMAC',
    key,
    toArrayBuffer(sigBytes),
    new TextEncoder().encode(JSON.stringify(payload))
  );
}
