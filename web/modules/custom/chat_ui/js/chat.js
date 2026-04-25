/**
 * @file chat.js
 * Chat UI – Vanilla JS SPA para el módulo Private Message de Drupal.
 *
 * Depende de drupalSettings.chatUi (inyectado por ChatController).
 * Usa Tailwind + DaisyUI (disponibles via el tema Artisan 2).
 */

(function (drupalSettings) {
  'use strict';

  // ── Config ─────────────────────────────────────────────────────────────────
  const cfg = drupalSettings.chatUi || {};
  const CURRENT_UID = cfg.currentUid;
  const POLL_MS = cfg.pollInterval || 5000;
  const BASE = cfg.basePath || '/';

  // ── Estado ─────────────────────────────────────────────────────────────────
  let activeThreadId = cfg.initialThread || 0;
  let threads = [];
  let pollTimer = null;
  let lastMessageTs = 0;       // Para polling incremental
  let selectedUsers = [];      // Para el modal de nuevo chat
  let userSearchTimer = null;

  // ── Referencias DOM ────────────────────────────────────────────────────────
  const $threadList      = document.getElementById('thread-list');
  const $messagesArea    = document.getElementById('messages-area');
  const $chatEmpty       = document.getElementById('chat-empty');
  const $chatHeader      = document.getElementById('chat-header');
  const $chatHeaderName  = document.getElementById('chat-header-name');
  const $chatHeaderInit  = document.getElementById('chat-header-initials');
  const $chatHeaderStat  = document.getElementById('chat-header-status');
  const $formWrap        = document.getElementById('message-form-wrap');
  const $msgInput        = document.getElementById('message-input');
  const $btnSend         = document.getElementById('btn-send');
  const $sidebarSearch   = document.getElementById('sidebar-search');
  const $btnNewChat      = document.getElementById('btn-new-chat');
  const $modalNewChat    = document.getElementById('modal-new-chat');
  const $userSearchInput = document.getElementById('user-search-input');
  const $userResults     = document.getElementById('user-search-results');
  const $selectedUsers   = document.getElementById('selected-users');
  const $newChatMsg      = document.getElementById('new-chat-message');
  const $btnSendNewChat  = document.getElementById('btn-send-new-chat');
  const $btnBack         = document.getElementById('btn-back');
  const $sidebar         = document.getElementById('chat-sidebar');
  const $chatMain        = document.getElementById('chat-main');

  // ── Notificaciones ─────────────────────────────────────────────────────────

  /** Solicita permiso de notificaciones del navegador tras interacción */
  function requestNotificationPermission() {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
  }

  /** Genera un sonido "ping" suave con Web Audio API (sin archivos externos) */
  function playNotificationSound() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const t   = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, t);
      osc.frequency.setValueAtTime(660, t + 0.1);
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.15, t + 0.02);
      gain.gain.setValueAtTime(0.15, t + 0.1);
      gain.gain.linearRampToValueAtTime(0, t + 0.4);
      osc.start(t);
      osc.stop(t + 0.4);
    } catch (_) {}
  }

  /** Muestra notificación del navegador si la pestaña no está enfocada */
  function showBrowserNotification(senderName, text) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (document.hasFocus()) return;
    const n = new Notification('Nuevo mensaje de ' + senderName, {
      body: text.length > 80 ? text.slice(0, 80) + '…' : text,
      icon: window.location.origin + '/favicon.ico',
      tag: 'chat-ui-message',
    });
    n.onclick = () => { window.focus(); n.close(); };
    setTimeout(() => n.close(), 5000);
  }

  // ── Utilidades ─────────────────────────────────────────────────────────────

  /** GET con credenciales de sesión Drupal */
  async function apiGet(url) {
    const res = await fetch(BASE + url, { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  /** POST JSON con token CSRF de Drupal */
  async function apiPost(url, body) {
    // Obtener CSRF token de Drupal (requerido para POST)
    const token = await fetch(BASE + 'session/token', { credentials: 'same-origin' })
      .then(r => r.text())
      .catch(() => '');

    const res = await fetch(BASE + url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': token,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  /** Escapa HTML para prevenir XSS */
  function esc(str) {
    const d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
  }

  /** Genera un color de avatar determinista a partir del UID */
  function avatarColor(uid) {
    const colors = [
      'bg-primary', 'bg-secondary', 'bg-accent',
      'bg-info', 'bg-success', 'bg-warning', 'bg-error',
    ];
    return colors[uid % colors.length];
  }

  // ── Renderizado de hilos ────────────────────────────────────────────────────

  function renderThreadList(list) {
    if (!list.length) {
      $threadList.innerHTML =
        '<li class="text-center text-sm text-base-content/40 py-10" id="threads-empty-state">No tienes conversaciones aún</li>';
      return;
    }

    $threadList.innerHTML = list.map(t => {
      const isActive = t.id === activeThreadId;
      const otherMember = t.members.find(m => m.uid !== CURRENT_UID);
      const initials = otherMember ? otherMember.initials : t.title.slice(0, 2).toUpperCase();
      const color = avatarColor(otherMember ? otherMember.uid : t.id);

      return `
        <li>
          <button
            data-thread="${t.id}"
            class="thread-item w-full flex items-center gap-3 px-4 py-3 text-left
                   hover:bg-base-300 transition-colors
                   ${isActive ? 'bg-base-300 font-semibold' : ''}">
            <div class="avatar placeholder shrink-0">
              <div class="${color} text-white rounded-full w-11 h-11 text-sm font-bold flex items-center justify-center">
                <span>${esc(initials)}</span>
              </div>
            </div>
            <div class="flex-1 min-w-0">
              <div class="flex items-center justify-between">
                <span class="truncate text-sm">${esc(t.title)}</span>
                <span class="text-xs text-base-content/50 shrink-0 ml-2">${esc(t.last_time_human)}</span>
              </div>
              <div class="flex items-center justify-between mt-0.5">
                <span class="truncate text-xs text-base-content/50">${esc(t.last_message)}</span>
                ${t.unread > 0
                  ? `<span class="badge badge-primary badge-sm shrink-0 ml-2">${t.unread}</span>`
                  : ''}
              </div>
            </div>
          </button>
        </li>`;
    }).join('');

    // Eventos click en cada hilo
    $threadList.querySelectorAll('.thread-item').forEach(btn => {
      btn.addEventListener('click', () => openThread(Number(btn.dataset.thread)));
    });
  }

  // ── Renderizado de mensajes ─────────────────────────────────────────────────

  function renderMessage(msg) {
    const isMine = msg.is_mine;
    const color = avatarColor(msg.owner_id);

    return `
      <div class="flex items-end gap-2 ${isMine ? 'flex-row-reverse' : 'flex-row'} group">
        ${!isMine ? `
          <div class="avatar placeholder shrink-0 self-end mb-1">
            <div class="${color} text-white rounded-full w-7 h-7 text-xs font-bold flex items-center justify-center">
              <span>${esc(msg.owner_initials)}</span>
            </div>
          </div>` : ''}
        <div class="max-w-[70%] flex flex-col ${isMine ? 'items-end' : 'items-start'}">
          ${!isMine ? `<span class="text-xs text-base-content/50 mb-0.5 ml-1">${esc(msg.owner_name)}</span>` : ''}
          <div class="
            px-3 py-2 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap break-words
            ${isMine
              ? 'bg-primary text-primary-content rounded-br-sm'
              : 'bg-base-300 text-base-content rounded-bl-sm'}
          ">${esc(msg.text)}</div>
          <span class="text-[10px] text-base-content/40 mt-0.5 px-1
            opacity-0 group-hover:opacity-100 transition-opacity">
            ${esc(msg.time_human)}
          </span>
        </div>
      </div>`;
  }

  /** Añade mensajes al área y hace scroll al final */
  function appendMessages(msgs, scrollToBottom = true, isNewPoll = false) {
    if (!msgs.length) return;
    let hasIncoming = false;
    let lastIncoming = null;
    msgs.forEach(msg => {
      const div = document.createElement('div');
      div.dataset.msgId = msg.id;
      div.innerHTML = renderMessage(msg);
      $messagesArea.appendChild(div.firstElementChild);
      if (msg.timestamp > lastMessageTs) {
        lastMessageTs = msg.timestamp;
      }
      if (isNewPoll && !msg.is_mine) {
        hasIncoming = true;
        lastIncoming = msg;
      }
    });
    if (scrollToBottom) {
      $messagesArea.scrollTop = $messagesArea.scrollHeight;
    }
    if (hasIncoming && lastIncoming) {
      playNotificationSound();
      showBrowserNotification(lastIncoming.owner_name, lastIncoming.text);
    }
  }

  // ── Abrir hilo ──────────────────────────────────────────────────────────────

  async function openThread(threadId) {
    activeThreadId = threadId;
    lastMessageTs = 0;

    // Mobile: ocultar sidebar, mostrar chat
    $sidebar.classList.add('hidden', 'md:flex');
    $chatMain.classList.remove('hidden');

    // Mostrar / ocultar elementos
    $chatEmpty.classList.add('hidden');
    $chatHeader.classList.remove('hidden');
    $chatHeader.classList.add('flex');
    $messagesArea.classList.remove('hidden');
    $messagesArea.classList.add('flex');
    $formWrap.classList.remove('hidden');
    $formWrap.classList.add('flex');

    // Cabecera del hilo
    const thread = threads.find(t => t.id === threadId);
    if (thread) {
      const other = thread.members.find(m => m.uid !== CURRENT_UID);
      $chatHeaderName.textContent = thread.title;
      $chatHeaderInit.textContent = other ? other.initials : thread.title.slice(0, 2).toUpperCase();
      $chatHeaderInit.closest('div').className =
        `${avatarColor(other ? other.uid : threadId)} text-white rounded-full w-10 h-10 text-sm font-bold flex items-center justify-center`;
      $chatHeaderStat.textContent = '';
    }

    // Resaltar hilo activo
    $threadList.querySelectorAll('.thread-item').forEach(btn => {
      const isActive = Number(btn.dataset.thread) === threadId;
      btn.classList.toggle('bg-base-300', isActive);
      btn.classList.toggle('font-semibold', isActive);
    });

    // Limpiar mensajes anteriores y cargar nuevos
    $messagesArea.innerHTML = `
      <div class="flex justify-center py-4">
        <span class="loading loading-dots loading-sm text-base-content/30"></span>
      </div>`;

    try {
      const data = await apiGet(`api/chat/thread/${threadId}/messages`);
      $messagesArea.innerHTML = '';
      appendMessages(data.messages);
      // Marcar como leído
      await apiPost(`api/chat/thread/${threadId}/read`, {});
      // Resetear badge en el hilo
      if (thread) thread.unread = 0;
      renderThreadList(threads);
    } catch (e) {
      $messagesArea.innerHTML =
        '<p class="text-center text-error text-sm py-4">Error al cargar mensajes.</p>';
    }

    // Iniciar polling
    clearInterval(pollTimer);
    pollTimer = setInterval(() => pollNewMessages(threadId), POLL_MS);

    // Foco al input
    $msgInput.focus();

    // Actualizar URL sin recargar
    history.pushState({}, '', `${BASE}chat/${threadId}`);
  }

  // ── Polling de nuevos mensajes ──────────────────────────────────────────────

  async function pollNewMessages(threadId) {
    if (threadId !== activeThreadId) return;
    try {
      const data = await apiGet(
        `api/chat/thread/${threadId}/messages?since=${lastMessageTs}`
      );
      if (data.messages.length) {
        appendMessages(data.messages, true, true);
        await apiPost(`api/chat/thread/${threadId}/read`, {});
        // Refrescar lista de hilos para actualizar badges / últimos mensajes
        await loadThreads(false);
      }
    } catch (_) { /* silencioso */ }
  }

  // ── Cargar lista de hilos ───────────────────────────────────────────────────

  async function loadThreads(openInitial = true) {
    try {
      threads = await apiGet('api/chat/threads');
      applySearch($sidebarSearch.value);
      if (openInitial && activeThreadId && !pollTimer) {
        openThread(activeThreadId);
      }
    } catch (_) {
      $threadList.innerHTML =
        '<li class="text-center text-sm text-error py-6">Error al cargar conversaciones</li>';
    }
  }

  /** Filtra hilos en sidebar según texto de búsqueda */
  function applySearch(q) {
    const filtered = q
      ? threads.filter(t => t.title.toLowerCase().includes(q.toLowerCase()))
      : threads;
    renderThreadList(filtered);
  }

  // ── Enviar mensaje ──────────────────────────────────────────────────────────

  async function sendMessage() {
    const text = $msgInput.value.trim();
    if (!text || !activeThreadId) return;

    $msgInput.value = '';
    $msgInput.style.height = 'auto';
    $btnSend.disabled = true;

    // Mensaje optimista (antes de confirmar)
    const optimistic = {
      id: Date.now(),
      text,
      is_mine: true,
      owner_id: CURRENT_UID,
      owner_name: cfg.currentName,
      owner_initials: cfg.currentName.slice(0, 2).toUpperCase(),
      timestamp: Math.floor(Date.now() / 1000),
      time_human: 'Ahora',
    };
    appendMessages([optimistic]);

    try {
      const msg = await apiPost('api/chat/send', {
        thread_id: activeThreadId,
        message: text,
      });
      // Actualizar el timestamp real para el polling
      if (msg.timestamp > lastMessageTs) {
        lastMessageTs = msg.timestamp;
      }
      // Marcar como leído para el remitente: evita que su propio mensaje
      // aparezca como no leído en el contador de notificaciones.
      await apiPost(`api/chat/thread/${activeThreadId}/read`, {});
      await loadThreads(false);
    } catch (_) {
      // Mostrar indicación de error sin recargar
      const errDiv = document.createElement('p');
      errDiv.className = 'text-center text-xs text-error';
      errDiv.textContent = 'No se pudo enviar. Intenta de nuevo.';
      $messagesArea.appendChild(errDiv);
      $messagesArea.scrollTop = $messagesArea.scrollHeight;
    } finally {
      $btnSend.disabled = false;
      $msgInput.focus();
    }
  }

  // ── Modal nuevo chat ────────────────────────────────────────────────────────

  async function searchUsers(q) {
    try {
      const users = await apiGet(`api/chat/users?q=${encodeURIComponent(q)}`);
      const alreadySelectedIds = selectedUsers.map(u => u.uid);

      const filtered = users.filter(u => !alreadySelectedIds.includes(u.uid));

      if (!filtered.length) {
        $userResults.innerHTML =
          '<li class="text-center text-sm text-base-content/40 px-4 py-2">Sin resultados</li>';
        return;
      }

      $userResults.innerHTML = filtered.map(u => `
        <li>
          <button class="w-full text-left user-result-item" data-uid="${u.uid}" data-name="${esc(u.name)}" data-initials="${esc(u.initials)}">
            <div class="flex items-center gap-2">
              <div class="${avatarColor(u.uid)} text-white rounded-full w-7 h-7 text-xs font-bold flex items-center justify-center shrink-0">
                ${esc(u.initials)}
              </div>
              <span class="text-sm">${esc(u.name)}</span>
            </div>
          </button>
        </li>`).join('');

      $userResults.querySelectorAll('.user-result-item').forEach(btn => {
        btn.addEventListener('click', () => {
          addSelectedUser({ uid: Number(btn.dataset.uid), name: btn.dataset.name, initials: btn.dataset.initials });
          $userSearchInput.value = '';
          $userResults.innerHTML = '<li class="text-center text-sm text-base-content/40 px-4 py-2" id="user-search-hint">Escribe para buscar más usuarios</li>';
        });
      });
    } catch (_) {
      $userResults.innerHTML = '<li class="text-center text-sm text-error px-4 py-2">Error buscando usuarios</li>';
    }
  }

  function addSelectedUser(user) {
    if (selectedUsers.find(u => u.uid === user.uid)) return;
    selectedUsers.push(user);
    renderSelectedUsers();
    updateNewChatBtn();
  }

  function removeSelectedUser(uid) {
    selectedUsers = selectedUsers.filter(u => u.uid !== uid);
    renderSelectedUsers();
    updateNewChatBtn();
  }

  function renderSelectedUsers() {
    $selectedUsers.innerHTML = selectedUsers.map(u => `
      <div class="badge badge-primary gap-1 text-sm py-3">
        ${esc(u.name)}
        <button class="remove-user ml-1 font-bold" data-uid="${u.uid}">✕</button>
      </div>`).join('');

    $selectedUsers.querySelectorAll('.remove-user').forEach(btn => {
      btn.addEventListener('click', () => removeSelectedUser(Number(btn.dataset.uid)));
    });
  }

  function updateNewChatBtn() {
    $btnSendNewChat.disabled = selectedUsers.length === 0 || !$newChatMsg.value.trim();
  }

  async function startNewChat() {
    const text = $newChatMsg.value.trim();
    if (!text || !selectedUsers.length) return;

    $btnSendNewChat.disabled = true;
    $btnSendNewChat.textContent = 'Enviando…';

    try {
      const uids = selectedUsers.map(u => u.uid);
      const result = await apiPost('api/chat/new-thread', { uids, message: text });

      $modalNewChat.close();
      selectedUsers = [];
      $newChatMsg.value = '';
      $userSearchInput.value = '';
      renderSelectedUsers();

      await loadThreads(false);
      openThread(result.thread_id);
    } catch (_) {
      $btnSendNewChat.textContent = 'Error. Intenta de nuevo';
      setTimeout(() => {
        $btnSendNewChat.textContent = 'Iniciar conversación';
        $btnSendNewChat.disabled = false;
      }, 2000);
    }
  }

  // ── Auto-resize del textarea ────────────────────────────────────────────────

  function autoResize(el) {
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 128) + 'px';
  }

  // ── Eventos ─────────────────────────────────────────────────────────────────

  // Enviar con Enter (Shift+Enter = nueva línea)
  $msgInput.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
  $msgInput.addEventListener('input', () => {
    autoResize($msgInput);
    $btnSend.disabled = !$msgInput.value.trim();
  });
  $btnSend.addEventListener('click', sendMessage);
  $btnSend.disabled = true;

  // Búsqueda en sidebar
  $sidebarSearch.addEventListener('input', e => applySearch(e.target.value));

  // Botón nuevo chat → abrir modal
  $btnNewChat.addEventListener('click', () => {
    selectedUsers = [];
    renderSelectedUsers();
    $newChatMsg.value = '';
    $userSearchInput.value = '';
    $userResults.innerHTML = '<li class="text-center text-sm text-base-content/40 px-4 py-2" id="user-search-hint">Escribe para buscar usuarios</li>';
    updateNewChatBtn();
    $modalNewChat.showModal();
  });

  // Búsqueda de usuarios en modal
  $userSearchInput.addEventListener('input', e => {
    clearTimeout(userSearchTimer);
    const q = e.target.value.trim();
    if (q.length < 2) {
      $userResults.innerHTML = '<li class="text-center text-sm text-base-content/40 px-4 py-2">Escribe al menos 2 letras</li>';
      return;
    }
    userSearchTimer = setTimeout(() => searchUsers(q), 300);
  });

  $newChatMsg.addEventListener('input', updateNewChatBtn);
  $btnSendNewChat.addEventListener('click', startNewChat);

  // Botón volver (mobile)
  $btnBack.addEventListener('click', () => {
    clearInterval(pollTimer);
    pollTimer = null;
    activeThreadId = 0;
    $sidebar.classList.remove('hidden', 'md:flex');
    $chatHeader.classList.add('hidden');
    $chatHeader.classList.remove('flex');
    $messagesArea.classList.add('hidden');
    $messagesArea.classList.remove('flex');
    $formWrap.classList.add('hidden');
    $formWrap.classList.remove('flex');
    $chatEmpty.classList.remove('hidden');
    history.pushState({}, '', `${BASE}chat`);
  });

  // ── Bootstrap ───────────────────────────────────────────────────────────────
  requestNotificationPermission();
  loadThreads(true);

})(drupalSettings);
