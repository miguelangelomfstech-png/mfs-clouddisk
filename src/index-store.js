'use strict';

const fs = require('fs');
const path = require('path');

function normalizePath(p) {
  if (!p) return '/';
  let s = String(p).replace(/\\/g, '/').trim();
  if (!s.startsWith('/')) s = '/' + s;
  s = s.replace(/\/+/g, '/');
  if (s.length > 1 && s.endsWith('/')) s = s.slice(0, -1);
  return s;
}

function parentDir(p) {
  const norm = normalizePath(p);
  if (norm === '/') return '/';
  const idx = norm.lastIndexOf('/');
  return idx <= 0 ? '/' : norm.slice(0, idx);
}

function baseName(p) {
  const norm = normalizePath(p);
  if (norm === '/') return '';
  const idx = norm.lastIndexOf('/');
  return norm.slice(idx + 1);
}

/**
 * Índice virtual de arquivos e pastas persistido em JSON local e sincronizável com o Telegram.
 */
class IndexStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.onChange = () => {};
    this.data = {
      version: 1,
      updatedAt: 0,
      folders: { '/': { mtime: Date.now() } },
      files: {},
      tombstones: {},
      folderChannels: {},
      syncChats: {},
      vault: null,
    };
    this._load();
  }

  _load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (raw && typeof raw === 'object') {
        this.data = {
          version: 1,
          updatedAt: raw.updatedAt || 0,
          folders: raw.folders && raw.folders['/'] ? raw.folders : { '/': { mtime: Date.now() }, ...(raw.folders || {}) },
          files: raw.files || {},
          tombstones: raw.tombstones || {},
          folderChannels: raw.folderChannels || {},
          syncChats: raw.syncChats || {},
          vault: raw.vault || null,
        };
      }
    } catch {}
  }

  save({ silent = false } = {}) {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = this.filePath + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
    if (!silent) this.onChange();
  }

  _touch(now = Date.now()) {
    this.data.updatedAt = now;
  }

  _ensureParentFolders(normPath, now = Date.now()) {
    const parts = normPath.split('/').filter(Boolean);
    let cur = '';
    for (let i = 0; i < parts.length - 1; i++) {
      cur += '/' + parts[i];
      if (!this.data.folders[cur]) {
        this.data.folders[cur] = { mtime: now };
        delete this.data.tombstones[cur];
      }
    }
  }

  mkdir(dirPath, { silent = false } = {}) {
    const norm = normalizePath(dirPath);
    const now = Date.now();
    if (this.data.files[norm]) {
      throw Object.assign(new Error('Já existe um arquivo com este nome'), { code: 'EEXIST' });
    }
    const parts = norm.split('/').filter(Boolean);
    let cur = '';
    for (const part of parts) {
      cur += '/' + part;
      if (!this.data.folders[cur]) {
        this.data.folders[cur] = { mtime: now };
        delete this.data.tombstones[cur];
      }
    }
    this._touch(now);
    this.save({ silent });
    return this.data.folders[norm];
  }

  putFile(filePath, entry, { silent = false } = {}) {
    const norm = normalizePath(filePath);
    const now = entry.mtime || Date.now();
    this._ensureParentFolders(norm, now);
    this.data.files[norm] = {
      size: Number(entry.size || 0),
      mtime: now,
      mime: entry.mime || 'application/octet-stream',
      channelId: entry.channelId || null,
      channelHash: entry.channelHash || null,
      parts: Array.isArray(entry.parts) ? entry.parts : [],
      encrypted: !!entry.encrypted,
      sourceChatId: entry.sourceChatId || null,
      sourceMsgId: entry.sourceMsgId || null,
    };
    delete this.data.tombstones[norm];
    this._touch(now);
    this.save({ silent });
    return this.data.files[norm];
  }

  stat(targetPath) {
    const norm = normalizePath(targetPath);
    if (this.data.folders[norm]) {
      return { type: 'dir', path: norm, name: baseName(norm), mtime: this.data.folders[norm].mtime || 0, size: 0 };
    }
    if (this.data.files[norm]) {
      const f = this.data.files[norm];
      return { type: 'file', path: norm, name: baseName(norm), ...f };
    }
    return null;
  }

  readdir(dirPath) {
    const norm = normalizePath(dirPath);
    if (!this.data.folders[norm]) return null;
    const prefix = norm === '/' ? '/' : norm + '/';
    const items = [];

    for (const [fPath, meta] of Object.entries(this.data.folders)) {
      if (fPath === norm || !fPath.startsWith(prefix)) continue;
      const rest = fPath.slice(prefix.length);
      if (!rest.includes('/')) {
        items.push({ type: 'dir', path: fPath, name: rest, mtime: meta.mtime || 0, size: 0 });
      }
    }
    for (const [fPath, meta] of Object.entries(this.data.files)) {
      if (!fPath.startsWith(prefix)) continue;
      const rest = fPath.slice(prefix.length);
      if (!rest.includes('/')) {
        items.push({ type: 'file', path: fPath, name: rest, ...meta });
      }
    }
    items.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));
    return items;
  }

  move(fromPath, toPath, { silent = false } = {}) {
    const src = normalizePath(fromPath);
    const dst = normalizePath(toPath);
    if (src === '/' || src === dst) return;
    const now = Date.now();

    if (this.data.files[src]) {
      this._ensureParentFolders(dst, now);
      this.data.files[dst] = { ...this.data.files[src], mtime: now };
      delete this.data.files[src];
      delete this.data.tombstones[dst];
      this.data.tombstones[src] = now;
      this._touch(now);
      this.save({ silent });
      return 'file';
    }

    if (this.data.folders[src]) {
      this._ensureParentFolders(dst, now);
      const srcPrefix = src + '/';
      const movedFolders = {};
      for (const [k, v] of Object.entries(this.data.folders)) {
        if (k === src || k.startsWith(srcPrefix)) {
          const nk = dst + k.slice(src.length);
          movedFolders[nk] = { ...v, mtime: now };
          delete this.data.folders[k];
          this.data.tombstones[k] = now;
          delete this.data.tombstones[nk];
        }
      }
      Object.assign(this.data.folders, movedFolders);

      const movedFiles = {};
      for (const [k, v] of Object.entries(this.data.files)) {
        if (k.startsWith(srcPrefix)) {
          const nk = dst + k.slice(src.length);
          movedFiles[nk] = { ...v, mtime: now };
          delete this.data.files[k];
          this.data.tombstones[k] = now;
          delete this.data.tombstones[nk];
        }
      }
      Object.assign(this.data.files, movedFiles);
      this._touch(now);
      this.save({ silent });
      return 'dir';
    }

    throw Object.assign(new Error('Caminho não encontrado'), { code: 'ENOENT' });
  }

  copy(fromPath, toPath, { silent = false } = {}) {
    const src = normalizePath(fromPath);
    const dst = normalizePath(toPath);
    const now = Date.now();

    if (this.data.files[src]) {
      this._ensureParentFolders(dst, now);
      const copyEntry = JSON.parse(JSON.stringify(this.data.files[src]));
      copyEntry.mtime = now;
      this.data.files[dst] = copyEntry;
      delete this.data.tombstones[dst];
      this._touch(now);
      this.save({ silent });
      return 'file';
    }

    if (this.data.folders[src]) {
      this.mkdir(dst, { silent: true });
      const srcPrefix = src + '/';
      for (const [k, v] of Object.entries(this.data.folders)) {
        if (k.startsWith(srcPrefix)) {
          const nk = dst + k.slice(src.length);
          this.data.folders[nk] = { ...v, mtime: now };
          delete this.data.tombstones[nk];
        }
      }
      for (const [k, v] of Object.entries(this.data.files)) {
        if (k.startsWith(srcPrefix)) {
          const nk = dst + k.slice(src.length);
          const clone = JSON.parse(JSON.stringify(v));
          clone.mtime = now;
          this.data.files[nk] = clone;
          delete this.data.tombstones[nk];
        }
      }
      this._touch(now);
      this.save({ silent });
      return 'dir';
    }

    throw Object.assign(new Error('Caminho não encontrado'), { code: 'ENOENT' });
  }

  remove(targetPath, { silent = false } = {}) {
    const norm = normalizePath(targetPath);
    if (norm === '/') return false;
    const now = Date.now();
    let changed = false;

    if (this.data.files[norm]) {
      delete this.data.files[norm];
      this.data.tombstones[norm] = now;
      changed = true;
    }

    if (this.data.folders[norm]) {
      const prefix = norm + '/';
      for (const k of Object.keys(this.data.folders)) {
        if (k === norm || k.startsWith(prefix)) {
          delete this.data.folders[k];
          this.data.tombstones[k] = now;
        }
      }
      for (const k of Object.keys(this.data.files)) {
        if (k.startsWith(prefix)) {
          delete this.data.files[k];
          this.data.tombstones[k] = now;
        }
      }
      changed = true;
    }

    if (changed) {
      this._touch(now);
      this.save({ silent });
    }
    return changed;
  }

  mergeRemote(remote) {
    if (!remote || typeof remote !== 'object') return false;
    let changed = false;

    if (!this.data.vault && remote.vault) {
      this.data.vault = remote.vault;
      changed = true;
    }

    for (const [k, v] of Object.entries(remote.folderChannels || {})) {
      if (!this.data.folderChannels[k]) {
        this.data.folderChannels[k] = v;
        changed = true;
      }
    }

    const rTombs = remote.tombstones || {};
    for (const [p, tTime] of Object.entries(rTombs)) {
      const localFile = this.data.files[p];
      const localDir = this.data.folders[p];
      if (localFile && (localFile.mtime || 0) < tTime) {
        delete this.data.files[p];
        changed = true;
      }
      if (localDir && (localDir.mtime || 0) < tTime) {
        delete this.data.folders[p];
        changed = true;
      }
      if (!this.data.tombstones[p] || this.data.tombstones[p] < tTime) {
        this.data.tombstones[p] = tTime;
      }
    }

    for (const [p, meta] of Object.entries(remote.folders || {})) {
      const tomb = this.data.tombstones[p] || 0;
      if ((meta.mtime || 0) > tomb && !this.data.folders[p]) {
        this.data.folders[p] = meta;
        changed = true;
      }
    }

    for (const [p, meta] of Object.entries(remote.files || {})) {
      const tomb = this.data.tombstones[p] || 0;
      if ((meta.mtime || 0) <= tomb) continue;
      const cur = this.data.files[p];
      if (!cur || (meta.mtime || 0) > (cur.mtime || 0)) {
        this.data.files[p] = meta;
        this._ensureParentFolders(p, meta.mtime || Date.now());
        changed = true;
      }
    }

    if (changed) {
      this._touch(Math.max(this.data.updatedAt || 0, remote.updatedAt || 0));
      this.save({ silent: true });
    }
    return changed;
  }

  stats() {
    const fileEntries = Object.values(this.data.files);
    const totalBytes = fileEntries.reduce((acc, f) => acc + Number(f.size || 0), 0);
    const folderCount = Math.max(0, Object.keys(this.data.folders).length - 1);
    return {
      files: fileEntries.length,
      folders: folderCount,
      totalBytes,
    };
  }

  exportJson() {
    return JSON.stringify(this.data);
  }
}

module.exports = { IndexStore, normalizePath, parentDir, baseName };
