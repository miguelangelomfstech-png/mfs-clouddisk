'use strict';

const assert = require('assert');
const {
  createVaultRecord,
  unlockVault,
  encryptBuffer,
  decryptBuffer,
  randomRemoteName,
} = require('../src/crypto-layer');

const { key, vault } = createVaultRecord('senhaSegura123');
const unlocked = unlockVault(vault, 'senhaSegura123');
assert.strictEqual(key.equals(unlocked), true);

assert.throws(() => unlockVault(vault, 'senhaErrada'), /incorreta/i);

const sample = Buffer.from('Conteúdo secreto do MFS CloudDisk para teste AES-256-GCM', 'utf8');
const enc = encryptBuffer(key, sample);
assert.notStrictEqual(enc.data.toString('utf8'), sample.toString('utf8'));

const dec = decryptBuffer(unlocked, enc.data, enc.iv, enc.tag);
assert.strictEqual(dec.equals(sample), true);

const name1 = randomRemoteName();
const name2 = randomRemoteName();
assert.ok(name1.startsWith('mfs-') && name1.endsWith('.bin'));
assert.notStrictEqual(name1, name2);

console.log('PASS test-crypto-layer');
