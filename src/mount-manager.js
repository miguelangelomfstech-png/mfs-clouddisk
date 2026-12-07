'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const WINFSP_DLL_PATHS = [
  'C:\\Program Files (x86)\\WinFsp\\bin\\winfsp-x64.dll',
  'C:\\Program Files\\WinFsp\\bin\\winfsp-x64.dll',
];

function isWinfspInstalled() {
  return WINFSP_DLL_PATHS.some((p) => fs.existsSync(p));
}

function listFreeDriveLetters(currentLetter = null) {
  const candidates = 'TSRQPONMLKJIHGFEDUVWXYZ'.split('');
  const free = [];
  for (const letter of candidates) {
    if (letter === currentLetter) {
      free.push(letter);
      continue;
    }
    try {
      fs.accessSync(`${letter}:\\`);
    } catch {
      free.push(letter);
    }
  }
  return free;
}

function cleanupStaleCache(cacheRoot, activeDir = null) {
  if (!cacheRoot || !fs.existsSync(cacheRoot)) return 0;
  let removed = 0;
  try {
    for (const entry of fs.readdirSync(cacheRoot)) {
      const full = path.join(cacheRoot, entry);
      if (activeDir && path.resolve(full) === path.resolve(activeDir)) continue;
      if (entry.startsWith('rclone-cache-') || entry === 'vfs' || entry === 'vfsMeta') {
        try {
          fs.rmSync(full, { recursive: true, force: true });
          removed++;
        } catch {}
      }
    }
  } catch {}
  return removed;
}

/**
 * Gerencia montagem da unidade virtual no Windows via rclone + WinFsp.
 */
class MountManager {
  constructor({ rclonePath, cacheDir, log = () => {} }) {
    this.rclonePath = rclonePath;
    this.cacheDir = cacheDir;
    this.log = log;
    this.proc = null;
    this.letter = null;
    this.mode = null;
    this.onUnexpectedExit = () => {};
    this._stopping = false;
  }

  hasRclone() {
    return !!this.rclonePath && fs.existsSync(this.rclonePath);
  }

  async mount({ letter = 'T', port, token, label = 'MFS CloudDisk', mode = 'direto', cacheSizeGB = 10, cacheDir = null }) {
    if (this.proc) await this.unmount();

    if (!this.hasRclone()) {
      throw new Error('Binário rclone.exe não encontrado na pasta vendor/.');
    }
    if (!isWinfspInstalled()) {
      throw new Error('Driver WinFsp não encontrado. Instale o WinFsp para montar a unidade.');
    }

    const drive = String(letter || 'T').toUpperCase().replace(/[^A-Z]/g, '') || 'T';
    const target = `${drive}:`;
    const effectiveCacheDir = cacheDir || this.cacheDir;

    const args = [
      'mount',
      ':webdav:',
      target,
      '--config', 'NUL',
      '--webdav-url', `http://127.0.0.1:${port}/`,
      '--webdav-vendor', 'other',
      '--header', `Authorization: Bearer ${token}`,
      '--volname', label,
      '--dir-cache-time', '30s',
      '--vfs-read-chunk-size', '16M',
      '--vfs-read-chunk-size-limit', '128M',
      '--no-modtime',
    ];

    if (mode === 'cache') {
      fs.mkdirSync(effectiveCacheDir, { recursive: true });
      args.push(
        '--vfs-cache-mode', 'full',
        '--vfs-cache-max-size', `${Math.max(1, Number(cacheSizeGB) || 10)}G`,
        '--cache-dir', effectiveCacheDir,
        '--vfs-write-back', '2s'
      );
    } else {
      args.push('--vfs-cache-mode', 'minimal');
    }

    this._stopping = false;
    this.proc = spawn(this.rclonePath, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    this.proc.stderr.on('data', (d) => {
      const txt = d.toString('utf8').trim();
      if (txt) this.log('[rclone]', txt);
    });

    this.proc.on('exit', (code) => {
      const unexpected = !this._stopping;
      this.proc = null;
      this.letter = null;
      this.mode = null;
      if (unexpected) {
        this.log(`Montagem encerrada inesperadamente (código ${code}).`);
        this.onUnexpectedExit();
      }
    });

    // Aguarda até 8 segundos a unidade aparecer no sistema
    const started = Date.now();
    while (Date.now() - started < 8000) {
      if (!this.proc) throw new Error('Falha ao iniciar o processo de montagem do rclone.');
      try {
        fs.accessSync(`${drive}:\\`);
        this.letter = drive;
        this.mode = 'rclone';
        this.log(`Unidade ${drive}: montada (${mode === 'cache' ? 'com cache em disco' : 'envio direto sem encher o C:'}).`);
        return { letter: this.letter, mode: this.mode };
      } catch {
        await new Promise((r) => setTimeout(r, 250));
      }
    }

    await this.unmount();
    throw new Error(`Tempo esgotado ao montar a unidade ${drive}:. Verifique se a letra já está em uso.`);
  }

  async unmount() {
    if (!this.proc) {
      this.letter = null;
      this.mode = null;
      return;
    }
    this._stopping = true;
    const p = this.proc;
    this.proc = null;
    this.letter = null;
    this.mode = null;

    await new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          resolve();
        }
      };
      p.once('exit', finish);
      try { p.kill('SIGTERM'); } catch {}
      setTimeout(() => {
        if (!done) {
          try {
            spawn('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true });
          } catch {}
          setTimeout(finish, 500);
        }
      }, 2000);
    });
  }
}

module.exports = { MountManager, isWinfspInstalled, listFreeDriveLetters, cleanupStaleCache };
