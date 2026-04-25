/**
 * @file chat-notifications.js
 * Sonido y notificación del navegador cuando sube el contador de mensajes.
 * Se engancha al comando AJAX de private_message sin modificarlo.
 */

(function (Drupal) {
  'use strict';

  let lastCount = 0;

  /** Sonido "ping" generado con Web Audio API */
  function playNotificationSound() {
    try {
      const ctx  = new (window.AudioContext || window.webkitAudioContext)();
      const t    = ctx.currentTime;
      const osc  = ctx.createOscillator();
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

  /** Notificación del navegador */
  function showBrowserNotification(count) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (document.hasFocus()) return;
    const body = count === 1
      ? 'Tienes 1 conversación con mensajes nuevos'
      : 'Tienes ' + count + ' conversaciones con mensajes nuevos';
    const n = new Notification('Mensajes nuevos', {
      body,
      icon: window.location.origin + '/favicon.ico',
      tag: 'chat-ui-notification',
    });
    n.onclick = () => { window.focus(); n.close(); };
    setTimeout(() => n.close(), 5000);
  }

  /**
   * Envuelve el comando AJAX original de private_message para añadir
   * sonido y notificación cuando el contador sube.
   */
  Drupal.behaviors.chatUiNotifications = {
    attach(context) {
      // Solicitar permiso en la primera interacción real con la página
      if ('Notification' in window && Notification.permission === 'default') {
        document.addEventListener('click', () => Notification.requestPermission(), { once: true });
      }

      // Guardar el handler original y reemplazarlo una sola vez
      if (Drupal.AjaxCommands.prototype.privateMessageUpdateUnreadItemsCount
          && !Drupal.AjaxCommands.prototype._chatUiWrapped) {

        const original = Drupal.AjaxCommands.prototype.privateMessageUpdateUnreadItemsCount;

        Drupal.AjaxCommands.prototype.privateMessageUpdateUnreadItemsCount = function (ajax, response) {
          const newCount = response.unreadItemsCount || 0;

          if (newCount > lastCount) {
            playNotificationSound();
            showBrowserNotification(newCount);
          }
          lastCount = newCount;

          original.call(this, ajax, response);
        };

        Drupal.AjaxCommands.prototype._chatUiWrapped = true;
      }
    },
  };

})(Drupal);
