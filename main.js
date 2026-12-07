'use strict';

const { app, BrowserWindow, ipcMain, Tray, Menu, shell, safeStorage, nativeImage, dialog } = require('electron');
const path = require('path');
const { ConfigStore } = require('./src/config-store');
const { CoreEngine } = require('./src/core-engine');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

const dataDir = path.join(app.getPath('userData'), 'dados');
const rclonePath = app.isPackaged
  ? path.join(process.resourcesPath, 'vendor', 'rclone.exe')
  : path.join(__dirname, 'vendor', 'rclone.exe');
const iconPath = path.join(__dirname, 'assets', 'icon.ico');

let win = null;
let tray = null;
let engine = null;
let configStore = null;
let config = {};
let quitting = false;

function sendToRenderer(channel, payload) {
  if (win && !win.isDestroyed()) {
    win.webContents.send(channel, payload);
  }
}

function translateError(err) {
  const msg = (err && (err.errorMessage || err.message)) || String(err || 'Erro desconhecido');
  const map = {
    PHONE_NUMBER_INVALID: 'Número de telefone inválido. Use o formato internacional, ex.: +55 11 99999-9999.',
    PHONE_CODE_INVALID: 'Código de verificação incorreto.',
    PHONE_CODE_EXPIRED: 'O código expirou. Solicite um novo código.',
    PASSWORD_HASH_INVALID: 'Senha de verificação em duas etapas incorreta.',
    API_ID_INVALID: 'api_id ou api_hash inválido. Confira suas credenciais em my.telegram.org.',
    API_HASH_INVALID: 'api_hash inválido. Confira suas credenciais em my.telegram.org.',
    FLOOD_WAIT: 'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.',
    PHONE_NUMBER_BANNED: 'Este número está bloqueado pelo Telegram.',
  };
  for (const key of Object.keys(map)) {
    if (msg.includes(key)) return map[key];
  }
  return msg;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1020,
    height: 680,
    minWidth: 780,
    minHeight: 540,
    backgroundColor: '#f3f3f3',
    title: 'MFS CloudDisk',
    icon: iconPath,
    autoHideMenuBar: true,
    show: !process.argv.includes('--oculto'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());

  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    if (!config.trayHintShown && tray) {
      tray.displayBalloon({
        title: 'MFS CloudDisk',
        content: 'O aplicativo continua em execução na bandeja do sistema com a unidade montada.',
        iconType: 'info',
      });
      config.trayHintShown = true;
      configStore.save(config);
    }
  });
}

function updateTray(state) {
  if (!tray) return;
  const m = state && state.mounted;
  tray.setToolTip(m ? `MFS CloudDisk: unidade ${m.letter}: montada` : 'MFS CloudDisk');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Abrir MFS CloudDisk', click: () => { if (win) { win.show(); win.focus(); } } },
      m
        ? { label: `Abrir unidade ${m.letter}:`, click: () => shell.openPath(`${m.letter}:\\`) }
        : { label: 'Montar unidade', enabled: !!(state && state.status === 'conectado'), click: () => doMount().catch(() => {}) },
      m ? { label: 'Desmontar unidade', click: () => engine.unmount().catch(() => {}) } : { type: 'separator' },
      { type: 'separator' },
      { label: 'Sair', click: () => quitApp() },
    ])
  );
}

async function doMount(letter) {
  if (engine.mounter.letter) return engine.state();
  return engine.mount(letter);
}

async function quitApp() {
  const busy = engine && engine.webdav && [...engine.webdav.active.values()].some((a) => a.type === 'enviando');
  if (busy && win) {
    const res = await dialog.showMessageBox(win, {
      type: 'warning',
      buttons: ['Aguardar', 'Sair mesmo assim'],
      defaultId: 0,
      cancelId: 0,
      title: 'Envio em andamento',
      message: 'Há arquivos sendo enviados para o Telegram neste momento. Se sair agora, o envio será interrompido.',
    });
    if (res.response === 0) return;
  }
  quitting = true;
  try { await engine.shutdown(); } catch {}
  app.quit();
}

app.whenReady().then(async () => {
  app.setAppUserModelId('com.mfstech.clouddisk');
  configStore = new ConfigStore({
    dataDir,
    safeStorage,
    appVersion: app.getVersion(),
    isPackaged: app.isPackaged,
  });
  config = configStore.load();

  engine = new CoreEngine({
    dataDir,
    rclonePath,
    config,
    saveConfig: (c) => { config = c; configStore.save(c); },
    log: (line) => { console.log(line); configStore.log(line); },
    onState: (s) => { sendToRenderer('estado', s); updateTray(s); },
  });

  engine.onLoggedIn = () => {
    if (config.autoMount !== false) {
      doMount()
        .then(() => engine.refreshLetters())
        .catch((err) => {
          engine.log('Erro ao montar automaticamente:', translateError(err));
          sendToRenderer('erro', translateError(err));
        });
    }
  };

  createWindow();
  tray = new Tray(nativeImage.createFromPath(iconPath));
  tray.on('click', () => { if (win) { win.show(); win.focus(); } });
  updateTray(engine.state());
  engine.refreshLetters();

  try {
    await engine.resume();
  } catch (err) {
    engine.log('Não foi possível reconectar:', translateError(err));
  }
  engine.refreshLetters();
});

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
});

app.on('before-quit', (e) => {
  if (!quitting) {
    e.preventDefault();
    quitApp();
  }
});

const wrap = (fn) => async (_e, ...args) => {
  try {
    return { ok: true, data: await fn(...args) };
  } catch (err) {
    const msg = translateError(err);
    if (engine) engine.log('Erro:', msg);
    return { ok: false, error: msg };
  }
};

