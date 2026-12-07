'use strict';

const { normalizePath } = require('./index-store');

const CHANNEL_PREFIX = 'MFS CloudDisk - ';

/**
 * Espelha pastas de primeiro nível da unidade em canais privados do Telegram (e vice-versa).
 */
class FolderChannelSync {
  constructor(engine) {
    this.engine = engine;
  }

  _topFolderName(filePath) {
    const norm = normalizePath(filePath);
    const parts = norm.split('/').filter(Boolean);
    if (parts.length < 2) return null; // Arquivo na raiz vai para o canal principal
    return parts[0];
  }

  async channelForPath(filePath) {
    const folderName = this._topFolderName(filePath);
    if (!folderName) return this.engine.storage.rootChannel;
    if (folderName === 'Telegram') return this.engine.storage.rootChannel;

    const map = this.engine.index.data.folderChannels || {};
    const folderKey = '/' + folderName;
    if (map[folderKey] && map[folderKey].id) {
      return map[folderKey];
    }
    return this.createChannelForFolder(folderKey);
  }

  async createChannelForFolder(folderPath) {
    const norm = normalizePath(folderPath);
    const parts = norm.split('/').filter(Boolean);
    if (parts.length !== 1) return null; // Apenas pastas de 1º nível viram canais privados
    const name = parts[0];
    if (name === 'Telegram') return null;

    const map = this.engine.index.data.folderChannels;
    if (map[norm] && map[norm].id) return map[norm];

    const created = await this.engine.storage.createPrivateChannel(
      CHANNEL_PREFIX + name,
      `Pasta privada ${name} sincronizada com MFS CloudDisk`
    );
    map[norm] = { id: created.id, hash: created.hash, title: created.title };
    this.engine.index.save();
    this.engine.log(`Canal privado criado para a pasta "${name}".`);
    return map[norm];
  }

  async handleMove(srcPath, dstPath, type) {
    if (type !== 'dir') return;
    const src = normalizePath(srcPath);
    const dst = normalizePath(dstPath);
    const srcParts = src.split('/').filter(Boolean);
    const dstParts = dst.split('/').filter(Boolean);
    if (srcParts.length !== 1 || dstParts.length !== 1) return;

    const map = this.engine.index.data.folderChannels;
    const info = map[src];
    if (!info) return;

    const newTitle = CHANNEL_PREFIX + dstParts[0];
    try {
      await this.engine.storage.renameChannel(info, newTitle);
      info.title = newTitle;
    } catch (err) {
      this.engine.log('Aviso ao renomear canal no Telegram:', err.message);
    }
    map[dst] = info;
    delete map[src];
    this.engine.index.save();
  }

  async discoverMobileChannels() {
    if (!this.engine.storage) return 0;
    const dialogs = await this.engine.storage.listDialogs();
    const map = this.engine.index.data.folderChannels;
    let added = 0;

    for (const d of dialogs) {
      if (!d.isPrivateChannel) continue;
      if (!d.title.startsWith(CHANNEL_PREFIX)) continue;
      const folderName = d.title.slice(CHANNEL_PREFIX.length).trim();
      if (!folderName) continue;
      const folderKey = '/' + folderName;
      if (!map[folderKey]) {
        map[folderKey] = { id: d.id, hash: d.accessHash, title: d.title };
        if (!this.engine.index.stat(folderKey)) {
          this.engine.index.mkdir(folderKey, { silent: true });
        }
        added++;
      }
    }
    if (added > 0) this.engine.index.save();
    return added;
  }
}

module.exports = { FolderChannelSync, CHANNEL_PREFIX };
