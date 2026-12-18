// main.js - Main application initialization

// Wait for the DOM to be fully loaded
document.addEventListener('DOMContentLoaded', async function () {
  try {
    console.log('Initializing Basketball Stats application...');

    // Initialize mobile navigation
    initMobileNav();

    // Set active navigation link
    setActiveNavLink();

    // Offset in-page anchor scrolling by the (variable-height) sticky nav
    syncNavScrollOffset();

    // Home page: transparent nav over the hero, solid once scrolled past it
    initHomeNavScrim();

    // Assemble obfuscated email addresses
    initEmailProtection();

    // Header sorting for the static tables on the Reference page
    initStaticTableSort('table.reference-table');

    // Load page configuration
    await window.dataLoader.loadPageConfig();

    // Initialize table controls
    const tableInitialized = window.tableController.init();

    // If we have table controls, load the data
    if (tableInitialized) {
      const pageConfig = window.dataLoader.getCurrentPageConfig();
      console.log('Current page config:', pageConfig);

      if (pageConfig && pageConfig.dataSource) {
        console.log('Loading data for:', pageConfig.dataSource);
        try {
          await window.tableController.loadData(pageConfig.dataSource);
          // Pages with a Conference Bids card (season simulations) build it
          // from the rows the table just loaded.
          if (window.conferenceBids) {
            window.conferenceBids.render(window.tableController.currentData);
          }
        } catch (error) {
          console.error('Failed to load data:', error);
        }
      } else {
        console.warn('No page config or data source found for current page');
        // No async data to load. Reveal the table so the is-loading class
        // doesn't leave it hidden.
        window.tableController.revealTable();
      }
    }

    console.log('Application initialized successfully');
  } catch (error) {
    console.error('Error initializing application:', error);
  }
});

// Header sorting for static tables written in a template (the Reference page).
// A click, or Enter or Space on a focused header, sorts the rows by that
// column. A second press on the same header reverses the order. The compare is
// numeric-aware ("2nd" before "10th"). aria-sort tells screen readers the
// state, and styles.css draws the arrow from the same attribute.
function initStaticTableSort(selector) {
  document.querySelectorAll(selector).forEach(function (table) {
    const body = table.tBodies[0];
    if (!body) {
      return;
    }
    const headers = table.querySelectorAll('thead th');
    headers.forEach(function (header, index) {
      header.tabIndex = 0;
      const sort = function () {
        const ascending = header.getAttribute('aria-sort') !== 'ascending';
        headers.forEach(function (other) {
          other.setAttribute('aria-sort', 'none');
        });
        header.setAttribute(
          'aria-sort',
          ascending ? 'ascending' : 'descending'
        );
        const rows = Array.from(body.rows);
        rows.sort(function (a, b) {
          const x = a.cells[index].textContent.trim();
          const y = b.cells[index].textContent.trim();
          const order = x.localeCompare(y, undefined, { numeric: true });
          return ascending ? order : -order;
        });
        rows.forEach(function (row) {
          body.appendChild(row);
        });
      };
      header.addEventListener('click', sort);
      header.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          sort();
        }
      });
    });
  });
}
