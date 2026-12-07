'use strict';

const api = window.mfsCloud;

const el = (id) => document.getElementById(id);

let currentState = null;
let loadedDialogs = [];
let optionsLoaded = false;
let cryptoAction = 'enable';

function showToast(msg, isError = false) {
  const banner = el('toast-banner');
  el('toast-text').textContent = msg;
  banner.classList.toggle('is-error', isError);
  banner.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => banner.classList.add('hidden'), 6000);
}

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let idx = 0;
  while (v >= 1024 && idx < units.length - 1) {
    v /= 1024;
    idx++;
  }
  return `${v.toFixed(v >= 10 ? 1 : 2)} ${units[idx]}`;
}

function showTopView(name) {
  el('view-api').classList.toggle('hidden', name !== 'api');
  el('view-login').classList.toggle('hidden', name !== 'login');
  el('view-main').classList.toggle('hidden', name !== 'main');
}

function switchTab(tabName) {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((sec) => {
    const active = sec.id === `tab-${tabName}`;
    sec.classList.toggle('active', active);
    sec.classList.toggle('hidden', !active);
  });
  if (tabName === 'opcoes' && !optionsLoaded) {
    loadOptionsForm();
  }
}

function renderDialogs() {
  const container = el('dialogs-container');
  const query = el('input-search-dialogs').value.trim().toLowerCase();
  const filtered = loadedDialogs.filter((d) => d.title.toLowerCase().includes(query));

  if (!loadedDialogs.length) {
    container.innerHTML = '<p class="empty-state">Clique em "Carregar conversas" para listar Mensagens Salvas, grupos e canais da sua conta.</p>';
    return;
  }
  if (!filtered.length) {
    container.innerHTML = '<p class="empty-state">Nenhuma conversa encontrada com esse filtro.</p>';
    return;
  }

  const kindLabel = {
    saved: 'Mensagens Salvas',
    channel: 'Canal',
    group: 'Grupo',
    user: 'Contato',
    chat: 'Conversa',
  };

  container.innerHTML = '';
  for (const d of filtered) {
    const row = document.createElement('label');
    row.className = 'dialog-item';

    const left = document.createElement('span');
    left.className = 'checkbox-row';

    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.checked = !!d.enabled;
    chk.addEventListener('change', () => {
      d.enabled = chk.checked;
    });

    const title = document.createElement('span');
    title.textContent = d.title;

    left.appendChild(chk);
    left.appendChild(title);

    const tag = document.createElement('span');
    tag.className = 'dialog-tag';
    tag.textContent = kindLabel[d.kind] || 'Conversa';

    row.appendChild(left);
    row.appendChild(tag);
    container.appendChild(row);
  }
}

async function loadOptionsForm() {
  try {
    const opts = await api.opcoes();
    el('opt-autostart').checked = !!opts.autoStart;
    el('opt-automount').checked = !!opts.autoMount;
    el('opt-thumbnails').checked = !!opts.miniaturas;
    el('opt-cache-gb').value = opts.cacheSizeGB || 10;
    el('opt-preview-mb').value = opts.cachePreviasMB != null ? opts.cachePreviasMB : 1024;
    el('opt-cache-dir').value = opts.pastaCache || '';
    document.querySelectorAll('input[name="upload-mode"]').forEach((r) => {
      r.checked = r.value === (opts.modoEnvio === 'cache' ? 'cache' : 'direto');
    });
    optionsLoaded = true;
  } catch (err) {
    showToast(err.message, true);
  }
}

