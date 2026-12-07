'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { IndexStore } = require('../src/index-store');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mfs-idx-'));
try {
  const idxPath = path.join(dir, 'indice.json');
  const idx = new IndexStore(idxPath);

  idx.mkdir('/Projetos');
  idx.putFile('/Projetos/doc.pdf', {
    size: 2048,
    mime: 'application/pdf',
    parts: [{ msgId: 101, offset: 0, size: 2048 }],
  });

  assert.strictEqual(idx.stat('/Projetos').type, 'dir');
  assert.strictEqual(idx.stat('/Projetos/doc.pdf').size, 2048);

  // Mover / renomear sem reenviar partes
  idx.move('/Projetos/doc.pdf', '/Projetos/manual.pdf');
  assert.strictEqual(idx.stat('/Projetos/doc.pdf'), null);
  assert.strictEqual(idx.stat('/Projetos/manual.pdf').parts[0].msgId, 101);

  // Copiar pasta
  idx.copy('/Projetos', '/Backup');
  assert.strictEqual(idx.stat('/Backup/manual.pdf').size, 2048);

  const stats = idx.stats();
  assert.strictEqual(stats.files, 2);
  assert.strictEqual(stats.folders, 2);
  assert.strictEqual(stats.totalBytes, 4096);

  // Mesclagem remota com tombstones
  const clone = new IndexStore(path.join(dir, 'indice2.json'));
  clone.mergeRemote(JSON.parse(idx.exportJson()));
  assert.strictEqual(clone.stat('/Backup/manual.pdf').size, 2048);

  idx.remove('/Backup');
  assert.strictEqual(idx.stat('/Backup'), null);
  clone.mergeRemote(JSON.parse(idx.exportJson()));
  assert.strictEqual(clone.stat('/Backup/manual.pdf'), null);

  console.log('PASS test-index-store');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
