/**
 * embed-html.js - Pull a standalone HTML document apart so the build can
 * embed it inside the site shell.
 *
 * INTENT: two consumers share this code. Their copies must never drift.
 *   - wrap-reports.js  -> data/static_reports_html/*.html  -> reports/{slug}.html
 *   - build.js         -> pages with an `embedHtml` field in config/pages.json
 *                         (hidden destination pages such as bethany.html)
 *
 * wrap-reports.js requires build.js. A require in the other direction would be
 * circular. So the code is in its own module, outside wrap-reports.js.
 *
 * scopeCSS() rewrites the document's selectors under a wrapper class
 * (body {} -> .scope {}, .x {} -> .scope .x {}). Report styles then cannot
 * change the site chrome. @keyframes blocks are left untouched.
 */

/**
 * Extract content between tags using regex
 * Returns the first match or null
 */
function extractBetween(html, startTag, endTag) {
  const regex = new RegExp(`${startTag}([\\s\\S]*?)${endTag}`, 'i');
  const match = html.match(regex);
  return match ? match[1].trim() : null;
}

/**
 * Extract the <title> from HTML
 */
function extractTitle(html) {
  const match = html.match(/<title>([^<]*)<\/title>/i);
  return match ? match[1].trim() : null;
}

/**
 * Extract all <style> blocks from HTML
 */
function extractStyles(html) {
  const styles = [];
  const regex = /<style[^>]*>([\s\S]*?)<\/style>/gi;
  let match;
  while ((match = regex.exec(html)) !== null) {
    styles.push(match[1].trim());
  }
  return styles.join('\n\n');
}

/**
 * Extract external script URLs (src attributes)
 */
function extractExternalScripts(html) {
  const scripts = [];
  const regex = /<script[^>]+src=["']([^"']+)["'][^>]*>/gi;
  let match;
  while ((match = regex.exec(html)) !== null) {
    scripts.push(match[1]);
  }
  return scripts;
}

/**
 * Extract inline scripts as { attrs, content } in document order.
 *
 * `attrs` is the raw attribute string from the opening tag (for example `
 * type="application/json" id="page-data"`). Callers must write it back onto
 * the emitted <script> tag. Reports can embed data blocks such as <script
 * type="application/json" id="page-data"> that a later script reads with
 * getElementById. Dropping the attributes turns the JSON into a script the
 * browser tries to run. The page then renders an empty table.
 */
function extractInlineScripts(html) {
  const scripts = [];
  // Match script tags without src attribute that have content
  const regex = /<script((?![^>]*\ssrc=)[^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = regex.exec(html)) !== null) {
    const content = match[2].trim();
    if (content) {
      scripts.push({ attrs: match[1], content });
    }
  }
  return scripts;
}

/**
 * Extract body content (everything between <body> and </body>)
 * Strips out script tags since we handle those separately
 */
function extractBody(html) {
  let body = extractBetween(html, '<body[^>]*>', '</body>') || '';
  // Remove all script tags (both with src and inline) since we handle them separately
  body = body.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '');
  return body.trim();
}

/**
 * Scope CSS selectors to prevent conflicts with site styles
 *
 * Transforms:
 *   body { ... } -> .report-slug { ... }
 *   * { ... } -> .report-slug * { ... }
 *   .class { ... } -> .report-slug .class { ... }
 *
 * The scoping keeps report styles inside their wrapper div.
 *
 * `scopeClass` is the full selector for the wrapper, for example
 * ".report-bubble_watch" or ".embed-bethany".
 */