function renderState(s) {
  currentState = s;

  if (s.status === 'sem_api') {
    showTopView('api');
    return;
  }

  const isAuthScreen = ['desconectado', 'aguardando_qr', 'aguardando_codigo', 'aguardando_senha'].includes(s.status);
  if (isAuthScreen) {
    showTopView('login');
    el('form-2fa').classList.toggle('hidden', s.status !== 'aguardando_senha');
    if (s.status === 'aguardando_qr') {
      el('tab-qr').classList.add('active');
      el('tab-phone').classList.remove('active');
      el('panel-qr').classList.remove('hidden');
      el('panel-phone').classList.add('hidden');
      if (s.qrDataUrl) {
        el('qr-image').src = s.qrDataUrl;
        el('qr-image').classList.remove('hidden');
        el('qr-loading').classList.add('hidden');
      } else {
        el('qr-image').classList.add('hidden');
        el('qr-loading').classList.remove('hidden');
      }
    }
    if (s.status === 'desconectado' && !el('panel-qr').classList.contains('hidden') && !renderState._qrAutoStarted) {
      renderState._qrAutoStarted = true;
      api.qrIniciar().catch((err) => showToast(err.message, true));
    }
    return;
  }

  renderState._qrAutoStarted = false;
  showTopView('main');

  // Barra lateral: status
  const dot = el('status-dot');
  dot.className = 'status-dot';
  if (s.mounted) {
    dot.classList.add('ok');
    el('status-label').textContent = `Unidade ${s.mounted.letter}: montada`;
  } else if (s.status === 'reconectando') {
    dot.classList.add('warn');
    el('status-label').textContent = 'Reconectando...';
  } else if (s.status === 'conectado') {
    dot.classList.add('ok');
    el('status-label').textContent = 'Conectado';
  } else {
    dot.classList.add('err');
    el('status-label').textContent = 'Desconectado';
  }

  if (s.user) {
    const name = [s.user.firstName, s.user.lastName].filter(Boolean).join(' ') || s.user.username || s.user.phone;
    el('user-caption').textContent = name;
  }

  // Letras disponíveis
  const sel = el('select-letter');
  const letters = s.freeLetters && s.freeLetters.length ? s.freeLetters : ['T'];
  sel.innerHTML = '';
  for (const l of letters) {
    const opt = document.createElement('option');
    opt.value = l;
    opt.textContent = `${l}:`;
    if (l === (s.mounted ? s.mounted.letter : s.letter)) opt.selected = true;
    sel.appendChild(opt);
  }
  sel.disabled = !!s.mounted;
  el('btn-mount').disabled = !!s.mounted || !s.winfspInstalled || s.status === 'reconectando';
  el('btn-unmount').disabled = !s.mounted;
  el('btn-open-drive').disabled = !s.mounted;
  el('winfsp-warning').classList.toggle('hidden', !!s.winfspInstalled);

  // Métricas reais
  el('stat-files').textContent = String(s.stats ? s.stats.files : 0);
  el('stat-folders').textContent = String(s.stats ? s.stats.folders : 0);
  el('stat-size').textContent = formatBytes(s.stats ? s.stats.totalBytes : 0);
  el('stat-cache').textContent = formatBytes(s.previewCache ? s.previewCache.bytes : 0);

  // Atividades em andamento
  const actBox = el('activity-list');
  if (!s.activity || !s.activity.length) {
    actBox.innerHTML = '<p class="empty-state">Nenhuma transferência ativa no momento. Copie ou abra arquivos pela unidade virtual para acompanhar aqui.</p>';
  } else {
    actBox.innerHTML = '';
    for (const item of s.activity) {
      const row = document.createElement('div');
      row.className = 'activity-row';
      const pct = item.total > 0 ? Math.min(100, Math.round((item.done / item.total) * 100)) : 0;
      const left = document.createElement('span');
      left.textContent = `${item.type === 'enviando' ? 'Enviando' : 'Baixando'}: ${item.name}`;
      const right = document.createElement('strong');
      right.textContent = `${pct}% (${formatBytes(item.done)} / ${formatBytes(item.total)})`;
      row.appendChild(left);
      row.appendChild(right);
      actBox.appendChild(row);
    }
  }

  // Sincronização
  if (s.sync) {
    el('chk-sync-auto').checked = !!s.sync.auto;
    el('select-sync-mode').value = s.sync.mode || 'intervalo';
    el('input-sync-interval').value = s.sync.intervalMin || 15;
    el('input-sync-time').value = s.sync.time || '03:00';
    el('wrap-sync-interval').classList.toggle('hidden', s.sync.mode === 'horario');
    el('wrap-sync-time').classList.toggle('hidden', s.sync.mode !== 'horario');
    el('btn-run-sync').disabled = !!s.sync.busy;
    el('btn-sync-quick').disabled = !!s.sync.busy;
    const lastText = s.sync.lastSyncAt
      ? `Última sincronização: ${new Date(s.sync.lastSyncAt).toLocaleTimeString('pt-BR')}`
      : `${s.sync.selectedCount} conversa(s) selecionada(s).`;
    el('sync-status-text').textContent = s.sync.busy ? 'Sincronizando conversas...' : lastText;
  }

  // Criptografia
  if (s.encryption) {
    const enc = s.encryption;
    el('btn-crypto-enable').classList.toggle('hidden', enc.enabled || enc.needsPassword);
    el('btn-crypto-unlock').classList.toggle('hidden', !enc.needsPassword);
    el('btn-crypto-disable').classList.toggle('hidden', !enc.enabled);
    el('btn-crypto-change').classList.toggle('hidden', !enc.vaultExists || !enc.unlocked);
    if (enc.enabled) {
      el('crypto-status-text').textContent = 'Ativada: novos arquivos são cifrados em AES-256-GCM antes do envio.';
    } else if (enc.needsPassword) {
      el('crypto-status-text').textContent = 'Cofre bloqueado: informe sua senha para ler ou enviar arquivos cifrados.';
    } else {
      el('crypto-status-text').textContent = 'Desativada: arquivos são enviados sem camada extra de criptografia.';
    }
  }

  // Registro
  if (Array.isArray(s.log)) {
    el('log-output').textContent = s.log.length ? s.log.join('\n') : 'Aguardando eventos do sistema...';
  }
}

