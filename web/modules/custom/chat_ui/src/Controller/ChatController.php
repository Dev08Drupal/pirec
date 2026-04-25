<?php

namespace Drupal\chat_ui\Controller;

use Drupal\Core\Controller\ControllerBase;

/**
 * Renderiza la página principal del chat.
 */
class ChatController extends ControllerBase {

  /**
   * Renderiza la SPA del chat.
   *
   * @param int $thread_id
   *   ID del hilo a abrir al cargar (opcional).
   *
   * @return array
   *   Render array de Drupal.
   */
  public function page(int $thread_id = 0): array {
    $user = $this->currentUser();
    return [
      '#theme' => 'chat_ui_page',
      '#current_uid' => $user->id(),
      '#current_name' => $user->getDisplayName(),
      '#initial_thread' => $thread_id,
      '#attached' => [
        'library' => ['chat_ui/chat'],
        'drupalSettings' => [
          'chatUi' => [
            'currentUid' => (int) $user->id(),
            'currentName' => $user->getDisplayName(),
            'initialThread' => $thread_id,
            'pollInterval' => 5000,
            'basePath' => base_path(),
          ],
        ],
      ],
    ];
  }

}
