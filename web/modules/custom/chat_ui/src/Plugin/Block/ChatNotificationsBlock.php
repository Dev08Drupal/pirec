<?php

declare(strict_types=1);

namespace Drupal\chat_ui\Plugin\Block;

use Drupal\Core\Access\AccessResult;
use Drupal\Core\Access\AccessResultInterface;
use Drupal\Core\Access\CsrfTokenGenerator;
use Drupal\Core\Block\Attribute\Block;
use Drupal\Core\Block\BlockBase;
use Drupal\Core\Block\BlockPluginInterface;
use Drupal\Core\Cache\Cache;
use Drupal\Core\Plugin\ContainerFactoryPluginInterface;
use Drupal\Core\Render\Markup;
use Drupal\Core\Session\AccountInterface;
use Drupal\Core\Session\AccountProxyInterface;
use Drupal\Core\StringTranslation\TranslatableMarkup;
use Drupal\Core\Url;
use Drupal\private_message\Service\PrivateMessageServiceInterface;
use Symfony\Component\DependencyInjection\ContainerInterface;

/**
 * Bloque de notificaciones del chat para el header.
 */
#[Block(
  id: 'chat_ui_notifications',
  admin_label: new TranslatableMarkup('Chat: Notificaciones'),
  category: new TranslatableMarkup('Chat UI'),
)]
class ChatNotificationsBlock extends BlockBase implements BlockPluginInterface, ContainerFactoryPluginInterface {

  public function __construct(
    array $configuration,
    $plugin_id,
    $plugin_definition,
    protected readonly AccountProxyInterface $currentUser,
    protected readonly CsrfTokenGenerator $csrfToken,
    protected readonly PrivateMessageServiceInterface $privateMessageService,
  ) {
    parent::__construct($configuration, $plugin_id, $plugin_definition);
  }

  public static function create(ContainerInterface $container, array $configuration, $plugin_id, $plugin_definition): static {
    return new static(
      $configuration,
      $plugin_id,
      $plugin_definition,
      $container->get('current_user'),
      $container->get('csrf_token'),
      $container->get('private_message.service'),
    );
  }

  protected function blockAccess(AccountInterface $account): AccessResultInterface {
    return AccessResult::allowedIf(
      $account->isAuthenticated() &&
      $account->hasPermission('use private messaging system')
    )->cachePerPermissions();
  }

  public function build(): array {
    $count = $this->privateMessageService->getUnreadThreadCount();
    $displayCount = $count > 99 ? '99+' : $count;
    $hasUnread = $count > 0 ? 'unread-threads' : '';

    $url = Url::fromRoute('private_message.ajax_callback', ['op' => 'get_new_unread_thread_count']);
    $token = $this->csrfToken->get($url->getInternalPath());
    $url->setOptions(['query' => ['token' => $token]]);

    $chatUrl = Url::fromRoute('chat_ui.page')->toString();

    return [
      '#markup' => Markup::create('
        <a href="' . $chatUrl . '"
           title="' . $this->t('Mensajes') . '"
           class="private-message-notification-wrapper ' . $hasUnread . ' btn btn-ghost btn-circle relative">
          <svg xmlns="http://www.w3.org/2000/svg" class="h-6 w-6 text-success" fill="none"
               viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1"
                  d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8
                     a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042
                     3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"/>
          </svg>
          <span class="private-message-page-link">' . $displayCount . '</span>
        </a>'),
      '#attached' => [
        'library' => ['chat_ui/chat_notifications'],
        'drupalSettings' => [
          'privateMessageNotificationBlock' => [
            'newMessageCountCallback' => $url->toString(),
            'ajaxRefreshRate' => 5,
          ],
        ],
      ],
      '#cache' => [
        'tags' => $this->getCacheTags(),
        'contexts' => $this->getCacheContexts(),
      ],
    ];
  }

  public function getCacheTags(): array {
    return Cache::mergeTags(parent::getCacheTags(), [
      'private_message:status:uid:' . $this->currentUser->id(),
    ]);
  }

  public function getCacheContexts(): array {
    return Cache::mergeContexts(parent::getCacheContexts(), ['user', 'session']);
  }

}
