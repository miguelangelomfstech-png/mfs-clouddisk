'use strict';

const fs = require('fs');
const path = require('path');
const bigInt = require('big-integer');
const QRCode = require('qrcode');
const { TelegramClient, Api } = require('telegram');
const { StringSession } = require('telegram/sessions');
const { CustomFile } = require('telegram/client/uploads');
const { computeCheck } = require('telegram/Password');
const { encryptBuffer, decryptBuffer, randomRemoteName } = require('./crypto-layer');

const ROOT_CHANNEL_TITLE = 'MFS CloudDisk';
const INDEX_TAG = '#MFS_CLOUDDISK_INDEX';
const INDEX_FILE_NAME = 'mfs-clouddisk-index.json';
const CHUNK_LIMIT_BYTES = 1900 * 1024 * 1024; // ~1.9 GB por parte (abaixo do limite de 2 GB)
const ALIGN_SIZE = 4096;

function normalizePhone(raw) {
  const trimmed = String(raw || '').trim();
  const hasPlus = trimmed.startsWith('+') || trimmed.startsWith('00');
  let digits = trimmed.replace(/[^0-9]/g, '');
  if (trimmed.startsWith('00')) digits = digits.slice(2);
  if (!hasPlus) {
    digits = digits.replace(/^0+/, '');
    if (digits.length === 10 || digits.length === 11) digits = '55' + digits;
  }
  if (digits.startsWith('55')) {
    digits = '55' + digits.slice(2).replace(/^0+/, '');
    const rest = digits.slice(2);
    if (rest.length !== 10 && rest.length !== 11) {
      throw new Error('Número incompleto. Informe DDD e número, ex.: +55 11 99999-9999.');
    }
  }
  if (digits.length < 8) {
    throw new Error('Número de telefone inválido. Informe com código do país e DDD.');
  }
  return '+' + digits;
}

class PreviewCache {
  constructor(dir, maxMB = 1024) {
    this.dir = dir;
    this.maxBytes = Math.max(0, Number(maxMB) || 0) * 1024 * 1024;
    if (this.dir && this.maxBytes > 0) {
      fs.mkdirSync(this.dir, { recursive: true });
    }
  }

  setLimitMB(mb) {
    this.maxBytes = Math.max(0, Number(mb) || 0) * 1024 * 1024;
    if (this.maxBytes === 0) {
      this.clear();
    } else if (this.dir) {
      fs.mkdirSync(this.dir, { recursive: true });
      this._evict();
    }
  }

  _keyPath(key) {
    const safe = String(key).replace(/[^a-zA-Z0-9._-]/g, '_');
    return path.join(this.dir, safe);
  }

  get(key) {
    if (!this.dir || this.maxBytes <= 0) return null;
    const p = this._keyPath(key);
    try {
      const buf = fs.readFileSync(p);
      const now = new Date();
      fs.utimesSync(p, now, now);
      return buf;
    } catch {
      return null;
    }
  }

  put(key, buf) {
    if (!this.dir || this.maxBytes <= 0 || !buf || buf.length > this.maxBytes) return;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(this._keyPath(key), buf);
      this._evict();
    } catch {}
  }

  _evict() {
    if (!this.dir || !fs.existsSync(this.dir)) return;
    try {
      const entries = fs.readdirSync(this.dir).map((name) => {
        const full = path.join(this.dir, name);
        const st = fs.statSync(full);
        return { full, size: st.size, mtime: st.mtimeMs };
      });
      let total = entries.reduce((acc, e) => acc + e.size, 0);
      if (total <= this.maxBytes) return;
      entries.sort((a, b) => a.mtime - b.mtime);
      for (const item of entries) {
        if (total <= this.maxBytes) break;
        try {
          fs.unlinkSync(item.full);
          total -= item.size;
        } catch {}
      }
    } catch {}
  }

  clear() {
    if (!this.dir || !fs.existsSync(this.dir)) return;
    try {
      for (const name of fs.readdirSync(this.dir)) {
        try { fs.unlinkSync(path.join(this.dir, name)); } catch {}
      }
    } catch {}
  }

  info() {
    if (!this.dir || !fs.existsSync(this.dir)) return { files: 0, bytes: 0 };
    try {
      let bytes = 0;
      const list = fs.readdirSync(this.dir);
      for (const name of list) {
        try { bytes += fs.statSync(path.join(this.dir, name)).size; } catch {}
      }
      return { files: list.length, bytes };
    } catch {
      return { files: 0, bytes: 0 };
    }
  }
}

