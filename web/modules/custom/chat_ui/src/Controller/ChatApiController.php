<?php

namespace Drupal\chat_ui\Controller;

use Drupal\Core\Controller\ControllerBase;
use Drupal\private_message\Entity\PrivateMessage;
use Drupal\private_message\Entity\PrivateMessageThread;
use Drupal\private_message\Service\PrivateMessageServiceInterface;
use Drupal\user\Entity\User;
use Symfony\Component\DependencyInjection\ContainerInterface;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;

/**
 * Endpoints JSON para el chat UI.
 */
class ChatApiController extends ControllerBase {

  protected PrivateMessageServiceInterface $privateMessageService;

  /**
   * {@inheritdoc}
   */
  public static function create(ContainerInterface $container): static {
    $instance = parent::create($container);
    $instance->privateMessageService = $container->get('private_message.service');
    return $instance;
  }

  // ─── Helpers ────────────────────────────────────────────────────────────────

  /**
   * Devuelve error 403 si el usuario no está autenticado.
   */
  private function denyAnonymous(): ?JsonResponse {
    if ($this->currentUser()->isAnonymous()) {
      return new JsonResponse(['error' => 'Unauthorized'], 403);
    }
    return NULL;
  }

  /**
   * Construye el avatar initials a partir del nombre del usuario.
   */
  private function getInitials(string $name): string {
    $parts = explode(' ', trim($name));
    if (count($parts) >= 2) {
      return mb_strtoupper(mb_substr($parts[0], 0, 1) . mb_substr($parts[1], 0, 1));
    }
    return mb_strtoupper(mb_substr($name, 0, 2));
  }

  /**
   * Serializa un hilo a array para el frontend.
   */
  private function serializeThread(PrivateMessageThread $thread, int $currentUid): array {
    $members = [];
    $otherNames = [];

    foreach ($thread->getMembers() as $member) {
      $members[] = [
        'uid' => (int) $member->id(),
        'name' => $member->getDisplayName(),
        'initials' => $this->getInitials($member->getDisplayName()),
      ];
      if ((int) $member->id() !== $currentUid) {
        $otherNames[] = $member->getDisplayName();
      }
    }

    // Último mensaje del hilo.
    $lastMessage = NULL;
    $lastMessageText = '';
    $lastTimestamp = (int) $thread->get('updated')->value;

    $messages = $thread->get('private_messages')->referencedEntities();
    if (!empty($messages)) {
      /** @var \Drupal\private_message\Entity\PrivateMessage $msg */
      $lastMessage = end($messages);
      $lastMessageText = strip_tags($lastMessage->get('message')->value ?? '');
      if (mb_strlen($lastMessageText) > 60) {
        $lastMessageText = mb_substr($lastMessageText, 0, 60) . '…';
      }
    }

    // Contar mensajes no leídos para el usuario actual.
    $unreadCount = 0;
    $lastAccessTime = $this->getLastAccessTime($thread, $currentUid);
    foreach ($messages as $msg) {
      if ((int) $msg->get('owner')->target_id !== $currentUid
          && (int) $msg->get('created')->value > $lastAccessTime) {
        $unreadCount++;
      }
    }

    return [
      'id' => (int) $thread->id(),
      'title' => implode(', ', $otherNames) ?: 'Sin título',
      'members' => $members,
      'last_message' => $lastMessageText,
      'last_timestamp' => $lastTimestamp,
      'last_time_human' => $this->formatTimestamp($lastTimestamp),
      'unread' => $unreadCount,
    ];
  }

  /**
   * Obtiene el timestamp del último acceso de un usuario a un hilo.
   */
  private function getLastAccessTime(PrivateMessageThread $thread, int $uid): int {
    $account = $this->entityTypeManager()->getStorage('user')->load($uid);
    if (!$account) {
      return 0;
    }
    return $thread->getLastAccessTimestamp($account);
  }

  /**
   * Serializa un mensaje a array para el frontend.
   */
  private function serializeMessage(PrivateMessage $msg, int $currentUid): array {
    $ownerId = (int) $msg->get('owner')->target_id;
    $ownerName = '';
    $owner = $msg->get('owner')->entity;
    if ($owner) {
      $ownerName = $owner->getDisplayName();
    }

    return [
      'id' => (int) $msg->id(),
      'text' => $msg->get('message')->value ?? '',
      'owner_id' => $ownerId,
      'owner_name' => $ownerName,
      'owner_initials' => $this->getInitials($ownerName),
      'is_mine' => $ownerId === $currentUid,
      'timestamp' => (int) $msg->get('created')->value,
      'time_human' => $this->formatTimestamp((int) $msg->get('created')->value),
    ];
  }

