import crypto from 'node:crypto';

const MAGIC = Buffer.from('AURA', 'ascii');
const VERSION = 1;
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

export function deriveMasterKey(passphrase: string, salt: Buffer): Buffer {
  return crypto.scryptSync(passphrase, salt, 32, {
    N: 16384,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  });
}

export function deriveSubkey(masterKey: Buffer, info: string): Buffer {
  const derived = crypto.hkdfSync(
    'sha256',
    masterKey,
    Buffer.alloc(0),
    Buffer.from(`aura:${info}`, 'utf8'),
    32
  );
  return Buffer.from(derived);
}

export function encryptBuffer(plain: Buffer, key: Buffer): Buffer {
  if (key.length !== 32) {
    throw new Error('Encryption key must be 32 bytes');
  }
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC, Buffer.from([VERSION]), iv, tag, encrypted]);
}

export function decryptBuffer(packed: Buffer, key: Buffer): Buffer {
  if (key.length !== 32) {
    throw new Error('Decryption key must be 32 bytes');
  }
  const headerLength = MAGIC.length + 1 + IV_LENGTH + TAG_LENGTH;
  if (packed.length < headerLength) {
    throw new Error('Corrupted encrypted payload (too short)');
  }
  const magic = packed.subarray(0, MAGIC.length);
  if (!magic.equals(MAGIC)) {
    throw new Error('Invalid encrypted payload magic header');
  }
  const version = packed[MAGIC.length];
  if (version !== VERSION) {
    throw new Error(`Unsupported encrypted payload version: ${version}`);
  }
  const ivStart = MAGIC.length + 1;
  const tagStart = ivStart + IV_LENGTH;
  const dataStart = tagStart + TAG_LENGTH;

  const iv = packed.subarray(ivStart, tagStart);
  const tag = packed.subarray(tagStart, dataStart);
  const ciphertext = packed.subarray(dataStart);

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function encryptText(plain: string, key: Buffer): string {
  return encryptBuffer(Buffer.from(plain, 'utf8'), key).toString('base64');
}

export function decryptText(encoded: string, key: Buffer): string {
  return decryptBuffer(Buffer.from(encoded, 'base64'), key).toString('utf8');
}

export function generateTokenHex(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}