function openCryptoModal(action) {
  cryptoAction = action;
  el('modal-crypto-error').classList.add('hidden');
  el('input-crypto-current').value = '';
  el('input-crypto-pwd').value = '';
  const titles = {
    enable: 'Ativar criptografia AES-256',
    unlock: 'Desbloquear criptografia',
    change: 'Alterar senha de criptografia',
  };
  el('modal-crypto-title').textContent = titles[action] || 'Criptografia';
  el('wrap-crypto-current').classList.toggle('hidden', action !== 'change');
  el('modal-crypto').classList.remove('hidden');
  el('input-crypto-pwd').focus();
}

function closeCryptoModal() {
  el('modal-crypto').classList.add('hidden');
}

// Eventos iniciais
el('toast-close').addEventListener('click', () => el('toast-banner').classList.add('hidden'));

el('btn-open-my-tg').addEventListener('click', () => api.abrirTelegramApps().catch((e) => showToast(e.message, true)));

el('form-api').addEventListener('submit', async (e) => {
  e.preventDefault();
  el('api-error').classList.add('hidden');
  try {
    const s = await api.salvarApi({
      apiId: el('input-api-id').value,
      apiHash: el('input-api-hash').value,
    });
    renderState(s);
  } catch (err) {
    el('api-error').textContent = err.message;
    el('api-error').classList.remove('hidden');
  }
});

el('btn-change-api').addEventListener('click', async () => {
  try {
    await api.qrCancelar();
    const s = await api.limparApi();
    renderState(s);
  } catch (err) {
    showToast(err.message, true);
  }
});

el('tab-qr').addEventListener('click', () => {
  el('tab-qr').classList.add('active');
  el('tab-qr').setAttribute('aria-selected', 'true');
  el('tab-phone').classList.remove('active');
  el('tab-phone').setAttribute('aria-selected', 'false');
  el('panel-qr').classList.remove('hidden');
  el('panel-phone').classList.add('hidden');
  api.qrIniciar().catch((err) => showToast(err.message, true));
});

