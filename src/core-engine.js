'use strict';

const path = require('path');
const { IndexStore } = require('./index-store');
const { TelegramStorage } = require('./telegram-client');
const { WebDavServer } = require('./webdav-server');
const { MountManager, isWinfspInstalled, listFreeDriveLetters, cleanupStaleCache } = require('./mount-manager');
const { FolderChannelSync } = require('./folder-channels');
const { importSelectedChats } = require('./sync-service');
const { ThumbnailPreloader } = require('./thumbnail-preloader');
const { createVaultRecord, unlockVault } = require('./crypto-layer');

class CoreEngine {
  constructor({ dataDir, rclonePath, config, saveConfig, log, onState }) {
    this.dataDir = dataDir;
    this.rclonePath = rclonePath;
    this.config = config || {};
    this.saveConfig = saveConfig || (() => {});
    this.onState = onState || (() => {});

    this.logLines = [];
    this.log = (...args) => {
      const ts = new Date().toLocaleTimeString('pt-BR');
      const line = `[${ts}] ` + args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
      this.logLines.push(line);
      if (this.logLines.length > 300) this.logLines.shift();
      if (log) log(line);
      this._emit();
    };

    this.index = new IndexStore(path.join(dataDir, 'indice.json'));
    this.index.onChange = () => {
      this._scheduleBackup();
      this._emit();
    };

    this.storage = null;
    this.webdav = null;
    this.mounter = new MountManager({
      rclonePath,
      cacheDir: path.join(this._cacheBaseDir(), 'cache'),
      log: this.log,
    });
    this.mounter.onUnexpectedExit = () => {
      this.preloader.stop();
      if (this.status === 'montado') this.status = 'conectado';
      this._emit();
    };

    this.preloader = new ThumbnailPreloader({
      index: this.index,
      getLetter: () => (this.mounter.mode === 'rclone' ? this.mounter.letter : null),
      log: this.log,
      onChange: () => this._emit(),
    });
    this.preloader.setEnabled(this.config.miniaturas !== false);

    this.folders = new FolderChannelSync(this);
    this.user = null;
    this.qrDataUrl = null;
    this.phonePending = '';
    this.encryptionKey = null;
    this.lastSyncAt = null;
    this.syncBusy = false;
    this._letters = listFreeDriveLetters();
    this._backupTimer = null;
    this._syncTimer = null;
    this._emitTimer = null;
    this.onLoggedIn = () => {};

    if (!this._apiCredentials()) {
      this.status = 'sem_api';
    } else if (this.config.session) {
      this.status = 'reconectando';
    } else {
      this.status = 'desconectado';
    }

    if (this.config.encryptionKey) {
      try {
        this.encryptionKey = Buffer.from(this.config.encryptionKey, 'base64');
      } catch {}
    }
  }

  _apiCredentials() {
    if (process.env.MFS_TELEGRAM_API_ID && process.env.MFS_TELEGRAM_API_HASH) {
      return {
        apiId: String(process.env.MFS_TELEGRAM_API_ID),
        apiHash: String(process.env.MFS_TELEGRAM_API_HASH),
      };
    }
    if (this.config.apiId && this.config.apiHash) {
      return {
        apiId: String(this.config.apiId),
        apiHash: String(this.config.apiHash),
      };
    }
    return null;
  }

  _cacheBaseDir() {
    return this.config.pastaCache || this.dataDir;
  }

  _previewLimitMB() {
    if (this.config.cachePreviasMB === undefined || this.config.cachePreviasMB === null) return 1024;
    return Math.max(0, Number(this.config.cachePreviasMB) || 0);
  }

  _syncIntervalMinutes() {
    return Math.max(5, Math.min(1440, Number(this.config.syncIntervaloMin) || 15));
  }

  _emit() {
    clearTimeout(this._emitTimer);
    this._emitTimer = setTimeout(() => this.onState(this.state()), 80);
  }

  _encryptionState() {
    const vaultExists = !!this.index.data.vault;
    const unlocked = !!this.encryptionKey;
    return {
      enabled: !!(this.config.cifrar && unlocked),
      vaultExists,
      unlocked,
      needsPassword: vaultExists && !unlocked,
    };
  }

