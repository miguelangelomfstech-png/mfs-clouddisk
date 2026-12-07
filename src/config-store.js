'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SECRET_FIELDS = ['apiHash', 'session', 'encryptionKey'];

/**
 * Gerencia configuração persistente com cifragem de segredos via DPAPI (Electron safeStorage)
 * e fallback local AES-256-GCM, mantendo cópia de segurança e registro rotativo em arquivo.
 */
class ConfigStore {
  constructor({ dataDir, safeStorage = null, appVersion = '1.0.0', isPackaged = false }) {
    this.dataDir = dataDir;
    this.safeStorage = safeStorage;
    this.appVersion = appVersion;
    this.isPackaged = isPackaged;
    fs.mkdirSync(dataDir, { recursive: true });
    this.configPath = path.join(dataDir, 'config.json');
    this.bakPath = this.configPath + '.bak';
    this.logPath = path.join(dataDir, 'registro.log');
    this._unreadableSecrets = {};
  }

  log(line) {
    try {
      const st = fs.statSync(this.logPath);
      if (st.size > 1024 * 1024) {
        try { fs.unlinkSync(this.logPath + '.1'); } catch {}
        fs.renameSync(this.logPath, this.logPath + '.1');
      }
    } catch {}
    try {
      fs.appendFileSync(this.logPath, line + '\r\n', 'utf8');
    } catch {}
  }

  _canUseDpapi() {
    return !!(this.safeStorage && typeof this.safeStorage.isEncryptionAvailable === 'function' && this.safeStorage.isEncryptionAvailable());
  }

  _localKey() {
    const keyPath = path.join(this.dataDir, 'chave-local.bin');
    try {
      const existing = fs.readFileSync(keyPath);
      if (existing.length === 32) return existing;
    } catch {}
    const fresh = crypto.randomBytes(32);
    fs.writeFileSync(keyPath, fresh);
    return fresh;
  }

  _encryptSecret(plainText) {
    if (this._canUseDpapi()) {
      return this.safeStorage.encryptString(plainText).toString('base64');
    }
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this._localKey(), iv);
    const body = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
    return 'l1:' + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
  }

  _decryptSecret(encoded) {
    if (encoded.startsWith('l1:')) {
      const buf = Buffer.from(encoded.slice(3), 'base64');
      const iv = buf.subarray(0, 12);
      const tag = buf.subarray(12, 28);
      const data = buf.subarray(28);
      const decipher = crypto.createDecipheriv('aes-256-gcm', this._localKey(), iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    }
    if (!this._canUseDpapi()) {
      throw new Error('safeStorage indisponível para decifrar segredo DPAPI');
    }
    return this.safeStorage.decryptString(Buffer.from(encoded, 'base64'));
  }

  _readRawConfig() {
    for (const file of [this.configPath, this.bakPath]) {
      try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (file === this.bakPath) {
          this.log('config.json corrompido ou ausente: recuperado da cópia de segurança.');
        }
        return parsed;
      } catch (err) {
        if (err.code !== 'ENOENT') {
          this.log(`Falha ao ler ${path.basename(file)}: ${err.message}`);
        }
      }
    }
    return {};
  }

  load() {
    const raw = this._readRawConfig();
    const cfg = { ...raw };
    this.log(`--- Iniciando MFS CloudDisk v${this.appVersion} (${this.isPackaged ? 'instalado' : 'dev'}) dados=${this.dataDir} dpapi=${this._canUseDpapi()}`);

    for (const key of SECRET_FIELDS) {
      const encKey = key + 'Enc';
      if (raw[encKey]) {
        try {
          cfg[key] = this._decryptSecret(raw[encKey]);
        } catch (err) {
          cfg[key] = '';
          this._unreadableSecrets[key] = raw[encKey];
          this.log(`Aviso: segredo ${key} preservado sem decifrar (${err.message})`);
        }
        delete cfg[encKey];
      }
    }
    return cfg;
  }

  save(cfg) {
    const out = { ...cfg };
    for (const key of SECRET_FIELDS) {
      if (out[key]) {
        out[key + 'Enc'] = this._encryptSecret(String(out[key]));
        delete this._unreadableSecrets[key];
      } else if (this._unreadableSecrets[key]) {
        // Preserva segredo cifrado caso o DPAPI tenha falhado temporariamente
        out[key + 'Enc'] = this._unreadableSecrets[key];
      }
      delete out[key];
    }

    const serialized = JSON.stringify(out, null, 2);
    const tmpPath = this.configPath + '.tmp';
    fs.writeFileSync(tmpPath, serialized, 'utf8');
    fs.renameSync(tmpPath, this.configPath);
    try {
      fs.writeFileSync(this.bakPath, serialized, 'utf8');
    } catch {}
  }
}

module.exports = { ConfigStore, SECRET_FIELDS };
