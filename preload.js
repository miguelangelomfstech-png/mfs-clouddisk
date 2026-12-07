'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const call = async (channel, ...args) => {
  const res = await ipcRenderer.invoke(channel, ...args);
  if (!res || !res.ok) {
    throw new Error((res && res.error) || 'Falha na operação');
  }
  return res.data;
};

contextBridge.exposeInMainWorld('mfsCloud', {
  estado: () => call('estado'),
  salvarApi: (creds) => call('salvarApi', creds),
  limparApi: () => call('limparApi'),
  qrIniciar: () => call('qrIniciar'),
  qrCancelar: () => call('qrCancelar'),
  enviarCodigo: (phone) => call('enviarCodigo', phone),
  entrarCodigo: (code) => call('entrarCodigo', code),
  enviarSenha2FA: (pwd) => call('enviarSenha2FA', pwd),
  montar: (letter) => call('montar', letter),
  desmontar: () => call('desmontar'),
  abrirUnidade: () => call('abrirUnidade'),
  letras: () => call('letras'),
  backup: () => call('backup'),
  conversas: () => call('conversas'),
  salvarSync: (payload) => call('salvarSync', payload),
  sincronizar: () => call('sincronizar'),
  limparPrevias: () => call('limparPrevias'),
  abrirDados: () => call('abrirDados'),
  abrirTelegramApps: () => call('abrirTelegramApps'),
  sair: () => call('sair'),
  opcoes: () => call('opcoes'),
  salvarOpcoes: (o) => call('salvarOpcoes', o),
  escolherPastaCache: () => call('escolherPastaCache'),
  cifraLigar: (pwd) => call('cifraLigar', pwd),
  cifraDesligar: () => call('cifraDesligar'),
  cifraDesbloquear: (pwd) => call('cifraDesbloquear', pwd),
  cifraTrocar: (curr, next) => call('cifraTrocar', curr, next),
  onState: (cb) => ipcRenderer.on('estado', (_e, data) => cb(data)),
  onError: (cb) => ipcRenderer.on('erro', (_e, msg) => cb(msg)),
});