  /**
   * Formatea un timestamp UNIX a texto legible relativo.
   */
  private function formatTimestamp(int $ts): string {
    if ($ts === 0) {
      return '';
    }
    $diff = time() - $ts;
    if ($diff < 60) {
      return 'Ahora';
    }
    if ($diff < 3600) {
      return floor($diff / 60) . ' min';
    }
    if ($diff < 86400) {
      return date('H:i', $ts);
    }
    if ($diff < 604800) {
      $days = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
      return $days[date('w', $ts)];
    }
    return date('d/m/Y', $ts);
  }

  // ─── Endpoints ──────────────────────────────────────────────────────────────

  /**
   * GET /api/chat/threads
   * Lista de hilos del usuario actual, ordenados por actividad reciente.
   */
  public function threads(): JsonResponse {
    if ($deny = $this->denyAnonymous()) {
      return $deny;
    }

    $currentUid = (int) $this->currentUser()->id();
    $result = $this->privateMessageService->getThreadsForUser(50);

    $threads = [];
    foreach ($result['threads'] as $thread) {
      /** @var \Drupal\private_message\Entity\PrivateMessageThread $thread */
      $threads[] = $this->serializeThread($thread, $currentUid);
    }

    usort($threads, fn($a, $b) => $b['last_timestamp'] - $a['last_timestamp']);

    return new JsonResponse($threads);
  }

  /**
   * GET /api/chat/thread/{thread_id}/messages
   * Mensajes de un hilo. Acepta ?since=TIMESTAMP para polling incremental.
   */
  public function messages(Request $request, int $thread_id): JsonResponse {
    if ($deny = $this->denyAnonymous()) {
      return $deny;
    }

    $currentUid = (int) $this->currentUser()->id();
    $storage = $this->entityTypeManager()->getStorage('private_message_thread');

    /** @var \Drupal\private_message\Entity\PrivateMessageThread|null $thread */
    $thread = $storage->load($thread_id);

    if (!$thread) {
      return new JsonResponse(['error' => 'Thread not found'], 404);
    }

    // Verificar que el usuario pertenece al hilo.
    $memberIds = array_map(
      fn($m) => (int) $m->id(),
      $thread->getMembers()
    );
    if (!in_array($currentUid, $memberIds, TRUE)) {
      return new JsonResponse(['error' => 'Forbidden'], 403);
    }

    $since = (int) $request->query->get('since', 0);

    $messages = [];
    foreach ($thread->get('private_messages')->referencedEntities() as $msg) {
      /** @var \Drupal\private_message\Entity\PrivateMessage $msg */
      if ($since > 0 && (int) $msg->get('created')->value <= $since) {
        continue;
      }
      $messages[] = $this->serializeMessage($msg, $currentUid);
    }

    return new JsonResponse([
      'thread_id' => $thread_id,
      'messages' => $messages,
      'timestamp' => time(),
    ]);
  }

  /**
   * POST /api/chat/send
   * Envía un mensaje a un hilo existente.
   *
   * Body JSON: { "thread_id": 123, "message": "Hola!" }
   */
  public function send(Request $request): JsonResponse {
    if ($deny = $this->denyAnonymous()) {
      return $deny;
    }

    $data = json_decode($request->getContent(), TRUE);
    $threadId = (int) ($data['thread_id'] ?? 0);
    $text = trim($data['message'] ?? '');

    if (!$threadId || $text === '') {
      return new JsonResponse(['error' => 'Invalid payload'], 400);
    }

    $currentUid = (int) $this->currentUser()->id();
    $threadStorage = $this->entityTypeManager()->getStorage('private_message_thread');

    /** @var \Drupal\private_message\Entity\PrivateMessageThread|null $thread */
    $thread = $threadStorage->load($threadId);

    if (!$thread) {
      return new JsonResponse(['error' => 'Thread not found'], 404);
    }

    // Verificar membresía.
    $memberIds = array_map(fn($m) => (int) $m->id(), $thread->getMembers());
    if (!in_array($currentUid, $memberIds, TRUE)) {
      return new JsonResponse(['error' => 'Forbidden'], 403);
    }

    // Crear el mensaje.
    /** @var \Drupal\private_message\Entity\PrivateMessage $msg */
    $msg = PrivateMessage::create([
      'owner' => $currentUid,
      'message' => ['value' => $text, 'format' => 'basic_html'],
    ]);
    $msg->save();

    // Añadir el mensaje al hilo y actualizar timestamp.
    $thread->addMessage($msg);
    $thread->set('updated', time());
    $thread->save();

    return new JsonResponse($this->serializeMessage($msg, $currentUid), 201);
  }

