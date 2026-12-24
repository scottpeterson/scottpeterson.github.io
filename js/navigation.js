// navigation.js - Mobile navigation functionality

// Assembles obfuscated email addresses on page load to prevent scraping.
// Markup: an element with class "email-protect" and the attributes
// data-user="name" and data-domain="example.com".
// The email is never in the HTML source as a complete string, so simple
// scrapers cannot read it.
function initEmailProtection() {
  try {
    const emailElements = document.querySelectorAll('.email-protect');
    emailElements.forEach(function (el) {
      const user = el.dataset.user;
      const domain = el.dataset.domain;
      if (user && domain) {
        // A <wbr> after "@" and each "." lets a long address wrap at those
        // points on a narrow phone or at large text, never inside a word.
        el.replaceChildren();
        (user + '@' + domain).split(/(?<=[@.])/).forEach(function (part, i) {
          if (i > 0) {
            el.appendChild(document.createElement('wbr'));
          }
          el.appendChild(document.createTextNode(part));
        });
      }
    });
  } catch (error) {
    console.error('Error in initEmailProtection:', error);
  }
}

// Function to initialize mobile navigation
function initMobileNav() {
  try {
    const menuToggle = document.getElementById('menuToggle');
    const menuClose = document.getElementById('menuClose');
    const navMenu = document.getElementById('navMenu');
    const navOverlay = document.getElementById('navOverlay');

    // Exit if essential elements don't exist
    if (!menuToggle || !navMenu || !navOverlay) {
      console.log('Mobile nav elements not found');
      return;
    }

    // Toggle menu when hamburger is clicked
    menuToggle.addEventListener('click', function (event) {
      event.stopPropagation(); // Prevent event bubbling
      openMenu();
    });

    // Close menu when X button is clicked (if it exists)
    if (menuClose) {
      menuClose.addEventListener('click', function (event) {
        event.stopPropagation(); // Prevent event bubbling
        closeMenu();
      });
    }

    // Close menu when overlay is clicked
    navOverlay.addEventListener('click', function () {
      closeMenu();
    });

    // Close the menu when a user clicks a nav link. The Reports dropdown
    // trigger is excluded. On mobile, reports-nav.js turns that tap into
    // "expand the submenu inside the drawer". Closing the drawer here would
    // hide the submenu the moment it opened. The submenu's own links still
    // close it.
    const navLinks = navMenu.querySelectorAll('a:not(.dropdown-trigger)');
    navLinks.forEach(function (link) {
      link.addEventListener('click', function () {
        closeMenu();
      });
    });

    // Open menu function with aggressive hamburger hiding
    function openMenu() {
      // First hide the hamburger to prevent overlap issues
      menuToggle.classList.add('hidden');

      // Then show the menu and overlay
      setTimeout(function () {
        navMenu.classList.add('active');
        navOverlay.classList.add('active');
        document.body.style.overflow = 'hidden';
      }, 10);
    }

    // Close menu function
    function closeMenu() {
      navMenu.classList.remove('active');
      navOverlay.classList.remove('active');
      document.body.style.overflow = '';

      // Delay the hamburger display until the menu's exit
      // transition ends
      setTimeout(function () {
        menuToggle.classList.remove('hidden');
      }, 300); // Match this to your transition time
    }

    // Close menu when window is resized to desktop size
    window.addEventListener('resize', function () {
      if (window.innerWidth > 768 && navMenu.classList.contains('active')) {
        closeMenu();
      }
    });
  } catch (error) {
    console.error('Error in initMobileNav:', error);
  }
}

// Keep in-page anchor jumps (for example the home page's "Explore the data"
// button -> #explore) clear of the sticky nav. The nav wraps to a variable number
// of rows, depending on viewport width and zoom. So a fixed CSS offset can't be
// right at every size. Measure the real nav height and set it as
// scroll-padding-top on the scroll container. The padding moves where #anchor
// targets stop, so they never hide behind the nav. The code measures again on
// resize.
function syncNavScrollOffset() {
  try {
    const nav = document.querySelector('.main-nav');
    if (!nav) {
      return;
    }
    const apply = function () {
      const offset = nav.offsetHeight + 12; // small breathing gap below the nav
      document.documentElement.style.scrollPaddingTop = offset + 'px';
    };
    apply();
    window.addEventListener('resize', apply);
  } catch (error) {
    console.error('Error in syncNavScrollOffset:', error);
  }
}

// Home page only: the nav is transparent over the hero image, so the photo fills
// the viewport on arrival. Once the hero scrolls past, the nav changes to the
// solid chrome. Otherwise the light nav text would vanish over the white content
// below.
//
// An IntersectionObserver on the hero, offset by the nav's height, is cheaper
// than a scroll handler and does not stutter. The hero element exists only on
// the home page. So the function does nothing on other pages and is safe to call
// on every page.
function initHomeNavScrim() {
  try {
    const hero = document.querySelector('.home-hero');
    const nav = document.querySelector('.main-nav');
    if (!hero || !nav) {
      return; // Not the home page, or the markup is missing. Keep the solid nav.
    }

    // Fallback for the (rare) browser without IntersectionObserver: keep the
    // nav solid so text is always legible.
    if (!('IntersectionObserver' in window)) {
      document.body.classList.add('nav-solid');
      return;
    }

    const applyObserver = function () {
      const navHeight = nav.offsetHeight;
      const observer = new IntersectionObserver(
        function (entries) {
          // Solid once the hero is fully scrolled above the nav line.
          document.body.classList.toggle(
            'nav-solid',
            !entries[0].isIntersecting
          );
        },
        { rootMargin: '-' + navHeight + 'px 0px 0px 0px', threshold: 0 }
      );
      observer.observe(hero);
      return observer;
    };

    let observer = applyObserver();

    // The nav height changes when it wraps to more or fewer rows across
    // breakpoints. That change moves the trigger line. So rebuild the observer on
    // resize to keep the switch point accurate.
    let resizeTimer = null;
    window.addEventListener('resize', function () {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(function () {
        if (observer) {
          observer.disconnect();
        }
        observer = applyObserver();
      }, 150);
    });
  } catch (error) {
    console.error('Error in initHomeNavScrim:', error);
  }
}

