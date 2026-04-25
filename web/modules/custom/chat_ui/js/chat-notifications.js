/**
 * @file chat-notifications.js
 * Polling del contador de mensajes no leídos para el bloque del header.
 */

(function (drupalSettings) {
  'use strict';

  const cfg = drupalSettings.chatUiNotifications || {};
  const POLL_MS = cfg.pollInterval || 30000;
  const BASE = cfg.basePath || '/';

  const $btn   = document.getElementById('chat-notifications-btn');
  const $badge = document.getElementById('chat-unread-badge');

  if (!$btn || !$badge) return;

  async function fetchUnread() {
    try {
      const res = await fetch(BASE + 'api/chat/unread-count', {
        credentials: 'same-origin',
      });
      if (!res.ok) return;
      const data = await res.json();
      const count = data.unread || 0;

      if (count > 0) {
        $badge.textContent = count > 99 ? '99+' : count;
        $badge.classList.remove('hidden');
      } else {
        $badge.classList.add('hidden');
      }
    } catch (_) {}
  }

  fetchUnread();
  setInterval(fetchUnread, POLL_MS);

})(drupalSettings);