  state() {
    const api = this._apiCredentials();
    const chats = Object.values(this.index.data.syncChats || {});
    return {
      status: this.status,
      hasApi: !!api,
      apiId: api ? api.apiId : '',
      user: this.user,
      qrDataUrl: this.qrDataUrl,
      phonePending: this.phonePending,
      mounted: this.mounter.letter ? { letter: this.mounter.letter, mode: this.mounter.mode } : null,
      letter: this.config.letter || 'T',
      freeLetters: this._letters,
      winfspInstalled: isWinfspInstalled(),
      rcloneInstalled: this.mounter.hasRclone(),
      stats: this.index.stats(),
      activity: this.webdav ? [...this.webdav.active.values()] : [],
      encryption: this._encryptionState(),
      sync: {
        auto: this.config.syncAuto !== false,
        mode: this.config.syncModo === 'horario' ? 'horario' : 'intervalo',
        intervalMin: this._syncIntervalMinutes(),
        time: this.config.syncHorario || '03:00',
        selectedCount: chats.filter((c) => c.enabled).length,
        lastSyncAt: this.lastSyncAt,
        busy: this.syncBusy,
      },
      previewCache: this.storage ? this.storage.previewCache.info() : { files: 0, bytes: 0 },
      preloader: this.preloader.info(),
      log: this.logLines.slice(-120),
      dataDir: this.dataDir,
    };
  }

  setApiCredentials(apiId, apiHash) {
    const idStr = String(apiId || '').trim();
    const hashStr = String(apiHash || '').trim().toLowerCase();
    if (!/^\d{4,12}$/.test(idStr)) {
      throw new Error('O api_id deve conter apenas números (entre 4 e 12 dígitos).');
    }
    if (!/^[a-f0-9]{32}$/.test(hashStr)) {
      throw new Error('O api_hash deve ter exatamente 32 caracteres hexadecimais.');
    }
    this.config.apiId = idStr;
    this.config.apiHash = hashStr;
    this.saveConfig(this.config);
    if (this.status === 'sem_api') {
      this.status = this.config.session ? 'reconectando' : 'desconectado';
    }
    this.log(`Chave da API do Telegram salva (api_id ${idStr}).`);
    this._emit();
    return this.state();
  }

  _ensureStorage(sessionOverride = undefined) {
    const api = this._apiCredentials();
    if (!api) throw new Error('Configure primeiro o api_id e o api_hash do Telegram.');
    if (this.storage) {
      return this.storage;
    }
    const prevLim = this._previewLimitMB();
    const prevDir = prevLim > 0 ? path.join(this._cacheBaseDir(), 'previas') : null;
    this.storage = new TelegramStorage({
      apiId: api.apiId,
      apiHash: api.apiHash,
      session: sessionOverride !== undefined ? sessionOverride : (this.config.session || ''),
      cacheDir: prevDir,
      cachePreviasMB: prevLim,
      log: this.log,
    });
    return this.storage;
  }

  async resume() {
    const api = this._apiCredentials();
    if (!api) {
      this.status = 'sem_api';
      this._emit();
      return false;
    }
    if (!this.config.session) {
      this.status = 'desconectado';
      this.log('Nenhuma sessão salva encontrada. Aguardando login.');
      this._emit();
      return false;
    }

    this.status = 'reconectando';
    this._emit();
    try {
      const st = this._ensureStorage();
      const ok = await st.isAuthorized();
      if (!ok) {
        this.config.session = '';
        this.saveConfig(this.config);
        this.status = 'desconectado';
        this.log('Sessão expirada. Faça login novamente.');
        this._emit();
        return false;
      }
      const user = await st.getMe();
      await this._onAuthenticated(user);
      return true;
    } catch (err) {
      this.status = 'desconectado';
      this.log('Falha ao reconectar:', err.message);
      this._emit();
      return false;
    }
  }

  async startQrLogin() {
    if (this.storage) {
      await this.storage.disconnect();
      this.storage = null;
    }
    const st = this._ensureStorage('');
    this.status = 'aguardando_qr';
    this.qrDataUrl = null;
    this._emit();

    const user = await st.startQrLogin({
      onQr: (dataUrl) => {
        this.qrDataUrl = dataUrl;
        this._emit();
      },
      onNeedPassword: () => {
        this.status = 'aguardando_senha';
        this.qrDataUrl = null;
        this._emit();
      },
    });

    if (user) {
      await this._onAuthenticated(user);
    }
    return this.state();
  }

  cancelQrLogin() {
    if (this.storage) this.storage.cancelQr();
    this.qrDataUrl = null;
    if (this.status === 'aguardando_qr') {
      this.status = 'desconectado';
    }
    this._emit();
  }

  async sendPhoneCode(phone) {
    if (this.storage) {
      await this.storage.disconnect();
      this.storage = null;
    }
    const st = this._ensureStorage('');
    const normalized = await st.sendPhoneCode(phone);
    this.phonePending = normalized;
    this.status = 'aguardando_codigo';
    this.log(`Código enviado para ${normalized}.`);
    this._emit();
    return normalized;
  }

  async submitPhoneCode(code) {
    const st = this._ensureStorage();
    const res = await st.submitPhoneCode(code);
    if (res.needPassword) {
      this.status = 'aguardando_senha';
      this._emit();
      return { needPassword: true };
    }
    await this._onAuthenticated(res.user);
    return { needPassword: false };
  }

