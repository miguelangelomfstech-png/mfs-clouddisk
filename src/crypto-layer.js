'use strict';

const crypto = require('crypto');

const MAGIC = 'MFS_VAULT_V1:';
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };

/**
 * Criptografia opcional por arquivo (AES-256-GCM) derivada da senha do usuário.
 */
function deriveKey(password, saltBuffer) {
  if (!password || String(password).length < 4) {
    throw new Error('A senha de criptografia deve ter pelo menos 4 caracteres.');
  }
  return crypto.scryptSync(String(password), saltBuffer, 32, SCRYPT_PARAMS);
}

function createVaultRecord(password) {
  const salt = crypto.randomBytes(16);
  const key = deriveKey(password, salt);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const token = MAGIC + crypto.randomBytes(16).toString('hex');
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    key,
    vault: {
      v: 1,
      salt: salt.toString('base64'),
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      check: encrypted.toString('base64'),
    },
  };
}

function unlockVault(vault, password) {
  if (!vault || !vault.salt || !vault.iv || !vault.tag || !vault.check) {
    throw new Error('Cofre de criptografia inválido ou incompleto.');
  }
  const key = deriveKey(password, Buffer.from(vault.salt, 'base64'));
  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(vault.iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(vault.tag, 'base64'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(vault.check, 'base64')),
      decipher.final(),
    ]).toString('utf8');
    if (!plain.startsWith(MAGIC)) {
      throw new Error('Verificação inválida');
    }
    return key;
  } catch {
    throw new Error('Senha de criptografia incorreta.');
  }
}

function encryptBuffer(key, plainBuffer) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plainBuffer), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    data: ciphertext,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
  };
}

function decryptBuffer(key, cipherBuffer, ivBase64, tagBase64) {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivBase64, 'base64')
  );
  decipher.setAuthTag(Buffer.from(tagBase64, 'base64'));
  return Buffer.concat([decipher.update(cipherBuffer), decipher.final()]);
}

function randomRemoteName() {
  return 'mfs-' + crypto.randomBytes(12).toString('hex') + '.bin';
}

module.exports = {
  deriveKey,
  createVaultRecord,
  unlockVault,
  encryptBuffer,
  decryptBuffer,
  randomRemoteName,
};