  /**
   * POST /api/chat/new-thread
   * Crea un nuevo hilo con uno o varios usuarios.
   *
   * Body JSON: { "uids": [5, 7], "message": "Hola!" }
   */
  public function newThread(Request $request): JsonResponse {
    if ($deny = $this->denyAnonymous()) {
      return $deny;
    }

    $data = json_decode($request->getContent(), TRUE);
    $uids = array_map('intval', $data['uids'] ?? []);
    $text = trim($data['message'] ?? '');

    if (empty($uids) || $text === '') {
      return new JsonResponse(['error' => 'Invalid payload'], 400);
    }

    $currentUid = (int) $this->currentUser()->id();

    // Incluir siempre al usuario actual en los miembros.
    if (!in_array($currentUid, $uids, TRUE)) {
      $uids[] = $currentUid;
    }

    // Cargar entidades User.
    $members = User::loadMultiple($uids);
    if (count($members) < 2) {
      return new JsonResponse(['error' => 'Need at least 2 valid users'], 400);
    }

    // getThreadForMembers() crea el hilo si no existe; nunca retorna NULL.
    $thread = $this->privateMessageService->getThreadForMembers($members);
    $isNew = $thread->get('private_messages')->isEmpty();

    $msg = PrivateMessage::create([
      'owner' => $currentUid,
      'message' => ['value' => $text, 'format' => 'basic_html'],
    ]);
    $msg->save();

    $thread->addMessage($msg);
    $thread->set('updated', time());
    $thread->save();

    return new JsonResponse([
      'thread_id' => (int) $thread->id(),
      'is_new' => $isNew,
      'message' => $this->serializeMessage($msg, $currentUid),
    ], 201);
  }

  /**
   * GET /api/chat/users?q=nombre
   * Busca usuarios por nombre para el autocomplete del nuevo chat.
   */
  public function usersSearch(Request $request): JsonResponse {
    if ($deny = $this->denyAnonymous()) {
      return $deny;
    }

    $q = trim($request->query->get('q', ''));
    $currentUid = (int) $this->currentUser()->id();

    $query = $this->entityTypeManager()->getStorage('user')->getQuery()
      ->accessCheck(TRUE)
      ->condition('status', 1)
      ->condition('uid', $currentUid, '<>')
      ->range(0, 10);

    if ($q !== '') {
      $query->condition('name', '%' . $q . '%', 'LIKE');
    }

    $uids = $query->execute();
    $users = User::loadMultiple($uids);

    $results = [];
    foreach ($users as $user) {
      $results[] = [
        'uid' => (int) $user->id(),
        'name' => $user->getDisplayName(),
        'initials' => $this->getInitials($user->getDisplayName()),
      ];
    }

    return new JsonResponse($results);
  }

  /**
   * POST /api/chat/thread/{thread_id}/read
   * Marca el hilo como leído para el usuario actual.
   */
  public function markRead(int $thread_id): JsonResponse {
    if ($deny = $this->denyAnonymous()) {
      return $deny;
    }

    $storage = $this->entityTypeManager()->getStorage('private_message_thread');

    /** @var \Drupal\private_message\Entity\PrivateMessageThread|null $thread */
    $thread = $storage->load($thread_id);

    if (!$thread) {
      return new JsonResponse(['error' => 'Not found'], 404);
    }

    $this->privateMessageService->updateThreadAccessTime($thread);

    return new JsonResponse(['ok' => TRUE]);
  }

  /**
   * GET /api/chat/unread-count
   * Devuelve el número de mensajes no leídos del usuario actual.
   */
  public function unreadCount(): JsonResponse {
    if ($this->currentUser()->isAnonymous()) {
      return new JsonResponse(['unread' => 0]);
    }

    $count = $this->privateMessageService->getUnreadThreadCount();

    return new JsonResponse(['unread' => (int) $count]);
  }

}