  async submit2FAPassword(password) {
    const st = this._ensureStorage();
    const user = await st.submit2FAPassword(password);
    await this._onAuthenticated(user);
    return this.state();
  }

  async _onAuthenticated(user) {
    this.user = user;
    this.qrDataUrl = null;
    this.phonePending = '';
    this.config.session = this.storage.sessionString();

    const ch = await this.storage.ensureRootChannel(this.config.channel);
    this.config.channel = { id: ch.id, hash: ch.hash, title: ch.title };
    this.saveConfig(this.config);

    // Restaura índice remoto se existir backup mais novo
    try {
      const remote = await this.storage.fetchLatestIndex(this.config.lastBackupMsgId);
      if (remote && remote.data) {
        const merged = this.index.mergeRemote(remote.data);
        this.config.lastBackupMsgId = remote.msgId;
        this.saveConfig(this.config);
        if (merged) this.log('Índice sincronizado com o backup do Telegram.');
      }
    } catch (err) {
      this.log('Aviso ao consultar backup remoto:', err.message);
    }

    try {
      await this.folders.discoverMobileChannels();
    } catch {}

    this.status = 'conectado';
    this.log(`Conectado como ${user.firstName || user.username || user.phone}.`);
    this._scheduleAutoSync();
    this._emit();
    this.onLoggedIn();
  }

  async mount(letterOverride = null) {
    if (this.mounter.letter) return this.state();
    if (!this.storage) throw new Error('Faça login antes de montar a unidade.');

    if (!this.webdav) {
      this.webdav = new WebDavServer({
        index: this.index,
        storage: this.storage,
        log: this.log,
        hooks: {
          getEncryptionKey: () => (this.config.cifrar ? this.encryptionKey : null),
          channelForPath: (p) => this.folders.channelForPath(p),
          onCreateFolder: (p) => this.folders.createChannelForFolder(p),
          onMove: (a, b, t) => this.folders.handleMove(a, b, t),
          onListDir: (items) => this.preloader.enqueue(items),
        },
      });
    }

    const { port, token } = await this.webdav.start();
    const free = listFreeDriveLetters();
    this._letters = free;

    let targetLetter = letterOverride || this.config.letter || 'T';
    if (!free.includes(targetLetter) && free.length > 0) {
      targetLetter = free.includes('T') ? 'T' : free[0];
    }
    this.config.letter = targetLetter;
    this.saveConfig(this.config);

    const cacheDir = path.join(this._cacheBaseDir(), 'cache');
    cleanupStaleCache(this._cacheBaseDir(), this.config.modoEnvio === 'cache' ? cacheDir : null);

    const res = await this.mounter.mount({
      letter: targetLetter,
      port,
      token,
      label: 'MFS CloudDisk',
      mode: this.config.modoEnvio === 'cache' ? 'cache' : 'direto',
      cacheSizeGB: this.config.cacheSizeGB || 10,
      cacheDir,
    });

    this.status = 'montado';
    if (res.mode === 'rclone' && this.config.miniaturas !== false) {
      this.preloader.setEnabled(true);
    }
    this._emit();
    return this.state();
  }

  async unmount() {
    this.preloader.stop();
    await this.mounter.unmount();
    if (this.webdav) {
      await this.webdav.stop();
    }
    if (this.status === 'montado') this.status = 'conectado';
    this.refreshLetters();
    this._emit();
    return this.state();
  }

  refreshLetters() {
    this._letters = listFreeDriveLetters(this.mounter.letter);
    this._emit();
    return this._letters;
  }

  _scheduleBackup() {
    if (!this.storage || !this.user) return;
    clearTimeout(this._backupTimer);
    this._backupTimer = setTimeout(() => {
      this.backupIndexNow().catch((err) => this.log('Aviso no backup automático:', err.message));
    }, 8000);
  }

  async backupIndexNow() {
    if (!this.storage) throw new Error('Não conectado ao Telegram.');
    const msgId = await this.storage.backupIndex(this.index.exportJson());
    this.config.lastBackupMsgId = msgId;
    this.saveConfig(this.config);
    this.log(`Backup do índice salvo no Telegram (mensagem #${msgId}).`);
    return msgId;
  }

  async listDialogs() {
    if (!this.storage) throw new Error('Faça login no Telegram primeiro.');
    const dialogs = await this.storage.listDialogs();
    const current = this.index.data.syncChats || {};
    return dialogs.map((d) => ({
      ...d,
      enabled: !!(current[d.id] && current[d.id].enabled) || !!(d.kind === 'saved' && current['saved'] && current['saved'].enabled),
    }));
  }

