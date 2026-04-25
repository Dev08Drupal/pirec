<?php

namespace Drupal\chat_ui\Controller;

use Drupal\Core\Controller\ControllerBase;
use Symfony\Component\HttpFoundation\RedirectResponse;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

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

  /**
   * Abre o crea el hilo con un usuario y redirige al chat.
   *
   * @param int $uid
   *   UID del usuario con quien chatear.
   */
  public function openWithUser(int $uid): RedirectResponse {
    $currentUid = (int) $this->currentUser()->id();

    if ($uid === $currentUid) {
      return $this->redirect('chat_ui.page');
    }

    $userStorage = $this->entityTypeManager()->getStorage('user');
    $targetUser  = $userStorage->load($uid);

    if (!$targetUser) {
      throw new NotFoundHttpException();
    }

    $currentUser = $userStorage->load($currentUid);

    /** @var \Drupal\private_message\Service\PrivateMessageServiceInterface $pmService */
    $pmService = \Drupal::service('private_message.service');
    $thread    = $pmService->getThreadForMembers([$currentUser, $targetUser]);

    return $this->redirect('chat_ui.thread', ['thread_id' => (int) $thread->id()]);
  }

}