// Function to set the active navigation link
function setActiveNavLink() {
  try {
    // Get the current page filename
    const path = window.location.pathname;
    const currentPage =
      path.substring(path.lastIndexOf('/') + 1) || 'index.html';

    // On the page of another sport, the links have a folder in front.
    const inSportFolder = Boolean(window.__PAGE_CONFIG__?.sportCode);

    // Get all navigation links
    const navLinks = document.querySelectorAll('.nav-links a');

    // Process each link
    navLinks.forEach(function (link) {
      // Remove any existing active class
      link.classList.remove('active');

      // Get the href attribute
      const href = link.getAttribute('href');

      // Add active class if this is the current page
      if (
        href === currentPage ||
        (inSportFolder &&
          href.split('/').pop() ===
            `${currentPage.replace(/\.html$/, '')}.html`)
      ) {
        link.classList.add('active');
      }
    });

    // A page inside a folder dropdown (build.js generateFolderDropdown, for
    // example Hibernating) also highlights the folder's trigger, so the
    // closed menu shows where the reader is. This runs here and not in
    // reports-nav.js because the loop above clears every nav link's active
    // class, the trigger's included.
    document
      .querySelectorAll('.dropdown-trigger[data-folder]')
      .forEach(function (trigger) {
        const menu = trigger.parentElement.querySelector('.dropdown-menu');
        if (menu && menu.querySelector('a.active')) {
          trigger.classList.add('active');
        }
      });
  } catch (error) {
    console.error('Error in setActiveNavLink:', error);
  }
}

// The preview switch. Work that is not released yet asks window.sitePreview.isOn()
// before it shows. The hidden page preview.html turns it on and off. The browser
// remembers it, so it changes nothing for other visitors. It lives in this file
// because every page loads it, the wrapped reports included.
const PREVIEW_KEY = 'd3statlab-preview';

const sitePreview = {
  isOn: function () {
    try {
      return window.localStorage.getItem(PREVIEW_KEY) === 'on';
    } catch {
      return false; // The browser blocks storage: show the released site.
    }
  },
  set: function (on) {
    try {
      if (on) {
        window.localStorage.setItem(PREVIEW_KEY, 'on');
      } else {
        window.localStorage.removeItem(PREVIEW_KEY);
      }
    } catch (error) {
      console.error('Error in sitePreview.set:', error);
    }
    showPreviewState();
  },
};

// While the switch is on, each page has a Preview label beside the site name. It
// links to the switch.
function showPreviewState() {
  const on = sitePreview.isOn();
  const logo = document.querySelector('.main-nav .logo');
  let label = document.querySelector('.preview-label');
  if (label && !on) {
    label.remove();
  } else if (on && !label && logo) {
    label = document.createElement('a');
    label.className = 'preview-label';
    label.href = '/preview.html';
    label.textContent = 'Preview';
    logo.after(label);
  }
  // Menu items of pages that are not released (previewOnly in config/pages.json)
  document.querySelectorAll('#navMenu [data-preview]').forEach(function (item) {
    item.hidden = !on;
  });
  const input = document.getElementById('previewSwitch');
  if (input) {
    input.checked = on;
  }
  // The sport dropdown is not released yet, so other visitors do not load it.
  if (on && !document.getElementById('sportSelectScript')) {
    const script = document.createElement('script');
    script.id = 'sportSelectScript';
    script.src = '/js/sport-select.js';
    document.head.append(script);
  }
  // Code that shows unreleased work listens for this event and draws again.
  window.dispatchEvent(new Event('sitepreview'));
}

function initPreviewSwitch() {
  const input = document.getElementById('previewSwitch');
  if (input) {
    input.addEventListener('change', function () {
      const wanted = input.checked;
      sitePreview.set(wanted);
      document.getElementById('previewStatus').textContent =
        sitePreview.isOn() === wanted
          ? ''
          : 'This browser blocks saved settings, so the switch stays off.';
    });
  }
  showPreviewState();
  // The Back button can restore a page from before the switch changed.
  window.addEventListener('pageshow', showPreviewState);
  // Another tab changed the switch. The key is null when a person clears all data.
  window.addEventListener('storage', function (event) {
    if (event.key === PREVIEW_KEY || event.key === null) {
      showPreviewState();
    }
  });
}

initPreviewSwitch();

// Expose the page-init helpers on window. The other modules also publish their
// globals on window (window.dataLoader, window.tableController). main.js calls
// these from its DOMContentLoaded handler. The explicit exports make the
// cross-file contract greppable, and lint does not report them as unused.
window.initEmailProtection = initEmailProtection;
window.initMobileNav = initMobileNav;
window.syncNavScrollOffset = syncNavScrollOffset;
window.initHomeNavScrim = initHomeNavScrim;
window.setActiveNavLink = setActiveNavLink;
window.sitePreview = sitePreview;
