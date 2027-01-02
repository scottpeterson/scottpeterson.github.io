// The icon and link preview tags of each page. The pages of build.js, its reports
// index, and the pages of wrap-reports.js all call siteHead, so that the three have the
// same tags. The texts must be escaped for HTML already. With appStore, Safari on an iPhone
// offers the page of the app in the App Store.

const siteHead = ({ title, description, address, appStore }) =>
  [
    '<link rel="icon" href="/favicon.ico" sizes="32x32" />',
    '<link rel="icon" type="image/svg+xml" href="/favicon.svg" />',
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png" />',
    '<link rel="manifest" href="/site.webmanifest" />',
    '<meta property="og:site_name" content="The D3 Stat Lab" />',
    '<meta property="og:type" content="website" />',
    `<meta property="og:title" content="${title}" />`,
    ...(description
      ? [`<meta property="og:description" content="${description}" />`]
      : []),
    `<meta property="og:url" content="${address}" />`,
    '<meta property="og:image" content="https://thed3statlab.com/images/share.png" />',
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta property="og:image:alt" content="The D3 Stat Lab" />',
    '<meta name="twitter:card" content="summary_large_image" />',
    ...(appStore
      ? ['<meta name="apple-itunes-app" content="app-id=6852625419" />']
      : []),
  ].join('\n    ');

module.exports = { siteHead };
