'use strict';

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const QUOTA_1PB_BYTES = 1125899906842624; // 1 Petabyte (1024^5)

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function encodeHref(p) {
  return p
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/') || '/';
}

function decodeRequestPath(rawUrl) {
  const pathname = rawUrl.split('?')[0];
  let decoded = decodeURIComponent(pathname);
  if (!decoded.startsWith('/')) decoded = '/' + decoded;
  if (decoded.length > 1 && decoded.endsWith('/')) decoded = decoded.slice(0, -1);
  return decoded;
}

function formatHttpDate(ms) {
  return new Date(ms || Date.now()).toUTCString();
}

function formatIsoDate(ms) {
  return new Date(ms || Date.now()).toISOString();
}

/**
 * Servidor WebDAV local RFC 4918 conectado apenas em 127.0.0.1 com token efêmero.
 */
class WebDavServer {
  constructor({ index, storage, hooks = {}, log = () => {} }) {
    this.index = index;
    this.storage = storage;
    this.hooks = hooks;
    this.log = log;
    this.token = crypto.randomBytes(24).toString('hex');
    this.server = null;
    this.port = 0;
    this.active = new Map();
    this._seq = 0;
  }

  start() {
    if (this.server) return Promise.resolve({ port: this.port, token: this.token });
    return new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => {
        this._handle(req, res).catch((err) => {
          this.log('Erro WebDAV:', err.message);
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          }
          res.end('Erro interno');
        });
      });
      this.server.requestTimeout = 0;
      this.server.headersTimeout = 60000;
      this.server.on('error', reject);
      this.server.listen(0, '127.0.0.1', () => {
        this.port = this.server.address().port;
        resolve({ port: this.port, token: this.token });
      });
    });
  }

  stop() {
    return new Promise((resolve) => {
      if (!this.server) return resolve();
      this.server.close(() => {
        this.server = null;
        this.port = 0;
        resolve();
      });
    });
  }

  _authorized(req) {
    const auth = req.headers['authorization'] || '';
    return auth === `Bearer ${this.token}`;
  }

  async _handle(req, res) {
    if (!this._authorized(req)) {
      res.writeHead(401, { 'Content-Type': 'text/plain' });
      return res.end('Unauthorized');
    }

    const reqPath = decodeRequestPath(req.url || '/');
    const method = (req.method || 'GET').toUpperCase();

    switch (method) {
      case 'OPTIONS':
        res.writeHead(200, {
          Allow: 'OPTIONS, GET, HEAD, PUT, DELETE, MKCOL, MOVE, COPY, PROPFIND, PROPPATCH, LOCK, UNLOCK',
          DAV: '1, 2',
          'MS-Author-Via': 'DAV',
        });
        return res.end();

      case 'PROPFIND':
        return this._propfind(req, res, reqPath);

      case 'PROPPATCH':
        res.writeHead(207, { 'Content-Type': 'application/xml; charset=utf-8' });
        return res.end(`<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>${escapeXml(encodeHref(reqPath))}</d:href><d:propstat><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`);

      case 'LOCK':
        res.writeHead(200, {
          'Content-Type': 'application/xml; charset=utf-8',
          'Lock-Token': `<opaquelocktoken:${crypto.randomUUID()}>`,
        });
        return res.end('<?xml version="1.0" encoding="utf-8"?><d:prop xmlns:d="DAV:"><d:lockdiscovery/></d:prop>');

      case 'UNLOCK':
        res.writeHead(204);
        return res.end();

      case 'MKCOL':
        return this._mkcol(res, reqPath);

      case 'HEAD':
      case 'GET':
        return this._getOrHead(req, res, reqPath, method === 'HEAD');

      case 'PUT':
        return this._put(req, res, reqPath);

      case 'DELETE':
        return this._delete(res, reqPath);

      case 'MOVE':
        return this._moveOrCopy(req, res, reqPath, true);

      case 'COPY':
        return this._moveOrCopy(req, res, reqPath, false);

      default:
        res.writeHead(405);
        return res.end();
    }
  }

  _propResponseXml(item, includeQuota = false) {
    const isDir = item.type === 'dir';
    let href = encodeHref(item.path);
    if (isDir && !href.endsWith('/')) href += '/';
    const stats = includeQuota ? this.index.stats() : null;
    const quotaXml = includeQuota
      ? `<d:quota-used-bytes>${stats.totalBytes}</d:quota-used-bytes><d:quota-available-bytes>${Math.max(0, QUOTA_1PB_BYTES - stats.totalBytes)}</d:quota-available-bytes>`
      : '';
    const contentLenXml = isDir ? '' : `<d:getcontentlength>${Number(item.size || 0)}</d:getcontentlength><d:getcontenttype>${escapeXml(item.mime || 'application/octet-stream')}</d:getcontenttype>`;
    const resourceXml = isDir ? '<d:resourcetype><d:collection/></d:resourcetype>' : '<d:resourcetype/>';
    const etag = `"${Buffer.from(item.path + ':' + item.mtime + ':' + (item.size || 0)).toString('hex').slice(0, 24)}"`;

    return [
      '<d:response>',
      `<d:href>${escapeXml(href)}</d:href>`,
      '<d:propstat>',
      '<d:prop>',
      resourceXml,
      `<d:displayname>${escapeXml(item.name || 'MFS CloudDisk')}</d:displayname>`,
      `<d:getlastmodified>${formatHttpDate(item.mtime)}</d:getlastmodified>`,
      `<d:creationdate>${formatIsoDate(item.mtime)}</d:creationdate>`,
      `<d:getetag>${etag}</d:getetag>`,
      contentLenXml,
      quotaXml,
      '</d:prop>',
      '<d:status>HTTP/1.1 200 OK</d:status>',
      '</d:propstat>',
      '</d:response>',
    ].join('');
  }

  async _propfind(req, res, reqPath) {
    // Drena o corpo da requisição XML
    req.resume();
    const item = this.index.stat(reqPath);
    if (!item) {
      res.writeHead(404);
      return res.end();
    }

    const depth = String(req.headers['depth'] || '1').toLowerCase();
    const responses = [this._propResponseXml(item, reqPath === '/')];

    if (item.type === 'dir' && depth !== '0') {
      const children = this.index.readdir(reqPath) || [];
      if (this.hooks.onListDir) {
        this.hooks.onListDir(children);
      }
      for (const child of children) {
        responses.push(this._propResponseXml(child, false));
      }
    }

    const xml = `<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:">${responses.join('')}</d:multistatus>`;
    res.writeHead(207, { 'Content-Type': 'application/xml; charset=utf-8' });
    res.end(xml);
  }

  async _mkcol(res, reqPath) {
    if (this.index.stat(reqPath)) {
      res.writeHead(405);
      return res.end();
    }
    this.index.mkdir(reqPath);
    if (this.hooks.onCreateFolder) {
      try { await this.hooks.onCreateFolder(reqPath); } catch (err) { this.log('Aviso canal da pasta:', err.message); }
    }
    res.writeHead(201);
    res.end();
  }

  async _getOrHead(req, res, reqPath, headOnly) {
    const entry = this.index.stat(reqPath);
    if (!entry || entry.type !== 'file') {
      res.writeHead(404);
      return res.end();
    }

    const size = Number(entry.size || 0);
    const headers = {
      'Content-Type': entry.mime || 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Last-Modified': formatHttpDate(entry.mtime),
      'Content-Length': String(size),
    };

    if (headOnly) {
      res.writeHead(200, headers);
      return res.end();
    }

    if (size === 0) {
      res.writeHead(200, headers);
      return res.end();
    }

    let start = 0;
    let end = size - 1;
    let status = 200;

    const rangeHeader = req.headers['range'];
    if (rangeHeader && rangeHeader.startsWith('bytes=')) {
      const [sStr, eStr] = rangeHeader.replace('bytes=', '').split('-');
      start = sStr ? parseInt(sStr, 10) : 0;
      end = eStr ? Math.min(size - 1, parseInt(eStr, 10)) : size - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= size) {
        res.writeHead(416, { 'Content-Range': `bytes */${size}` });
        return res.end();
      }
      status = 206;
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
      headers['Content-Length'] = String(end - start + 1);
    }

    const id = ++this._seq;
    const totalReq = end - start + 1;
    this.active.set(id, { id, type: 'baixando', name: entry.name, total: totalReq, done: 0 });

    try {
      const key = this.hooks.getEncryptionKey ? this.hooks.getEncryptionKey() : null;
      const chunkBuf = await this.storage.downloadRange(entry, start, end, key);
      this.active.set(id, { id, type: 'baixando', name: entry.name, total: totalReq, done: chunkBuf.length });
      res.writeHead(status, headers);
      res.end(chunkBuf);
    } catch (err) {
      this.log(`Erro ao baixar ${entry.name}:`, err.message);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    } finally {
      this.active.delete(id);
    }
  }

  async _put(req, res, reqPath) {
    const existed = !!this.index.stat(reqPath);
    const contentLength = Number(req.headers['content-length'] || 0);
    const id = ++this._seq;
    const fileName = path.posix.basename(reqPath);

    // Salva em arquivo temporário apenas durante o upload para não encher memória em arquivos grandes, e apaga imediatamente
    const tempFile = path.join(os.tmpdir(), `mfs-up-${Date.now()}-${id}.tmp`);
    const ws = fs.createWriteStream(tempFile);
    let received = 0;

    req.on('data', (chunk) => {
      received += chunk.length;
    });

    await new Promise((resolve, reject) => {
      req.pipe(ws);
      ws.on('finish', resolve);
      ws.on('error', reject);
      req.on('error', reject);
    });

    const finalSize = received || contentLength;

    // Windows Explorer envia primeiro um PUT vazio (0 bytes) antes da cópia real: registra no índice sem enviar mensagem inútil ao Telegram
    if (finalSize === 0 && !existed) {
      try { fs.unlinkSync(tempFile); } catch {}
      this.index.putFile(reqPath, { size: 0, parts: [], mtime: Date.now() }, { silent: true });
      res.writeHead(201);
      return res.end();
    }

    this.active.set(id, { id, type: 'enviando', name: fileName, total: finalSize, done: 0 });

    try {
      const targetChannel = this.hooks.channelForPath ? await this.hooks.channelForPath(reqPath) : null;
      const encKey = this.hooks.getEncryptionKey ? this.hooks.getEncryptionKey() : null;
      const parts = await this.storage.uploadBufferOrFile({
        channel: targetChannel,
        name: fileName,
        filePath: tempFile,
        size: finalSize,
        encryptionKey: encKey,
        onProgress: (ratio) => {
          this.active.set(id, {
            id,
            type: 'enviando',
            name: fileName,
            total: finalSize,
            done: Math.round(finalSize * ratio),
          });
        },
      });

      this.index.putFile(reqPath, {
        size: finalSize,
        mtime: Date.now(),
        channelId: targetChannel ? targetChannel.id : (this.storage.rootChannel ? this.storage.rootChannel.id : null),
        channelHash: targetChannel ? targetChannel.hash : (this.storage.rootChannel ? this.storage.rootChannel.hash : null),
        parts,
        encrypted: !!encKey,
      });

      res.writeHead(existed ? 204 : 201);
      res.end();
    } finally {
      this.active.delete(id);
      try { fs.unlinkSync(tempFile); } catch {}
    }
  }

  async _delete(res, reqPath) {
    if (!this.index.stat(reqPath)) {
      res.writeHead(404);
      return res.end();
    }
    if (this.hooks.onBeforeDelete) {
      try { await this.hooks.onBeforeDelete(reqPath); } catch {}
    }
    this.index.remove(reqPath);
    res.writeHead(204);
    res.end();
  }

  async _moveOrCopy(req, res, srcPath, isMove) {
    const destHeader = req.headers['destination'];
    if (!destHeader) {
      res.writeHead(400);
      return res.end();
    }
    let dstPath;
    try {
      const parsed = new URL(destHeader, `http://127.0.0.1:${this.port}`);
      dstPath = decodeRequestPath(parsed.pathname);
    } catch {
      dstPath = decodeRequestPath(destHeader);
    }

    const srcEntry = this.index.stat(srcPath);
    if (!srcEntry) {
      res.writeHead(404);
      return res.end();
    }

    const overwrite = String(req.headers['overwrite'] || 'T').toUpperCase() !== 'F';
    const dstExists = !!this.index.stat(dstPath);
    if (dstExists && !overwrite) {
      res.writeHead(412);
      return res.end();
    }

    if (isMove) {
      this.index.move(srcPath, dstPath);
      if (this.hooks.onMove) {
        try { await this.hooks.onMove(srcPath, dstPath, srcEntry.type); } catch {}
      }
    } else {
      this.index.copy(srcPath, dstPath);
    }

    res.writeHead(dstExists ? 204 : 201);
    res.end();
  }
}

module.exports = { WebDavServer, QUOTA_1PB_BYTES };