  saveSyncSettings({ chats, auto, mode, intervalMin, time }) {
    if (Array.isArray(chats)) {
      const map = {};
      for (const c of chats) {
        map[c.id] = { id: c.id, title: c.title, kind: c.kind, enabled: !!c.enabled };
      }
      this.index.data.syncChats = map;
      this.index.save({ silent: true });
    }
    if (auto !== undefined) this.config.syncAuto = !!auto;
    if (mode !== undefined) this.config.syncModo = mode === 'horario' ? 'horario' : 'intervalo';
    if (intervalMin !== undefined) {
      this.config.syncIntervaloMin = Math.max(5, Math.min(1440, Number(intervalMin) || 15));
    }
    if (time !== undefined && /^\d{1,2}:\d{2}$/.test(String(time))) {
      this.config.syncHorario = String(time).padStart(5, '0');
    }
    this.saveConfig(this.config);
    this._scheduleAutoSync();
    this._emit();
    return this.state();
  }

  async syncNow() {
    if (!this.storage) throw new Error('Faça login no Telegram primeiro.');
    if (this.syncBusy) return 0;
    this.syncBusy = true;
    this._emit();
    try {
      const selected = Object.values(this.index.data.syncChats || {});
      const imported = await importSelectedChats({
        storage: this.storage,
        index: this.index,
        selectedChats: selected,
        log: this.log,
      });
      await this.folders.discoverMobileChannels();
      this.lastSyncAt = Date.now();
      this.log(`Sincronização concluída (${imported} novo(s) item(ns) indexado(s)).`);
      return imported;
    } finally {
      this.syncBusy = false;
      this._emit();
    }
  }

  _scheduleAutoSync() {
    clearTimeout(this._syncTimer);
    if (this.config.syncAuto === false || !this.storage || !this.user) return;

    let delayMs = this._syncIntervalMinutes() * 60 * 1000;
    if (this.config.syncModo === 'horario') {
      const [h, m] = String(this.config.syncHorario || '03:00').split(':').map(Number);
      const now = new Date();
      const next = new Date(now);
      next.setHours(h || 3, m || 0, 0, 0);
      if (next <= now) next.setDate(next.getDate() + 1);
      delayMs = next.getTime() - now.getTime();
    }

    this._syncTimer = setTimeout(async () => {
      try { await this.syncNow(); } catch {}
      this._scheduleAutoSync();
    }, delayMs);
  }

  clearPreviewCache() {
    if (this.storage) this.storage.previewCache.clear();
    this.log('Cache de miniaturas e prévias limpo.');
    this._emit();
  }

  enableEncryption(password) {
    if (this.index.data.vault) {
      const key = unlockVault(this.index.data.vault, password);
      this.encryptionKey = key;
    } else {
      const rec = createVaultRecord(password);
      this.index.data.vault = rec.vault;
      this.index.save();
      this.encryptionKey = rec.key;
    }
    this.config.cifrar = true;
    this.config.encryptionKey = this.encryptionKey.toString('base64');
    this.saveConfig(this.config);
    this.log('Criptografia AES-256 ativada para novos envios.');
    this._emit();
  }

  disableEncryption() {
    this.config.cifrar = false;
    this.saveConfig(this.config);
    this.log('Criptografia desativada para novos envios (arquivos já cifrados seguem legíveis).');
    this._emit();
  }

  unlockEncryption(password) {
    const key = unlockVault(this.index.data.vault, password);
    this.encryptionKey = key;
    this.config.encryptionKey = key.toString('base64');
    this.config.cifrar = true;
    this.saveConfig(this.config);
    this.log('Criptografia desbloqueada com sucesso.');
    this._emit();
  }

  changeEncryptionPassword(currentPwd, newPwd) {
    unlockVault(this.index.data.vault, currentPwd);
    const rec = createVaultRecord(newPwd);
    this.index.data.vault = rec.vault;
    this.index.save();
    this.encryptionKey = rec.key;
    this.config.encryptionKey = rec.key.toString('base64');
    this.saveConfig(this.config);
    this.log('Senha de criptografia alterada.');
    this._emit();
  }

  async logout() {
    await this.unmount();
    clearTimeout(this._syncTimer);
    clearTimeout(this._backupTimer);
    if (this.storage) {
      await this.storage.disconnect();
      this.storage = null;
    }
    this.user = null;
    this.config.session = '';
    this.config.channel = null;
    this.config.lastBackupMsgId = null;
    this.config.encryptionKey = '';
    this.config.cifrar = false;
    this.encryptionKey = null;
    this.saveConfig(this.config);
    this.status = this._apiCredentials() ? 'desconectado' : 'sem_api';
    this.log('Sessão encerrada.');
    this._emit();
  }

  async shutdown() {
    clearTimeout(this._syncTimer);
    clearTimeout(this._backupTimer);
    await this.unmount();
    if (this.storage) {
      await this.storage.disconnect();
      this.storage = null;
    }
  }
}

module.exports = { CoreEngine };
