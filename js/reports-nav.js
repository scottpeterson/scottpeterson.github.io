/**
 * reports-nav.js - Dropdown navigation for the nav menus
 *
 * PURPOSE:
 * Handles every .nav-dropdown in the header: the Reports menu and each folder
 * menu (build.js generateFolderDropdown, for example Hibernating).
 * On desktop, a dropdown opens on hover (CSS only).
 * On mobile, this script adds click-to-toggle functionality.
 * A folder trigger (data-folder) has no page of its own, so a click on it
 * never navigates, at any width.
 */

(function () {
  'use strict';

  /**
   * Initialize the behavior of each dropdown when the DOM is ready
   */
  function initDropdowns() {
    document.querySelectorAll('.nav-dropdown').forEach(initDropdown);
  }

  function initDropdown(dropdown) {
    const trigger = dropdown.querySelector('.dropdown-trigger');
    const menu = dropdown.querySelector('.dropdown-menu');
    const arrow = dropdown.querySelector('.dropdown-arrow');

    if (!trigger || !menu) {
      return;
    }

    // "You are here" highlighting for the Reports section. The nav is shared,
    // build-generated markup with no active state from the server. The function
    // setActiveNavLink in navigation.js matches only root pages by filename.
    // The dropdown's report links are absolute /reports/* paths. So on the
    // reports index or any wrapped report page, this code adds the active class
    // to the Reports trigger and the matching dropdown entry.
    const currentPath = window.location.pathname;
    const isFolder = trigger.hasAttribute('data-folder');

    // A folder's pages are root pages, so setActiveNavLink in navigation.js
    // highlights the matching link and the folder's trigger.
    if (
      isFolder === false &&
      (currentPath.startsWith('/reports/') || currentPath === '/reports')
    ) {
      trigger.classList.add('active');
      menu.querySelectorAll('a').forEach(function (link) {
        if (link.getAttribute('href') === currentPath) {
          link.classList.add('active');
        }
      });
    }

    // Mobile: toggle the dropdown on click. Detect mobile with the same
    // breakpoint the CSS uses. The script navigation.js hides the hamburger while the
    // drawer is open, which is exactly when this handler runs. So a test of
    // whether the hamburger is visible always said "desktop", and the tap
    // navigated away instead of expanding the submenu. Do not use that test.
    const mobileQuery = window.matchMedia('(max-width: 768px)');
    trigger.addEventListener('click', function (e) {
      if (isFolder) {
        e.preventDefault();
      }
      if (mobileQuery.matches) {
        e.preventDefault();
        menu.classList.toggle('open');
        if (arrow) {
          arrow.classList.toggle('open');
        }
      }
    });

    // Close dropdown when clicking outside (mobile)
    document.addEventListener('click', function (e) {
      if (!dropdown.contains(e.target)) {
        menu.classList.remove('open');
        if (arrow) {
          arrow.classList.remove('open');
        }
      }
    });
  }

  // Initialize when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDropdowns);
  } else {
    initDropdowns();
  }
})();