ipcMain.handle('estado', wrap(async () => engine.state()));
ipcMain.handle('salvarApi', wrap(({ apiId, apiHash }) => engine.setApiCredentials(apiId, apiHash)));
ipcMain.handle('limparApi', wrap(async () => {
  await engine.logout();
  config.apiId = '';
  config.apiHash = '';
  configStore.save(config);
  engine.status = 'sem_api';
  engine._emit();
  return engine.state();
}));
ipcMain.handle('qrIniciar', wrap(() => {
  engine.startQrLogin().catch((err) => sendToRenderer('erro', translateError(err)));
  return true;
}));
ipcMain.handle('qrCancelar', wrap(() => engine.cancelQrLogin()));
ipcMain.handle('enviarCodigo', wrap((phone) => engine.sendPhoneCode(phone)));
ipcMain.handle('entrarCodigo', wrap((code) => engine.submitPhoneCode(code)));
ipcMain.handle('enviarSenha2FA', wrap((pwd) => engine.submit2FAPassword(pwd)));
ipcMain.handle('montar', wrap((letter) => doMount(letter)));
ipcMain.handle('desmontar', wrap(() => engine.unmount()));
ipcMain.handle('abrirUnidade', wrap(() => {
  if (engine.mounter.letter) return shell.openPath(`${engine.mounter.letter}:\\`);
  return false;
}));
ipcMain.handle('letras', wrap(() => engine.refreshLetters()));
ipcMain.handle('backup', wrap(() => engine.backupIndexNow()));
ipcMain.handle('conversas', wrap(() => engine.listDialogs()));
ipcMain.handle('salvarSync', wrap((payload) => engine.saveSyncSettings(payload)));
ipcMain.handle('sincronizar', wrap(() => engine.syncNow()));
ipcMain.handle('limparPrevias', wrap(() => engine.clearPreviewCache()));
ipcMain.handle('abrirDados', wrap(() => shell.openPath(dataDir)));
ipcMain.handle('abrirTelegramApps', wrap(() => shell.openExternal('https://my.telegram.org/apps')));
ipcMain.handle('sair', wrap(() => engine.logout()));

ipcMain.handle('opcoes', wrap(() => ({
  autoMount: config.autoMount !== false,
  autoStart: app.getLoginItemSettings().openAtLogin,
  modoEnvio: config.modoEnvio === 'cache' ? 'cache' : 'direto',
  cacheSizeGB: config.cacheSizeGB || 10,
  cachePreviasMB: engine._previewLimitMB(),
  miniaturas: config.miniaturas !== false,
  pastaCache: engine._cacheBaseDir(),
  pastaCachePadrao: !config.pastaCache,
})));

ipcMain.handle('salvarOpcoes', wrap(async (o) => {
  let needsRemount = false;
  if ('autoMount' in o) config.autoMount = !!o.autoMount;
  if ('autoStart' in o) {
    app.setLoginItemSettings({
      openAtLogin: !!o.autoStart,
      path: process.execPath,
      args: ['--oculto'],
    });
  }
  if ('cacheSizeGB' in o) {
    config.cacheSizeGB = Math.max(1, Math.min(500, Number(o.cacheSizeGB) || 10));
    if (config.modoEnvio === 'cache') needsRemount = true;
  }
  if ('modoEnvio' in o) {
    const nextMode = o.modoEnvio === 'cache' ? 'cache' : 'direto';
    if ((config.modoEnvio === 'cache' ? 'cache' : 'direto') !== nextMode) needsRemount = true;
    config.modoEnvio = nextMode;
  }
  if ('pastaCache' in o) {
    const nextDir = o.pastaCache || '';
    if ((config.pastaCache || '') !== nextDir) {
      config.pastaCache = nextDir || undefined;
      if (config.modoEnvio === 'cache') needsRemount = true;
    }
  }
  if ('miniaturas' in o) {
    config.miniaturas = !!o.miniaturas;
    engine.preloader.setEnabled(config.miniaturas);
  }
  if ('cachePreviasMB' in o) {
    config.cachePreviasMB = Math.max(0, Math.min(102400, Math.round(Number(o.cachePreviasMB) || 0)));
    if (engine.storage) engine.storage.previewCache.setLimitMB(config.cachePreviasMB);
  }

  configStore.save(config);

  if (needsRemount && engine.mounter.letter) {
    const busy = engine.webdav && [...engine.webdav.active.values()].some((a) => a.type === 'enviando');
    if (busy) return { remount: 'deferred' };
    const letter = engine.mounter.letter;
    await engine.unmount();
    await doMount(letter);
    return { remount: 'done' };
  }
  return { remount: 'none' };
}));

ipcMain.handle('escolherPastaCache', wrap(async () => {
  const res = await dialog.showOpenDialog(win, {
    title: 'Escolher pasta de cache do MFS CloudDisk',
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: engine._cacheBaseDir(),
  });
  if (res.canceled || !res.filePaths[0]) return null;
  const chosen = res.filePaths[0];
  if (engine.mounter.letter && chosen.toUpperCase().startsWith(engine.mounter.letter + ':')) {
    throw new Error('A pasta de cache não pode ficar dentro da unidade montada.');
  }
  return path.join(chosen, 'MFS-CloudDisk-cache');
}));

ipcMain.handle('cifraLigar', wrap((pwd) => engine.enableEncryption(pwd)));
ipcMain.handle('cifraDesligar', wrap(() => engine.disableEncryption()));
ipcMain.handle('cifraDesbloquear', wrap((pwd) => engine.unlockEncryption(pwd)));
ipcMain.handle('cifraTrocar', wrap((curr, next) => engine.changeEncryptionPassword(curr, next)));