class TelegramStorage {
  constructor({ apiId, apiHash, session = '', cacheDir = null, cachePreviasMB = 1024, log = () => {} }) {
    this.apiId = Number(apiId);
    this.apiHash = String(apiHash || '');
    this.session = new StringSession(session || '');
    this.log = log;
    this.client = null;
    this.rootChannel = null;
    this._qrCancelled = false;
    this._phoneCodeHash = null;
    this._phoneNumber = null;
    this._entityCache = new Map();
    this.previewCache = new PreviewCache(cacheDir, cachePreviasMB);
  }

  async connect() {
    if (this.client && this.client.connected) return this.client;
    this.client = new TelegramClient(this.session, this.apiId, this.apiHash, {
      connectionRetries: 5,
      useWSS: false,
      deviceModel: 'MFS CloudDisk Desktop',
      systemVersion: 'Windows 11',
      appVersion: '1.0.0',
    });
    this.client.setLogLevel('none');
    await this.client.connect();
    return this.client;
  }

  async disconnect() {
    this._qrCancelled = true;
    if (this.client) {
      try { await this.client.disconnect(); } catch {}
      this.client = null;
    }
  }

  sessionString() {
    return this.client ? this.client.session.save() : '';
  }

  async getMe() {
    await this.connect();
    const me = await this.client.getMe();
    return {
      id: String(me.id),
      firstName: me.firstName || '',
      lastName: me.lastName || '',
      username: me.username || '',
      phone: me.phone || '',
    };
  }

  async isAuthorized() {
    await this.connect();
    return this.client.isUserAuthorized();
  }

  cancelQr() {
    this._qrCancelled = true;
  }

