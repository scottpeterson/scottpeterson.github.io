/**
 * copy-image.js - The Copy image button of the table pages and the reports
 *
 * PURPOSE:
 * Copies a picture of one part of the page: the element that the button names in
 * data-copy. If the browser cannot copy a picture, the button saves a PNG file.
 *
 * A hidden frame lays out a copy of that element at the width of a desktop page. A
 * phone and a computer thus make the same picture. The copy keeps the search, the
 * filters, and the sort of the page. The script then draws the text, the colors, and
 * the logos of the frame on a canvas.
 */

(function () {
  'use strict';

  const ADDRESS = 'thed3statlab.com';
  const ROWS = 25; // the most rows of one table in a picture
  const FRAME = 1560; // the width of the hidden page
  const WIDEST = 1496; // a wider table loses its last columns
  const MARGIN = 32;
  const HEAD = 112;
  const FOOT = 72;
  // A picture has no sort arrows, and less space in the cells than a page for touch.
  const COMPACT = `
    .stats-table .sort-indicator { display: none; }
    .stats-table :is(th, td) { padding: 8px 10px; }
    .stats-table.is-wide th { white-space: normal; }
    .stats-table.is-wide { width: ${WIDEST}px; }`;
  const LIMIT = 5000; // milliseconds for the styles, the logos, and the fonts

  /** Wait for the files, but not forever: a picture without one of them is still useful. */
  const inTime = files =>
    Promise.race([files, new Promise(done => setTimeout(done, LIMIT))]);

  const words = element =>
    element ? element.textContent.replace(/\s+/g, ' ').trim() : '';

  const UPDATED = /Updated [A-Z][a-z]+ \d+, \d{4}(, \d+:\d+ [AP]M ET)?/;

  /** The season, from the first text that has it. Some titles already have the season. */
  function seasonOf(title) {
    const texts = [...document.querySelectorAll('main p')].map(words);
    const found = texts
      .map(text => text.match(/^[^.]{0,20}\d{4}-\d\d season/)?.[0])
      .find(Boolean);
    return /\d{4}-\d\d/.test(title) ? undefined : found;
  }

  const isShown = element => element.getClientRects().length > 0;

  /** A table with no rows, for example a day with no games. */
  const isEmpty = area => area.querySelector('table') !== null;

  const chosen = select => words(select.selectedOptions[0]);

  /** The filters of a table page that are in use. */
  function filtersOfTable(area) {
    const title = words(document.querySelector('h1'));
    const controls = area.parentElement.querySelectorAll(
      '.table-controls input, .table-controls select'
    );
    return [...controls]
      .filter(c => (c.tagName === 'SELECT' ? c.selectedIndex > 0 : c.value))
      .map(c => (c.tagName === 'SELECT' ? chosen(c) : `"${c.value.trim()}"`))
      .filter(text => !title.includes(text));
  }

  /**
   * The filters of a report that are in use: a search, a date, and each pressed button.
   * The first button of a group shows everything, so it is not a filter.
   */
  function filtersOfReport() {
    const controls = document.querySelectorAll(
      '.report-wrapper :is(input, button[aria-pressed="true"])'
    );
    return [...controls].flatMap(control => {
      const group = control.parentElement;
      if (control.tagName === 'INPUT') {
        const label = control.type === 'date' ? words(control.labels[0]) : '';
        const value = control.value.trim();
        const text = label ? `${label} ${value}` : `"${value}"`;
        return value ? [text] : [];
      }
      const caption = words(group.previousElementSibling);
      const isDefault =
        control.matches(':first-child') && group.children.length > 1;
      if (caption === 'Theme' || isDefault) {
        return [];
      }
      const isGroup = group.children.length > 1;
      return [isGroup ? `${caption}: ${words(control)}` : words(control)];
    });
  }

  /** The words under the title: the part of the report, and the filters in use. */
  function partAndFilters(area) {
    const before = area.previousElementSibling;
    return [
      ...(before?.tagName === 'H2' ? [words(before)] : []),
      ...filtersOfTable(area),
      ...filtersOfReport(),
    ];
  }

  /** A copy of the area, with only the first rows that the visitor sees. */
  function copyOf(area, skip) {
    const copy = area.cloneNode(true);
    const before = [...area.querySelectorAll('*')];
    const after = [...copy.querySelectorAll('*')];
    const cuts = [];
    area.querySelectorAll('table').forEach(table => {
      if (table.parentElement.closest('table')) {
        return;
      }
      const rows = [...table.tBodies].flatMap(body => [...body.rows]);
      const shown = rows.filter(isShown);
      if (shown.length > ROWS) {
        cuts.push(shown.length);
      }
      const kept = new Set(shown.slice(0, ROWS));
      rows
        .filter(row => kept.has(row) === false)
        .forEach(row => after[before.indexOf(row)].remove());
    });
    copy
      .querySelectorAll(skip ? `script, ${skip}` : 'script')
      .forEach(element => element.remove());
    return { copy, cuts };
  }

  function loaded(target) {
    return new Promise(done => {
      target.addEventListener('load', done, { once: true });
      target.addEventListener('error', done, { once: true });
    });
  }

  /** The hidden frame, with the styles of the page and the same parents of the copy. */
  async function layOut(area, copy) {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = `position:fixed;left:-${FRAME * 2}px;top:0;width:${FRAME}px;height:1000px;border:0;visibility:hidden`;
    document.body.append(frame);
    const page = frame.contentDocument;
    // Without a doctype, a table does not inherit the text color and size of the page.
    page.open();
    page.write('<!doctype html><html></html>');
    page.close();
    page.documentElement.replaceWith(
      page.importNode(document.documentElement, false)
    );
    const root = page.documentElement;
    const head = page.createElement('head');
    const styles = [
      ...document.querySelectorAll('link[rel="stylesheet"], style'),
    ].map(style => page.importNode(style, true));
    const waits = styles.filter(s => s.tagName === 'LINK').map(loaded);
    let inner = page.importNode(copy, true);
    for (let at = area.parentElement; at !== document.documentElement;) {
      const parent = page.importNode(at, false);
      parent.style.maxWidth = 'none';
      parent.append(inner);
      inner = parent;
      at = at.parentElement;
    }
    root.append(head, inner);
    const compact = page.createElement('style');
    compact.textContent = COMPACT;
    head.append(...styles, compact);
    const images = [...page.images].filter(image => image.complete === false);
    images.forEach(image => {
      image.loading = 'eager';
    });
    waits.push(...images.map(loaded));
    await inTime(Promise.all(waits).then(() => page.fonts.ready));
    return frame;
  }

  /** Wrap the headers of a wide table. If it still does not fit, delete its last columns. */
  function fitColumns(root) {
    let cut = false;
    root.querySelectorAll('table').forEach(table => {
      table.classList.toggle(
        'is-wide',
        table.getBoundingClientRect().width > WIDEST
      );
      const hasSpans = table.querySelector('[colspan], [rowspan]') !== null;
      while (
        hasSpans === false &&
        table.getBoundingClientRect().width > WIDEST &&
        table.rows[0].cells.length > 2
      ) {
        [...table.rows].forEach(row => row.lastElementChild.remove());
        cut = true;
      }
    });
    return cut;
  }

  const isClear = color => /^(transparent|rgba\(.*, 0\))$/.test(color);

  function boxPath(ctx, rect, style) {
    const radius = Math.min(
      parseFloat(style.borderTopLeftRadius) || 0,
      rect.width / 2,
      rect.height / 2
    );
    ctx.beginPath();
    ctx.roundRect(rect.x, rect.y, rect.width, rect.height, radius);
  }

  /** The first gradient of a background, from the left to the right. */
  function gradientOf(ctx, rect, image) {
    const colors = image.startsWith('linear-gradient')
      ? image.match(/rgba?\([^)]*\)/g)
      : null;
    if (colors === null) {
      return null;
    }
    const gradient = ctx.createLinearGradient(rect.x, 0, rect.right, 0);
    colors.forEach((color, i) =>
      gradient.addColorStop(i / Math.max(colors.length - 1, 1), color)
    );
    return gradient;
  }

  function drawBox(ctx, rect, style) {
    const fills = [
      isClear(style.backgroundColor) ? null : style.backgroundColor,
      gradientOf(ctx, rect, style.backgroundImage),
    ].filter(Boolean);
    fills.forEach(fill => {
      boxPath(ctx, rect, style);
      ctx.fillStyle = fill;
      ctx.fill();
    });
    const sides = ['Top', 'Right', 'Bottom', 'Left'].map(side => ({
      side,
      width:
        style[`border${side}Style`] === 'none'
          ? 0
          : parseFloat(style[`border${side}Width`]),
      color: style[`border${side}Color`],
      dash: style[`border${side}Style`] === 'dashed',
    }));
    const isEven = sides.every(
      s => s.width === sides[0].width && s.color === sides[0].color
    );
    if (isEven) {
      const { width, color, dash } = sides[0];
      if (width > 0 && isClear(color) === false) {
        const inside = new DOMRect(
          rect.x + width / 2,
          rect.y + width / 2,
          rect.width - width,
          rect.height - width
        );
        boxPath(ctx, inside, style);
        ctx.setLineDash(dash ? [4, 3] : []);
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      return;
    }
    sides
      .filter(s => s.width > 0 && isClear(s.color) === false)
      .forEach(({ side, width, color }) => {
        ctx.fillStyle = color;
        ctx.fillRect(
          side === 'Right' ? rect.right - width : rect.x,
          side === 'Bottom' ? rect.bottom - width : rect.y,
          side === 'Left' || side === 'Right' ? width : rect.width,
          side === 'Top' || side === 'Bottom' ? width : rect.height
        );
      });
  }

  /** The lines of a text, each with the place where the browser put it. */
  function linesOf(node) {
    const range = node.ownerDocument.createRange();
    const lines = [];
    // A browser can start a new line after a hyphen, as in "At-Large%".
    for (const match of node.data.matchAll(/[^\s-]*-+|[^\s-]+/g)) {
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      const rects = [...range.getClientRects()].filter(r => r.width > 0);
      const last = lines[lines.length - 1];
      if (rects.length === 0) {
        continue;
      }
      if (last && Math.abs(last.y - rects[0].y) < 2) {
        const isNewWord = /\s/.test(node.data[match.index - 1]);
        last.text += `${isNewWord ? ' ' : ''}${match[0]}`;
        last.right = rects[0].right;
      } else {
        const { x, y, right } = rects[0];
        lines.push({ text: match[0], x, y, right });
      }
    }
    return lines;
  }

  function drawText(ctx, node, style) {
    ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    ctx.fillStyle = style.color;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const isUpper = style.textTransform === 'uppercase';
    linesOf(node).forEach(({ text, x, y, right }) => {
      const ascent = ctx.measureText(text).fontBoundingBoxAscent;
      const shown = isUpper ? text.toUpperCase() : text;
      ctx.fillText(shown, x, y + ascent, Math.max(right - x, 1));
    });
  }

  function drawNode(ctx, node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const style = getComputedStyle(node.parentElement);
      if (style.visibility !== 'hidden' || node.data.trim() === '') {
        drawText(ctx, node, style);
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return;
    }
    const style = getComputedStyle(node);
    const rect = node.getBoundingClientRect();
    // A mask is an icon, for example the arrow of a sortable column.
    const isIcon = (style.maskImage || 'none') !== 'none';
    if (style.display === 'none' || Number(style.opacity) === 0 || isIcon) {
      return;
    }
    ctx.save();
    ctx.globalAlpha *= Number(style.opacity);
    if (rect.width > 0 && rect.height > 0) {
      drawBox(ctx, rect, style);
    }
    if (node.tagName === 'IMG' && node.naturalWidth > 0) {
      const scale = Math.min(
        rect.width / node.naturalWidth,
        rect.height / node.naturalHeight
      );
      const width = node.naturalWidth * scale;
      const height = node.naturalHeight * scale;
      ctx.drawImage(
        node,
        rect.x + (rect.width - width) / 2,
        rect.y + (rect.height - height) / 2,
        width,
        height
      );
    }
    if (style.overflowX === 'hidden') {
      boxPath(ctx, rect, style);
      ctx.clip();
    }
    node.childNodes.forEach(child => drawNode(ctx, child));
    ctx.restore();
  }

  function titleFont(ctx, weight, size) {
    ctx.font = `${weight} ${size}px "IBM Plex Sans", system-ui, sans-serif`;
  }

  /** One line of text, cut with an ellipsis when it is wider than the room. */
  function fitText(ctx, text, x, y, room) {
    let shown = text;
    while (ctx.measureText(shown).width > room && shown.length > 1) {
      shown = `${shown.slice(0, -2).trimEnd()}\u2026`;
    }
    ctx.fillText(shown, x, y);
  }

  async function picture(area, { copyWidth, copySkip }) {
    const { copy, cuts } = copyOf(area, copySkip);
    const filters = partAndFilters(area);
    const frame = await layOut(area, copy);
    try {
      const inner = frame.contentDocument.querySelector('[data-copy-area]');
      const width = copyWidth ? `${copyWidth}px` : 'max-content';
      inner.style.cssText += `;width:${width};height:auto;max-width:none;max-height:none;overflow:visible`;
      inner.querySelectorAll('*').forEach(element => {
        if (['sticky', 'fixed'].includes(getComputedStyle(element).position)) {
          element.style.position = 'static';
        }
      });
      fitColumns(inner);
      return await paint(inner, cuts, filters);
    } finally {
      frame.remove();
    }
  }

  async function paint(inner, cuts, filters) {
    const fonts = [400, 600].map(w =>
      document.fonts.load(`${w} 16px "IBM Plex Sans"`)
    );
    await inTime(Promise.all(fonts));
    const place = inner.getBoundingClientRect();
    const height = HEAD + place.height + FOOT;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const title = words(document.querySelector('h1'));
    titleFont(ctx, 600, 28);
    const least = Math.ceil(ctx.measureText(title).width);
    const width = Math.max(place.width, least) + MARGIN * 2;
    canvas.width = Math.round(width * 2);
    canvas.height = Math.round(height * 2);
    ctx.scale(2, 2);
    // A report has its own colors, light or dark. A table page has the colors of the site.
    const look = getComputedStyle(inner);
    const color = (name, other) =>
      look.getPropertyValue(name).trim() || look.getPropertyValue(other).trim();
    ctx.fillStyle = look.getPropertyValue('--bg').trim() || '#fff';
    ctx.fillRect(0, 0, width, height);

    const rows = cuts.length === 1 ? [`First ${ROWS} of ${cuts[0]}`] : [];
    const about = [
      seasonOf(title),
      [...filters, ...rows].join(', '),
      // innerText leaves out hidden text, such as the time of the other sport.
      document
        .querySelector('main')
        .innerText.replace(/\s+/g, ' ')
        .match(UPDATED)?.[0],
    ];
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color('--ink', '--text-1');
    titleFont(ctx, 600, 28);
    const room = width - MARGIN * 2;
    ctx.fillText(title, MARGIN, 42);
    ctx.fillStyle = color('--muted', '--text-3');
    titleFont(ctx, 400, 16);
    fitText(ctx, about.filter(Boolean).join('. '), MARGIN, 78, room);

    ctx.save();
    ctx.translate((width - place.width) / 2 - place.x, HEAD - place.y);
    drawNode(ctx, inner);
    ctx.restore();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color('--ink', '--text-1');
    titleFont(ctx, 600, 24);
    ctx.fillText(ADDRESS, MARGIN, height - 36);
    return new Promise((done, fail) => {
      canvas.toBlob(
        blob => (blob ? done(blob) : fail(new Error('no picture'))),
        'image/png'
      );
    });
  }

  function save(blob) {
    const link = document.createElement('a');
    const page = window.location.pathname.split('/').pop().replace('.html', '');
    link.href = URL.createObjectURL(blob);
    link.download = `${page || 'table'}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  }

  function initButton(button) {
    const label = button.querySelector('span');
    const usual = label.textContent;
    let timer;
    let isBusy = false;

    function say(text) {
      clearTimeout(timer);
      label.textContent = text;
      timer = setTimeout(() => {
        label.textContent = usual;
      }, 2000);
    }

    async function copyPicture() {
      const area = document.querySelector(button.dataset.copy);
      // The rows did not arrive yet, or the page shows an error in their place.
      if (area.querySelector('.is-loading, .table-load-error')) {
        say('Not copied');
        return;
      }
      const rows = [...area.querySelectorAll('tbody tr')];
      if (rows.length > 0 ? rows.some(isShown) === false : isEmpty(area)) {
        say('No rows');
        return;
      }
      area.setAttribute('data-copy-area', '');
      const made = picture(area, button.dataset);
      try {
        // Safari copies only if write() starts in the click, so it gets the promise.
        const item = new ClipboardItem({ 'image/png': made });
        await navigator.clipboard.write([item]);
        say('Copied');
      } catch {
        try {
          save(await made);
          say('Saved');
        } catch (error) {
          console.error('Copy image:', error);
          say('Not copied');
        }
      }
    }

    button.addEventListener('click', async () => {
      if (isBusy) {
        return;
      }
      isBusy = true;
      clearTimeout(timer);
      label.textContent = usual;
      // Most pictures are ready before this label appears.
      timer = setTimeout(() => {
        label.textContent = 'Copying';
      }, 500);
      await copyPicture();
      isBusy = false;
    });
  }

  document.querySelectorAll('.copy-image[data-copy]').forEach(initButton);
})();
