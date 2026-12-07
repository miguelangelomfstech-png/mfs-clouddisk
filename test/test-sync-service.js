'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { IndexStore } = require('../src/index-store');
const { categorizeFile, importSelectedChats } = require('../src/sync-service');

assert.strictEqual(categorizeFile('ferias.jpg', 'image/jpeg'), 'Fotos');
assert.strictEqual(categorizeFile('aula.mp4', 'video/mp4'), 'Vídeos');
assert.strictEqual(categorizeFile('musica.flac', 'audio/flac'), 'Músicas');
assert.strictEqual(categorizeFile('contrato.pdf', 'application/pdf'), 'Documentos');
assert.strictEqual(categorizeFile('setup.exe', 'application/octet-stream'), 'Programas');
assert.strictEqual(categorizeFile('backup.zip', 'application/zip'), 'Compactados');
assert.strictEqual(categorizeFile('dados.bin', 'application/octet-stream'), 'Outros');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mfs-sync-'));
  try {
    const index = new IndexStore(path.join(dir, 'indice.json'));
    const fakeStorage = {
      async fetchChatDocuments() {
        return [
          { msgId: 10, fileName: 'foto.png', mime: 'image/png', size: 500, date: 1700000000000 },
          { msgId: 11, fileName: 'relatorio.pdf', mime: 'application/pdf', size: 1200, date: 1700000001000 },
        ];
      },
    };

    const count = await importSelectedChats({
      storage: fakeStorage,
      index,
      selectedChats: [{ id: 'saved', title: 'Mensagens Salvas', enabled: true }],
    });

    assert.strictEqual(count, 2);
    assert.strictEqual(index.stat('/Telegram/Mensagens Salvas/Fotos/foto.png').size, 500);
    assert.strictEqual(index.stat('/Telegram/Mensagens Salvas/Documentos/relatorio.pdf').size, 1200);

    console.log('PASS test-sync-service');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