function scopeCSS(css, scopeClass) {
  // Drop comments first. The splitter below collects everything since the last
  // "}" as the next selector. So a comment above a rule becomes part of it.
  // For example, this rule:
  //   /* Palette, header band */ :root { ... }
  // scopes to ".scope /* Palette, .scope header band */ :root". That selector
  // matches nothing, and the splitter also splits the commas inside the comment
  // as selectors. When that rule defines a report's design tokens, the whole
  // report loses its colors and spacing.
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');

  // Split CSS into rules (handling nested braces for @media etc.)
  let result = '';
  let depth = 0;
  let currentRule = '';

  for (let i = 0; i < css.length; i++) {
    const char = css[i];

    if (char === '{') {
      depth++;
      currentRule += char;
    } else if (char === '}') {
      depth--;
      currentRule += char;

      if (depth === 0) {
        // Process completed rule
        if (currentRule.trim().startsWith('@media')) {
          // Handle @media blocks
          result += scopeMediaBlock(currentRule, scopeClass);
        } else if (
          currentRule.trim().startsWith('@keyframes') ||
          currentRule.trim().startsWith('@-webkit-keyframes')
        ) {
          // Keep keyframes as-is
          result += currentRule;
        } else {
          // Regular rule
          result += scopeRule(currentRule, scopeClass);
        }
        currentRule = '';
      }
    } else {
      currentRule += char;
    }
  }

  // The site sets h1 and h2 to --navy-900 globally. A report heading with no
  // color rule of its own got that color. It showed navy on the report's dark
  // theme background (bethany.html, 1.62:1, 2026-11-17). Headings inside the
  // wrapper now inherit the report's text color. The :where() selector keeps this rule at
  // the wrapper's specificity, so any heading rule the report writes still
  // wins.
  const headingReset = `${scopeClass} :where(h1, h2, h3, h4, h5, h6) {\n  color: inherit;\n}\n`;
  return headingReset + result;
}

/**
 * Scope a single CSS rule
 */
function scopeRule(rule, scopeClass) {
  // Match selector and body
  const match = rule.match(/^([^{]+)\{([\s\S]*)\}$/);
  if (!match) {
    return rule;
  }

  const selector = match[1].trim();
  const body = match[2];

  // Transform selector
  const scopedSelector = scopeSelector(selector, scopeClass);
  return `${scopedSelector} {\n${body}}\n`;
}

/**
 * Scope a @media block
 */
function scopeMediaBlock(block, scopeClass) {
  // Extract media query and inner rules
  const mediaMatch = block.match(/@media([^{]+)\{([\s\S]*)\}$/);
  if (!mediaMatch) {
    return block;
  }

  const mediaQuery = mediaMatch[1].trim();
  const innerCSS = mediaMatch[2];

  // Scope inner rules
  const scopedInner = scopeCSS(innerCSS, scopeClass);

  return `@media ${mediaQuery} {\n${scopedInner}}\n`;
}

/**
 * Scope a single selector
 */
function scopeSelector(selector, scopeClass) {
  // Handle multiple selectors (comma-separated)
  return selector
    .split(',')
    .map(s => {
      s = s.trim();

      // body -> .report-slug
      if (s === 'body') {
        return scopeClass;
      }

      // :root and html name the document element, which sits above the
      // wrapper div, so a plain ".report-slug :root" prefix can never match.
      // Reports define their design tokens on :root. When that rule matches
      // nothing, every var() in the report is undefined and the page renders
      // unstyled. Map the cases separately:
      //   :root                      -> .report-slug
      //     (tokens go on the wrapper and do not change the site chrome)
      //   :root[data-theme='dark']   -> :root[data-theme='dark'] .report-slug
      //     (the report's theme script sets data-theme on <html>, so the
      //      qualifier has to stay on the document element)
      //   :root:not(...) .seg button -> :root:not(...) .report-slug .seg button
      const rootMatch = s.match(
        /^(?::root|html)(?![\w-])((?:\[[^\]]*\]|\([^)]*\)|[^\s>+~[(])*)\s*([\s\S]*)$/
      );
      if (rootMatch) {
        const qualifier = rootMatch[1];
        const rest = rootMatch[2];
        const scopedRest = rest ? scopeSelector(rest, scopeClass) : scopeClass;
        return qualifier ? `:root${qualifier} ${scopedRest}` : scopedRest;
      }

      // * -> .report-slug *
      if (s === '*') {
        return `${scopeClass} *`;
      }

      // body.class or body .class -> .report-slug.class or .report-slug .class
      if (s.startsWith('body')) {
        return s.replace(/^body/, scopeClass);
      }

      // Regular selectors -> .report-slug .selector
      return `${scopeClass} ${s}`;
    })
    .join(', ');
}

module.exports = {
  extractTitle,
  extractStyles,
  extractExternalScripts,
  extractInlineScripts,
  extractBody,
  scopeCSS,
};