el('tab-phone').addEventListener('click', () => {
  el('tab-phone').classList.add('active');
  el('tab-phone').setAttribute('aria-selected', 'true');
  el('tab-qr').classList.remove('active');
  el('tab-qr').setAttribute('aria-selected', 'false');
  el('panel-phone').classList.remove('hidden');
  el('panel-qr').classList.add('hidden');
  api.qrCancelar().catch(() => {});
});

el('btn-qr-refresh').addEventListener('click', () => {
  el('qr-image').classList.add('hidden');
  el('qr-loading').classList.remove('hidden');
  api.qrIniciar().catch((err) => showToast(err.message, true));
});

el('form-phone').addEventListener('submit', async (e) => {
  e.preventDefault();
  el('login-error').classList.add('hidden');
  try {
    const normalized = await api.enviarCodigo(el('input-phone').value);
    el('code-sent-info').textContent = `Código enviado para ${normalized}.`;
    el('form-phone').classList.add('hidden');
    el('form-code').classList.remove('hidden');
  } catch (err) {
    el('login-error').textContent = err.message;
    el('login-error').classList.remove('hidden');
  }
});

el('btn-back-phone').addEventListener('click', () => {
  el('form-code').classList.add('hidden');
  el('form-phone').classList.remove('hidden');
});

el('form-code').addEventListener('submit', async (e) => {
  e.preventDefault();
  el('login-error').classList.add('hidden');
  try {
    const res = await api.entrarCodigo(el('input-code').value);
    if (res && res.needPassword) {
      el('form-code').classList.add('hidden');
      el('form-2fa').classList.remove('hidden');
    }
  } catch (err) {
    el('login-error').textContent = err.message;
    el('login-error').classList.remove('hidden');
  }
});

el('form-2fa').addEventListener('submit', async (e) => {
  e.preventDefault();
  el('login-error').classList.add('hidden');
  try {
    const s = await api.enviarSenha2FA(el('input-2fa').value);
    renderState(s);
  } catch (err) {
    el('login-error').textContent = err.message;
    el('login-error').classList.remove('hidden');
  }
});

// Navegação lateral
document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// Aba Unidade
el('btn-mount').addEventListener('click', async () => {
  try {
    await api.montar(el('select-letter').value);
    showToast(`Unidade ${el('select-letter').value}: montada com sucesso.`);
  } catch (err) {
    showToast(err.message, true);
  }
});

el('btn-unmount').addEventListener('click', async () => {
  try {
    await api.desmontar();
    showToast('Unidade desmontada.');
  } catch (err) {
    showToast(err.message, true);
  }
});

el('btn-open-drive').addEventListener('click', () => api.abrirUnidade().catch((e) => showToast(e.message, true)));
el('btn-backup-now').addEventListener('click', async () => {
  try {
    await api.backup();
    showToast('Backup do índice salvo no Telegram.');
  } catch (err) {
    showToast(err.message, true);
  }
});

const triggerSync = async () => {
  try {
    const count = await api.sincronizar();
    showToast(`Sincronização concluída (${count} novo(s) item(ns)).`);
  } catch (err) {
    showToast(err.message, true);
  }
};
el('btn-sync-quick').addEventListener('click', triggerSync);
el('btn-run-sync').addEventListener('click', triggerSync);

// Aba Sincronização
el('select-sync-mode').addEventListener('change', () => {
  const isHor = el('select-sync-mode').value === 'horario';
  el('wrap-sync-interval').classList.toggle('hidden', isHor);
  el('wrap-sync-time').classList.toggle('hidden', !isHor);
});

el('input-search-dialogs').addEventListener('input', renderDialogs);

el('btn-load-dialogs').addEventListener('click', async () => {
  el('dialogs-container').innerHTML = '<p class="empty-state">Carregando conversas da sua conta...</p>';
  try {
    loadedDialogs = await api.conversas();
    renderDialogs();
  } catch (err) {
    el('dialogs-container').innerHTML = `<p class="inline-error">Erro ao carregar conversas: ${err.message}</p>`;
  }
});

