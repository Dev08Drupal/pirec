# Chat UI – Módulo custom para Drupal 11

Interfaz de chat tipo WhatsApp sobre el módulo `private_message`.  
Usa Vanilla JS + Tailwind CSS + DaisyUI (Artisan 2).

---

## Requisitos

| Requisito | Versión |
|-----------|---------|
| Drupal | 10 o 11 |
| PHP | 8.1+ |
| private_message | 3.x |
| Tema Artisan 2 | con Tailwind + DaisyUI activos |

---

## Instalación

```bash
# 1. Copiar el módulo
cp -r chat_ui /path/to/drupal/web/modules/custom/

# 2. Habilitar
drush en chat_ui -y

# 3. Limpiar caché
drush cr
```

---

## Permisos necesarios

En `/admin/people/permissions` asegúrate de que los roles correctos tengan:

- **Use private messaging system** (del módulo `private_message`)

---

## Rutas

| Ruta | Descripción |
|------|-------------|
| `/chat` | Página principal del chat |
| `/chat/{thread_id}` | Abre directamente un hilo |

### API interna (solo sesión autenticada)

| Método | Ruta | Descripción |
|--------|------|-------------|
| GET | `/api/chat/threads` | Lista de hilos del usuario |
| GET | `/api/chat/thread/{id}/messages` | Mensajes de un hilo (acepta `?since=TS`) |
| POST | `/api/chat/send` | Enviar mensaje a hilo existente |
| POST | `/api/chat/new-thread` | Crear nuevo hilo y enviar primer mensaje |
| GET | `/api/chat/users?q=texto` | Buscar usuarios (autocomplete) |
| POST | `/api/chat/thread/{id}/read` | Marcar hilo como leído |

---

## Estructura del módulo

```
chat_ui/
├── chat_ui.info.yml          ← Declaración del módulo
├── chat_ui.module            ← hook_theme()
├── chat_ui.routing.yml       ← Rutas página + API
├── chat_ui.libraries.yml     ← JS/CSS
├── src/Controller/
│   ├── ChatController.php    ← Renderiza la SPA
│   └── ChatApiController.php ← Endpoints JSON
├── templates/
│   └── chat-ui-page.html.twig ← Shell HTML (Tailwind/DaisyUI)
├── js/
│   └── chat.js               ← SPA Vanilla JS
└── css/
    └── chat.css              ← Ajustes complementarios
```

---

## Personalización

### Cambiar el intervalo de polling
En `ChatController.php` ajusta `pollInterval` (en ms):
```php
'pollInterval' => 5000, // 5 segundos por defecto
```

### Agregar un enlace en el menú
```yaml
# En tu módulo o tema, en *.links.menu.yml:
chat_ui.nav:
  title: 'Mensajes'
  route_name: chat_ui.page
  menu_name: account
  weight: 10
```

### Notificación de badge (no leídos)
El endpoint `/api/chat/threads` devuelve el campo `unread` por hilo.  
Puedes agregar un bloque Drupal custom que haga polling a ese endpoint
y actualice un badge en el menú de navegación.

---

## Notas técnicas

- El JS usa `fetch` con `credentials: 'same-origin'` y el CSRF token de Drupal (`/session/token`).
- El polling es incremental: pasa `?since=TIMESTAMP` para traer solo mensajes nuevos.
- Los mensajes optimistas se muestran inmediatamente y se confirman tras la respuesta del servidor.
- Compatible con `private_message` 3.x; llama directamente a la entidad sin pasar por JSON:API para mayor control.
