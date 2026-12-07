'use strict';

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { IndexStore } = require('../src/index-store');
const { WebDavServer } = require('../src/webdav-server');

function request(port, method, reqPath, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path: reqPath, headers },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      }
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mfs-dav-'));
  const memBlobs = new Map();
  let nextMsgId = 1;

  const fakeStorage = {
    rootChannel: { id: '1', hash: '1', title: 'MFS CloudDisk' },
    async uploadBufferOrFile({ filePath, size }) {
      const buf = fs.readFileSync(filePath);
      const id = nextMsgId++;
      memBlobs.set(id, buf);
      return [{ msgId: id, offset: 0, size: buf.length }];
    },
    async downloadRange(entry, start, end) {
      const id = entry.parts[0].msgId;
      const buf = memBlobs.get(id);
      return buf.subarray(start, end + 1);
    },
  };

  const index = new IndexStore(path.join(dir, 'indice.json'));
  const srv = new WebDavServer({ index, storage: fakeStorage });

  try {
    const { port, token } = await srv.start();
    const auth = { Authorization: `Bearer ${token}` };

    // Sem token deve recusar
    const unauth = await request(port, 'PROPFIND', '/');
    assert.strictEqual(unauth.status, 401);

    // Criar pasta via MKCOL
    const mk = await request(port, 'MKCOL', '/Fotos', auth);
    assert.strictEqual(mk.status, 201);

    // PUT de arquivo real
    const payload = Buffer.from('0123456789ABCDEF');
    const put = await request(port, 'PUT', '/Fotos/teste.txt', { ...auth, 'Content-Length': String(payload.length) }, payload);
    assert.strictEqual(put.status, 201);

    // PROPFIND Depth 1 lista a pasta e o arquivo
    const prop = await request(port, 'PROPFIND', '/Fotos', { ...auth, Depth: '1' });
    assert.strictEqual(prop.status, 207);
    assert.ok(prop.body.toString('utf8').includes('teste.txt'));

    // GET com Range
    const rng = await request(port, 'GET', '/Fotos/teste.txt', { ...auth, Range: 'bytes=4-9' });
    assert.strictEqual(rng.status, 206);
    assert.strictEqual(rng.body.toString('utf8'), '456789');

    // MOVE sem reenviar
    const mv = await request(port, 'MOVE', '/Fotos/teste.txt', { ...auth, Destination: '/Fotos/renomeado.txt' });
    assert.strictEqual(mv.status, 201);
    assert.strictEqual(index.stat('/Fotos/renomeado.txt').size, 16);

    // DELETE
    const del = await request(port, 'DELETE', '/Fotos/renomeado.txt', auth);
    assert.strictEqual(del.status, 204);
    assert.strictEqual(index.stat('/Fotos/renomeado.txt'), null);

    console.log('PASS test-webdav-server');
  } finally {
    await srv.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