el('btn-save-sync').addEventListener('click', async () => {
  try {
    await api.salvarSync({
      chats: loadedDialogs.length ? loadedDialogs : undefined,
      auto: el('chk-sync-auto').checked,
      mode: el('select-sync-mode').value,
      intervalMin: Number(el('input-sync-interval').value),
      time: el('input-sync-time').value,
    });
    showToast('Preferências de sincronização salvas.');
  } catch (err) {
    showToast(err.message, true);
  }
});

// Aba Opções
el('btn-pick-cache').addEventListener('click', async () => {
  try {
    const chosen = await api.escolherPastaCache();
    if (chosen) el('opt-cache-dir').value = chosen;
  } catch (err) {
    showToast(err.message, true);
  }
});

el('btn-clear-previews').addEventListener('click', async () => {
  try {
    await api.limparPrevias();
    showToast('Cache de miniaturas e prévias limpo.');
  } catch (err) {
    showToast(err.message, true);
  }
});

el('btn-save-options').addEventListener('click', async () => {
  try {
    const selectedMode = document.querySelector('input[name="upload-mode"]:checked');
    const res = await api.salvarOpcoes({
      autoStart: el('opt-autostart').checked,
      autoMount: el('opt-automount').checked,
      miniaturas: el('opt-thumbnails').checked,
      modoEnvio: selectedMode ? selectedMode.value : 'direto',
      cacheSizeGB: Number(el('opt-cache-gb').value),
      cachePreviasMB: Number(el('opt-preview-mb').value),
      pastaCache: el('opt-cache-dir').value,
    });
    if (res && res.remount === 'deferred') {
      showToast('Opções salvas. A unidade será remontada quando o envio atual terminar.');
    } else {
      showToast('Opções salvas.');
    }
  } catch (err) {
    showToast(err.message, true);
  }
});

el('btn-crypto-enable').addEventListener('click', () => openCryptoModal('enable'));
el('btn-crypto-unlock').addEventListener('click', () => openCryptoModal('unlock'));
el('btn-crypto-change').addEventListener('click', () => openCryptoModal('change'));
el('btn-crypto-disable').addEventListener('click', async () => {
  try {
    await api.cifraDesligar();
    showToast('Criptografia desativada para novos envios.');
  } catch (err) {
    showToast(err.message, true);
  }
});

el('btn-crypto-cancel').addEventListener('click', closeCryptoModal);
el('modal-crypto').addEventListener('click', (e) => {
  if (e.target === el('modal-crypto')) closeCryptoModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !el('modal-crypto').classList.contains('hidden')) {
    closeCryptoModal();
  }
});

el('form-crypto').addEventListener('submit', async (e) => {
  e.preventDefault();
  el('modal-crypto-error').classList.add('hidden');
  try {
    const pwd = el('input-crypto-pwd').value;
    if (cryptoAction === 'enable') await api.cifraLigar(pwd);
    else if (cryptoAction === 'unlock') await api.cifraDesbloquear(pwd);
    else if (cryptoAction === 'change') await api.cifraTrocar(el('input-crypto-current').value, pwd);
    closeCryptoModal();
    showToast('Configuração de criptografia aplicada.');
  } catch (err) {
    el('modal-crypto-error').textContent = err.message;
    el('modal-crypto-error').classList.remove('hidden');
  }
});

el('btn-open-data').addEventListener('click', () => api.abrirDados().catch((e) => showToast(e.message, true)));
el('btn-open-data-log').addEventListener('click', () => api.abrirDados().catch((e) => showToast(e.message, true)));
el('btn-logout').addEventListener('click', async () => {
  try {
    await api.sair();
    loadedDialogs = [];
    renderDialogs();
    showToast('Sessão encerrada.');
  } catch (err) {
    showToast(err.message, true);
  }
});

api.onState(renderState);
api.onError((msg) => showToast(msg, true));

api.estado().then(renderState).catch((err) => showToast(err.message, true));
