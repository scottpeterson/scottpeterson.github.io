// format-updated.js - The date in the "Updated" line of a page
//
// build.js reads this file in Node.js for the pages whose date it writes. A page that
// reads its date from its data loads this file in the browser.
(function () {
  // The approved format is "November 12, 2026, 7:14 AM ET" (no leading zero on the hour,
  // and Eastern Time (ET) for both standard and daylight time). It is built from parts
  // because toLocaleString writes "at" and "EST".
  function formatUpdated(date) {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      })
        .formatToParts(date)
        .map(p => [p.type, p.value])
    );
    return `${parts.month} ${parts.day}, ${parts.year}, ${parts.hour}:${parts.minute} ${parts.dayPeriod} ET`;
  }

  if (typeof module === 'object') {
    module.exports = { formatUpdated };
  } else {
    window.formatUpdated = formatUpdated;
  }
})();
