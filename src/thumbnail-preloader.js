'use strict';

const fs = require('fs');
const path = require('path');

const PRELOAD_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.mp4', '.mkv', '.mov']);

/**
 * Pré-carrega miniaturas/início de mídias em segundo plano sem repetir arquivos que falharam.
 */
class ThumbnailPreloader {
  constructor({ index, getLetter, log = () => {}, onChange = () => {} }) {
    this.index = index;
    this.getLetter = getLetter;
    this.log = log;
    this.onChange = onChange;
    this.enabled = true;
    this.queue = [];
    this.failed = new Set();
    this.done = new Set();
    this.current = null;
    this._running = false;
  }

  setEnabled(val) {
    this.enabled = !!val;
    if (!this.enabled) {
      this.queue = [];
      this.current = null;
    }
    this.onChange();
  }

  enqueue(items) {
    if (!this.enabled || !Array.isArray(items)) return;
    for (const item of items) {
      if (!item || item.type !== 'file') continue;
      if (this.done.has(item.path) || this.failed.has(item.path)) continue;
      const ext = path.extname(item.name || '').toLowerCase();
      if (!PRELOAD_EXT.has(ext)) continue;
      if (!this.queue.includes(item.path)) {
        this.queue.push(item.path);
      }
    }
    this._pump();
  }

  stop() {
    this.queue = [];
    this.current = null;
    this._running = false;
    this.onChange();
  }

  info() {
    return {
      enabled: this.enabled,
      queued: this.queue.length,
      current: this.current,
      completed: this.done.size,
    };
  }

  async _pump() {
    if (this._running || !this.enabled) return;
    const letter = this.getLetter();
    if (!letter) return;

    this._running = true;
    while (this.enabled && this.queue.length > 0) {
      const activeLetter = this.getLetter();
      if (!activeLetter) break;

      const relPath = this.queue.shift();
      if (this.failed.has(relPath) || this.done.has(relPath)) continue;

      this.current = relPath;
      this.onChange();

      const winPath = path.join(`${activeLetter}:\\`, relPath.replace(/^\//, '').replace(/\//g, '\\'));
      try {
        const fd = await fs.promises.open(winPath, 'r');
        try {
          const buf = Buffer.alloc(65536);
          await fd.read(buf, 0, buf.length, 0);
        } finally {
          await fd.close();
        }
        this.done.add(relPath);
      } catch {
        // Marca como falho para não entrar em loop infinito em arquivos travados
        this.failed.add(relPath);
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    this.current = null;
    this._running = false;
    this.onChange();
  }
}

module.exports = { ThumbnailPreloader };
