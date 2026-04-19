<?php

use Drupal\artisan\ArtisanLibraries;

/**
 * @file
 * Theme and preprocess functions for library definitions.
 */

/**
 * Implements hook_starterkit_library_info_alter().
 */
function pirec_library_info_alter(&$libraries, $extension)
{
  // Disable Vite dev mode detection on Pantheon to prevent HTTP client
  // timeout blocking PHP-FPM. ArtisanLibraries::initDevMode() makes an
  // HTTP request to localhost:3000 on every page load.
  if (isset($_ENV['PANTHEON_ENVIRONMENT'])) {
    return;
  }

  $artisan_libraries = new ArtisanLibraries('pirec');
  $artisan_libraries->alter($libraries, $extension);
}