  async startQrLogin({ onQr, onNeedPassword }) {
    await this.connect();
    this._qrCancelled = false;

    while (!this._qrCancelled) {
      let res = await this.client.invoke(
        new Api.auth.ExportLoginToken({
          apiId: this.apiId,
          apiHash: this.apiHash,
          exceptIds: [],
        })
      );

      if (res instanceof Api.auth.LoginTokenMigrateTo) {
        await this.client._switchDC(res.dcId);
        res = await this.client.invoke(
          new Api.auth.ImportLoginToken({ token: res.token })
        );
      }

      if (res instanceof Api.auth.LoginTokenSuccess) {
        return this.getMe();
      }

      if (res instanceof Api.auth.LoginToken) {
        const url = 'tg://login?token=' + res.token.toString('base64url');
        const dataUrl = await QRCode.toDataURL(url, { width: 240, margin: 2 });
        if (onQr) onQr(dataUrl);

        const expiresMs = Math.max(15000, (res.expires * 1000) - Date.now());
        const deadline = Math.min(Date.now() + expiresMs, Date.now() + 28000);

        while (!this._qrCancelled && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 2000));
          if (this._qrCancelled) break;
          try {
            let check = await this.client.invoke(
              new Api.auth.ExportLoginToken({
                apiId: this.apiId,
                apiHash: this.apiHash,
                exceptIds: [],
              })
            );
            if (check instanceof Api.auth.LoginTokenMigrateTo) {
              await this.client._switchDC(check.dcId);
              check = await this.client.invoke(
                new Api.auth.ImportLoginToken({ token: check.token })
              );
            }
            if (check instanceof Api.auth.LoginTokenSuccess) {
              return this.getMe();
            }
          } catch (err) {
            const msg = err.errorMessage || err.message || '';
            if (msg.includes('SESSION_PASSWORD_NEEDED')) {
              if (onNeedPassword) onNeedPassword();
              return null;
            }
            throw err;
          }
        }
      }
    }
    return null;
  }

  async sendPhoneCode(rawPhone) {
    await this.connect();
    const phone = normalizePhone(rawPhone);
    const res = await this.client.invoke(
      new Api.auth.SendCode({
        phoneNumber: phone,
        apiId: this.apiId,
        apiHash: this.apiHash,
        settings: new Api.CodeSettings({}),
      })
    );
    this._phoneNumber = phone;
    this._phoneCodeHash = res.phoneCodeHash;
    return phone;
  }

  async submitPhoneCode(code) {
    if (!this._phoneNumber || !this._phoneCodeHash) {
      throw new Error('Solicite o código primeiro.');
    }
    try {
      await this.client.invoke(
        new Api.auth.SignIn({
          phoneNumber: this._phoneNumber,
          phoneCodeHash: this._phoneCodeHash,
          phoneCode: String(code || '').trim(),
        })
      );
      return { needPassword: false, user: await this.getMe() };
    } catch (err) {
      const msg = err.errorMessage || err.message || '';
      if (msg.includes('SESSION_PASSWORD_NEEDED')) {
        return { needPassword: true, user: null };
      }
      throw err;
    }
  }

  async submit2FAPassword(password) {
    await this.connect();
    const pwdInfo = await this.client.invoke(new Api.account.GetPassword());
    const srp = await computeCheck(pwdInfo, String(password || ''));
    await this.client.invoke(new Api.auth.CheckPassword({ password: srp }));
    return this.getMe();
  }

  async ensureRootChannel(savedChannel = null) {
    await this.connect();
    if (savedChannel && savedChannel.id && savedChannel.hash) {
      try {
        const peer = new Api.InputPeerChannel({
          channelId: bigInt(savedChannel.id),
          accessHash: bigInt(savedChannel.hash),
        });
        const ent = await this.client.getEntity(peer);
        this.rootChannel = {
          id: String(ent.id),
          hash: String(ent.accessHash || savedChannel.hash),
          title: ent.title || savedChannel.title || ROOT_CHANNEL_TITLE,
          peer,
        };
        this._entityCache.set(this.rootChannel.id, peer);
        return this.rootChannel;
      } catch {}
    }

    const dialogs = await this.client.getDialogs({ limit: 200 });
    for (const d of dialogs) {
      const e = d.entity;
      if (e && e.className === 'Channel' && e.title === ROOT_CHANNEL_TITLE && e.creator) {
        const peer = new Api.InputPeerChannel({
          channelId: bigInt(e.id),
          accessHash: bigInt(e.accessHash),
        });
        this.rootChannel = { id: String(e.id), hash: String(e.accessHash), title: e.title, peer };
        this._entityCache.set(this.rootChannel.id, peer);
        return this.rootChannel;
      }
    }

    const created = await this.createPrivateChannel(ROOT_CHANNEL_TITLE, 'Armazenamento privado do MFS CloudDisk');
    this.rootChannel = created;
    return created;
  }

  async createPrivateChannel(title, about = 'Canal privado sincronizado com MFS CloudDisk') {
    await this.connect();
    const res = await this.client.invoke(
      new Api.channels.CreateChannel({
        title: String(title).slice(0, 128),
        about,
        broadcast: true,
      })
    );
    const ch = (res.chats || [])[0];
    const peer = new Api.InputPeerChannel({
      channelId: bigInt(ch.id),
      accessHash: bigInt(ch.accessHash),
    });
    const info = { id: String(ch.id), hash: String(ch.accessHash), title: ch.title, peer };
    this._entityCache.set(info.id, peer);
    return info;
  }

  async renameChannel(channelInfo, newTitle) {
    await this.connect();
    const peer = await this._resolvePeer(channelInfo);
    await this.client.invoke(
      new Api.channels.EditTitle({
        channel: peer,
        title: String(newTitle).slice(0, 128),
      })
    );
  }

  async _resolvePeer(channelInfo) {
    if (!channelInfo) {
      if (!this.rootChannel) await this.ensureRootChannel();
      return this.rootChannel.peer;
    }
    if (channelInfo.peer) return channelInfo.peer;
    const id = String(channelInfo.id || channelInfo);
    if (this._entityCache.has(id)) return this._entityCache.get(id);
    if (channelInfo.hash) {
      const peer = new Api.InputPeerChannel({
        channelId: bigInt(id),
        accessHash: bigInt(channelInfo.hash),
      });
      this._entityCache.set(id, peer);
      return peer;
    }
    const ent = await this.client.getInputEntity(bigInt(id));
    this._entityCache.set(id, ent);
    return ent;
  }

  /**
   * Envia um arquivo de tamanho arbitrário em partes de até ~1.9 GB direto de um stream ou arquivo temporário.
   */
  async uploadBufferOrFile({ channel, name, buffer, filePath, size, encryptionKey = null, onProgress = () => {} }) {
    await this.connect();
    const peer = await this._resolvePeer(channel);
    const totalSize = Number(size != null ? size : (buffer ? buffer.length : fs.statSync(filePath).size));
    const parts = [];

    if (totalSize === 0) {
      const payload = Buffer.alloc(0);
      const partMeta = await this._uploadSinglePart(peer, name, payload, encryptionKey, 0, 1);
      parts.push(partMeta);
      onProgress(1, 1);
      return parts;
    }

    const partCount = Math.ceil(totalSize / CHUNK_LIMIT_BYTES);
    let offset = 0;

    for (let idx = 0; idx < partCount; idx++) {
      const partLen = Math.min(CHUNK_LIMIT_BYTES, totalSize - offset);
      let chunkBuf;
      if (buffer) {
        chunkBuf = buffer.subarray(offset, offset + partLen);
      } else {
        chunkBuf = Buffer.allocUnsafe(partLen);
        const fd = fs.openSync(filePath, 'r');
        try {
          let readTotal = 0;
          while (readTotal < partLen) {
            const n = fs.readSync(fd, chunkBuf, readTotal, partLen - readTotal, offset + readTotal);
            if (n <= 0) break;
            readTotal += n;
          }
          if (readTotal < partLen) chunkBuf = chunkBuf.subarray(0, readTotal);
        } finally {
          fs.closeSync(fd);
        }
      }

      const displayName = partCount > 1 ? `${name}.part${String(idx + 1).padStart(3, '0')}` : name;
      const meta = await this._uploadSinglePart(peer, displayName, chunkBuf, encryptionKey, offset, partCount, (p) => {
        onProgress((offset + p * chunkBuf.length) / totalSize);
      });
      parts.push(meta);
      offset += partLen;
    }
    onProgress(1);
    return parts;
  }

  async _uploadSinglePart(peer, originalName, plainBuf, encryptionKey, plainOffset, _totalParts, onChunkProgress = () => {}) {
    let uploadBuf = plainBuf;
    let remoteName = originalName;
    let iv = null;
    let tag = null;

    if (encryptionKey) {
      const enc = encryptBuffer(encryptionKey, plainBuf);
      uploadBuf = enc.data;
      iv = enc.iv;
      tag = enc.tag;
      remoteName = randomRemoteName();
    }

    const fileObj = new CustomFile(remoteName, uploadBuf.length, '', uploadBuf);
    const msg = await this.client.sendFile(peer, {
      file: fileObj,
      forceDocument: true,
      caption: encryptionKey ? '' : originalName,
      progressCallback: (p) => onChunkProgress(p),
    });

    return {
      msgId: msg.id,
      offset: plainOffset,
      size: plainBuf.length,
      remoteSize: uploadBuf.length,
      iv,
      tag,
    };
  }

  async downloadRange(entry, start, end, encryptionKey = null) {
    await this.connect();
    const parts = entry.parts || [];
    if (!parts.length || entry.size === 0) return Buffer.alloc(0);

    const reqStart = Math.max(0, Number(start || 0));
    const reqEnd = Math.min(entry.size - 1, Number(end != null ? end : entry.size - 1));
    if (reqEnd < reqStart) return Buffer.alloc(0);

    const peer = entry.sourceChatId
      ? await this._resolvePeer({ id: entry.sourceChatId })
      : await this._resolvePeer(entry.channelId ? { id: entry.channelId, hash: entry.channelHash } : null);

    const buffers = [];

    for (const part of parts) {
      const pStart = Number(part.offset || 0);
      const pEnd = pStart + Number(part.size || 0) - 1;
      if (pEnd < reqStart || pStart > reqEnd) continue;

      const sliceStart = Math.max(0, reqStart - pStart);
      const sliceEnd = Math.min(part.size - 1, reqEnd - pStart);

      const cacheKey = `${entry.channelId || entry.sourceChatId || 'root'}_${part.msgId}_${part.size}`;
      let plainPart = null;

      // Usa cache para arquivos/partes pequenas (miniaturas e fotos) ou partes cifradas
      if (part.size <= 32 * 1024 * 1024 || entry.encrypted) {
        const cached = this.previewCache.get(cacheKey);
        if (cached && cached.length === part.size) {
          plainPart = cached;
        }
      }

      if (!plainPart) {
        const msgList = await this.client.getMessages(peer, { ids: [part.msgId] });
        const msg = msgList && msgList[0];
        if (!msg || !msg.media) {
          throw new Error(`Mensagem ${part.msgId} não encontrada no Telegram.`);
        }

        if (entry.encrypted) {
          const cipherBuf = await this.client.downloadMedia(msg, {});
          if (!encryptionKey) {
            throw new Error('Arquivo criptografado: desbloqueie sua senha nas Opções.');
          }
          plainPart = decryptBuffer(encryptionKey, cipherBuf, part.iv, part.tag);
          if (plainPart.length <= 32 * 1024 * 1024) {
            this.previewCache.put(cacheKey, plainPart);
          }
          buffers.push(plainPart.subarray(sliceStart, sliceEnd + 1));
          continue;
        }

        if (part.size <= 16 * 1024 * 1024) {
          plainPart = await this.client.downloadMedia(msg, {});
          this.previewCache.put(cacheKey, plainPart);
          buffers.push(plainPart.subarray(sliceStart, sliceEnd + 1));
          continue;
        }

        // Streaming com alinhamento obrigatório de 4096 bytes para arquivos grandes
        const alignedOffset = Math.floor(sliceStart / ALIGN_SIZE) * ALIGN_SIZE;
        const skipHead = sliceStart - alignedOffset;
        const needed = sliceEnd - sliceStart + 1;
        const targetTotal = skipHead + needed;
        const collected = [];
        let collectedLen = 0;

        for await (const chunk of this.client.iterDownload({
          file: msg.media,
          offset: bigInt(alignedOffset),
          requestSize: 512 * 1024,
        })) {
          collected.push(chunk);
          collectedLen += chunk.length;
          if (collectedLen >= targetTotal) break;
        }

        const joined = Buffer.concat(collected);
        buffers.push(joined.subarray(skipHead, skipHead + needed));
        continue;
      }

      buffers.push(plainPart.subarray(sliceStart, sliceEnd + 1));
    }

    return Buffer.concat(buffers);
  }

  async backupIndex(jsonString) {
    await this.connect();
    const root = await this.ensureRootChannel();
    const buf = Buffer.from(jsonString, 'utf8');
    const file = new CustomFile(INDEX_FILE_NAME, buf.length, '', buf);
    const msg = await this.client.sendFile(root.peer, {
      file,
      forceDocument: true,
      caption: INDEX_TAG,
    });
    return msg.id;
  }

  async fetchLatestIndex(hintMsgId = null) {
    await this.connect();
    const root = await this.ensureRootChannel();
    if (hintMsgId) {
      try {
        const msgs = await this.client.getMessages(root.peer, { ids: [hintMsgId] });
        const m = msgs && msgs[0];
        if (m && m.media && String(m.message || '').includes(INDEX_TAG)) {
          const data = await this.client.downloadMedia(m, {});
          return { msgId: m.id, data: JSON.parse(data.toString('utf8')) };
        }
      } catch {}
    }

    const recent = await this.client.getMessages(root.peer, { limit: 30, search: INDEX_TAG });
    for (const m of recent) {
      if (m && m.media && String(m.message || '').includes(INDEX_TAG)) {
        const data = await this.client.downloadMedia(m, {});
        return { msgId: m.id, data: JSON.parse(data.toString('utf8')) };
      }
    }
    return null;
  }

  async listDialogs() {
    await this.connect();
    const dialogs = await this.client.getDialogs({ limit: 250 });
    const list = [];
    for (const d of dialogs) {
      const e = d.entity;
      if (!e) continue;
      const id = String(e.id);
      if (this.rootChannel && id === this.rootChannel.id) continue;
      let kind = 'chat';
      if (d.isUser && e.self) kind = 'saved';
      else if (d.isChannel && e.broadcast) kind = 'channel';
      else if (d.isGroup || (d.isChannel && e.megagroup)) kind = 'group';
      else if (d.isUser) kind = 'user';

      list.push({
        id,
        title: kind === 'saved' ? 'Mensagens Salvas' : (d.title || e.firstName || id),
        kind,
        isPrivateChannel: !!(e.className === 'Channel' && e.broadcast && e.creator && !e.username),
        accessHash: e.accessHash ? String(e.accessHash) : null,
      });
    }
    return list;
  }

  async fetchChatDocuments(chatId, limit = 200) {
    await this.connect();
    const ent = await this.client.getInputEntity(chatId === 'me' ? 'me' : bigInt(chatId));
    const msgs = await this.client.getMessages(ent, { limit });
    const items = [];
    for (const m of msgs) {
      if (!m || !m.media) continue;
      if (m.media.className === 'MessageMediaDocument' && m.media.document) {
        const doc = m.media.document;
        let fileName = `arquivo-${m.id}`;
        for (const attr of doc.attributes || []) {
          if (attr.className === 'DocumentAttributeFilename' && attr.fileName) {
            fileName = attr.fileName;
            break;
          }
        }
        items.push({
          msgId: m.id,
          fileName,
          mime: doc.mimeType || 'application/octet-stream',
          size: Number(doc.size || 0),
          date: (m.date || 0) * 1000,
        });
      } else if (m.media.className === 'MessageMediaPhoto' && m.media.photo) {
        const sizes = m.media.photo.sizes || [];
        const biggest = sizes[sizes.length - 1];
        const approxSize = biggest && biggest.size ? Number(biggest.size) : 128 * 1024;
        items.push({
          msgId: m.id,
          fileName: `foto-${m.id}.jpg`,
          mime: 'image/jpeg',
          size: approxSize,
          date: (m.date || 0) * 1000,
        });
      }
    }
    return items;
  }
}

module.exports = { TelegramStorage, PreviewCache, ROOT_CHANNEL_TITLE, normalizePhone };
