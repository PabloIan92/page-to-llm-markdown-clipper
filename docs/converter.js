/**
 * LLM Markdown & Table Clipper — Universal Core Engine
 * Zero dependencies. Runs identically in Chrome MV3, browser demos, and Node.js.
 */

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const RAW_TEXT_TAGS = new Set(['script', 'style', 'noscript', 'template']);

const ALWAYS_STRIP_TAGS = new Set([
  'script', 'style', 'noscript', 'template', 'iframe', 'object',
  'embed', 'svg', 'canvas', 'head', 'meta', 'link', 'title', 'button',
]);

const NOISE_TAGS = new Set(['nav', 'footer', 'aside']);

const NOISE_ROLES = new Set([
  'navigation', 'contentinfo', 'complementary', 'banner',
  'dialog', 'alertdialog', 'search',
]);

const NOISE_CLASS_ID_RE =
  /(^|[\s_-])(ad|ads|advert|advertisement|ad-slot|ad-banner|ad-container|sponsored|cookie-banner|cookie-consent|consent-modal|newsletter-popup|promo-banner|social-share|share-buttons|site-nav|site-footer|breadcrumb|breadcrumbs|sidebar|toc-sidebar)([\s_-]|$)/i;

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '-',
  mdash: '--',
  hellip: '...',
  copy: '(c)',
  reg: '(R)',
  trade: '(TM)',
  bull: '*',
  middot: '*',
  rarr: '->',
  larr: '<-',
  times: 'x',
  divide: '/',
  plusmn: '+/-',
  lsquo: "'",
  rsquo: "'",
  ldquo: '"',
  rdquo: '"',
};

/**
 * Decode standard HTML named and numeric entities.
 * @param {string} input
 * @returns {string}
 */
export function decodeHtmlEntities(input) {
  if (!input || !input.includes('&')) return input || '';
  return input.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]+);/g, (full, body) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const code = Number.parseInt(body.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : full;
    }
    if (body.startsWith('#')) {
      const code = Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : full;
    }
    const named = NAMED_ENTITIES[body.toLowerCase()];
    return named !== undefined ? named : full;
  });
}

/**
 * Parse raw attribute string into a lowercase key -> decoded value map.
 * @param {string} attrStr
 * @returns {Record<string, string>}
 */
function parseAttributes(attrStr) {
  const attrs = {};
  if (!attrStr || !attrStr.trim()) return attrs;
  const re = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(attrStr)) !== null) {
    const name = m[1].toLowerCase();
    const rawVal = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[name] = decodeHtmlEntities(rawVal);
  }
  return attrs;
}

/**
 * Lightweight, zero-dependency, XSS-safe HTML parser producing an AST.
 * @param {string} html
 * @returns {{ type: 'root', tag: '#root', attrs: Record<string,string>, children: any[] }}
 */
export function parseHtml(html) {
  const source = String(html || '');
  const root = { type: 'root', tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  const len = source.length;
  let i = 0;

  function current() {
    return stack[stack.length - 1];
  }

  function autoCloseIfNeeded(nextTag) {
    const top = current();
    if (!top || top.type !== 'element') return;
    if (nextTag === 'li' && top.tag === 'li') {
      stack.pop();
    } else if (nextTag === 'p' && top.tag === 'p') {
      stack.pop();
    } else if ((nextTag === 'td' || nextTag === 'th') && (top.tag === 'td' || top.tag === 'th')) {
      stack.pop();
    } else if (nextTag === 'tr') {
      while (stack.length > 1 && (current().tag === 'td' || current().tag === 'th' || current().tag === 'tr')) {
        stack.pop();
      }
    } else if (nextTag === 'thead' || nextTag === 'tbody' || nextTag === 'tfoot') {
      while (
        stack.length > 1 &&
        ['td', 'th', 'tr', 'thead', 'tbody', 'tfoot'].includes(current().tag)
      ) {
        stack.pop();
      }
    }
  }

  while (i < len) {
    const lt = source.indexOf('<', i);
    if (lt === -1) {
      const text = source.slice(i);
      if (text) current().children.push({ type: 'text', value: decodeHtmlEntities(text) });
      break;
    }

    if (lt > i) {
      const text = source.slice(i, lt);
      if (text) current().children.push({ type: 'text', value: decodeHtmlEntities(text) });
    }

    // Comment <!-- ... -->
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4);
      i = end === -1 ? len : end + 3;
      continue;
    }

    // Doctype / CDATA / processing instruction
    if (source[lt + 1] === '!' || source[lt + 1] === '?') {
      const end = source.indexOf('>', lt + 2);
      i = end === -1 ? len : end + 1;
      continue;
    }

    // Closing tag </tag>
    if (source[lt + 1] === '/') {
      const gt = source.indexOf('>', lt + 2);
      if (gt === -1) break;
      const closeTag = source.slice(lt + 2, gt).trim().toLowerCase().split(/\s+/)[0];
      for (let s = stack.length - 1; s >= 1; s--) {
        if (stack[s].tag === closeTag) {
          stack.length = s;
          break;
        }
      }
      i = gt + 1;
      continue;
    }

    // Opening tag — respect quoted attribute values when searching for '>'
    let gt = -1;
    let quote = '';
    for (let j = lt + 1; j < len; j++) {
      const ch = source[j];
      if (quote) {
        if (ch === quote) quote = '';
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        gt = j;
        break;
      }
    }

    if (gt === -1) {
      current().children.push({ type: 'text', value: decodeHtmlEntities(source.slice(lt)) });
      break;
    }

    const inner = source.slice(lt + 1, gt);
    const tagMatch = /^([a-zA-Z][a-zA-Z0-9:-]*)/.exec(inner);
    if (!tagMatch) {
      current().children.push({ type: 'text', value: '<' });
      i = lt + 1;
      continue;
    }

    const tag = tagMatch[1].toLowerCase();
    const selfClosing = /\/\s*$/.test(inner);
    const attrPart = inner.slice(tagMatch[0].length, selfClosing ? inner.lastIndexOf('/') : inner.length);
    const attrs = parseAttributes(attrPart);

    // Raw text elements like <script> and <style>: consume until matching </tag>
    if (RAW_TEXT_TAGS.has(tag)) {
      if (selfClosing) {
        i = gt + 1;
        continue;
      }
      const closeRe = new RegExp(`</${tag}\\s*>`, 'i');
      const rest = source.slice(gt + 1);
      const m = closeRe.exec(rest);
      const rawContent = m ? rest.slice(0, m.index) : rest;
      current().children.push({
        type: 'element',
        tag,
        attrs,
        children: rawContent ? [{ type: 'text', value: rawContent }] : [],
      });
      i = m ? gt + 1 + m.index + m[0].length : len;
      continue;
    }

    autoCloseIfNeeded(tag);

    const node = { type: 'element', tag, attrs, children: [] };
    current().children.push(node);

    if (!VOID_TAGS.has(tag) && !selfClosing) {
      stack.push(node);
    }

    i = gt + 1;
  }

  return root;
}

function findFirstByTag(node, tagName) {
  if (!node || !node.children) return null;
  for (const child of node.children) {
    if (child.type === 'element') {
      if (child.tag === tagName) return child;
      const found = findFirstByTag(child, tagName);
      if (found) return found;
    }
  }
  return null;
}

function hasDescendantTag(node, tagName) {
  return Boolean(findFirstByTag(node, tagName));
}

function isNoiseElement(node, stripNoise) {
  if (node.type !== 'element') return false;
  if (ALWAYS_STRIP_TAGS.has(node.tag)) return true;
  if (!stripNoise) return false;

  if (NOISE_TAGS.has(node.tag)) return true;
  const attrs = node.attrs || {};
  if ('hidden' in attrs || attrs['aria-hidden'] === 'true') return true;
  if (attrs.style && /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attrs.style)) return true;

  const role = (attrs.role || '').toLowerCase();
  if (NOISE_ROLES.has(role)) return true;

  // Strip site-level <header>, but keep article/main headers that wrap an <h1>
  if (node.tag === 'header') {
    if (!hasDescendantTag(node, 'h1')) return true;
  }

  const classAndId = `${attrs.class || ''} ${attrs.id || ''}`.trim();
  if (classAndId && NOISE_CLASS_ID_RE.test(classAndId)) {
    // Protect <main> or <article> from accidental class match
    if (node.tag !== 'main' && node.tag !== 'article' && node.tag !== 'body') {
      return true;
    }
  }
  return false;
}

function getRawText(node, preserveWs = false) {
  if (!node) return '';
  if (node.type === 'text') return node.value;
  if (node.type === 'element' && ALWAYS_STRIP_TAGS.has(node.tag)) return '';
  if (node.type === 'element' && node.tag === 'br') return '\n';
  const parts = (node.children || []).map((c) => getRawText(c, preserveWs));
  const joined = parts.join('');
  return preserveWs ? joined : joined.replace(/\s+/g, ' ').trim();
}

function resolveUrl(href, baseUrl) {
  const clean = (href || '').trim();
  if (!clean) return '';
  if (/^(javascript|data|vbscript):/i.test(clean)) return '';
  if (!baseUrl) return clean;
  try {
    return new URL(clean, baseUrl).toString();
  } catch {
    return clean;
  }
}

function detectCodeLanguage(node) {
  const candidates = [node];
  if (node.tag === 'pre' && node.children) {
    const codeChild = node.children.find((c) => c.type === 'element' && c.tag === 'code');
    if (codeChild) candidates.unshift(codeChild);
  }
  for (const el of candidates) {
    const attrs = el.attrs || {};
    if (attrs['data-lang']) return attrs['data-lang'].trim().toLowerCase();
    if (attrs['data-language']) return attrs['data-language'].trim().toLowerCase();
    const cls = attrs.class || '';
    const m = /(?:^|\s)(?:language|lang)-([a-zA-Z0-9_+#.-]+)/i.exec(cls);
    if (m) return m[1].toLowerCase();
  }
  return '';
}

function yamlQuote(value) {
  const str = String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ');
  return `"${str}"`;
}

/**
 * Extract structured table object from a <table> AST node.
 * @param {any} tableNode
 * @param {number} index
 * @param {string} fallbackCaption
 */
function parseTableNode(tableNode, index, fallbackCaption = '') {
  const captionNode = findFirstByTag(tableNode, 'caption');
  const caption =
    (captionNode ? getRawText(captionNode) : '') ||
    (tableNode.attrs && tableNode.attrs['aria-label']) ||
    fallbackCaption ||
    `Table ${index + 1}`;

  const theadRows = [];
  const bodyRows = [];

  function collectRows(node, inThead) {
    if (!node || !node.children) return;
    for (const child of node.children) {
      if (child.type !== 'element') continue;
      if (child.tag === 'table') continue; // skip nested tables inside cells
      if (child.tag === 'thead') {
        collectRows(child, true);
      } else if (child.tag === 'tbody' || child.tag === 'tfoot') {
        collectRows(child, false);
      } else if (child.tag === 'tr') {
        const cells = [];
        let thCount = 0;
        for (const cell of child.children || []) {
          if (cell.type !== 'element') continue;
          if (cell.tag !== 'td' && cell.tag !== 'th') continue;
          if (cell.tag === 'th') thCount++;
          const text = getRawText(cell).replace(/\s+/g, ' ').trim();
          const colspan = Math.max(1, Math.min(20, Number.parseInt(cell.attrs?.colspan || '1', 10) || 1));
          cells.push(text);
          for (let c = 1; c < colspan; c++) cells.push('');
        }
        if (cells.length > 0) {
          const rowInfo = { cells, isHeaderRow: inThead || (thCount > 0 && thCount === cells.length) };
          if (inThead) theadRows.push(rowInfo);
          else bodyRows.push(rowInfo);
        }
      } else {
        collectRows(child, inThead);
      }
    }
  }

  collectRows(tableNode, false);

  const allRows = [...theadRows, ...bodyRows];
  if (allRows.length === 0) return null;

  const colCount = Math.max(...allRows.map((r) => r.cells.length));
  if (colCount < 1) return null;

  let headerCells;
  let dataRowInfos;

  if (theadRows.length > 0) {
    headerCells = theadRows[theadRows.length - 1].cells;
    dataRowInfos = bodyRows;
  } else if (bodyRows[0].isHeaderRow || bodyRows.length >= 2) {
    headerCells = bodyRows[0].cells;
    dataRowInfos = bodyRows.slice(1);
  } else {
    headerCells = Array.from({ length: colCount }, (_, idx) => `Column ${idx + 1}`);
    dataRowInfos = bodyRows;
  }

  // Normalize headers and deduplicate for JSON record keys
  const rawHeaders = Array.from({ length: colCount }, (_, idx) => {
    const val = (headerCells[idx] || '').trim();
    return val || `Column ${idx + 1}`;
  });

  const seenHeaders = new Map();
  const headers = rawHeaders.map((h) => {
    const count = seenHeaders.get(h) || 0;
    seenHeaders.set(h, count + 1);
    return count === 0 ? h : `${h} (${count + 1})`;
  });

  const rows = dataRowInfos
    .map((r) => Array.from({ length: colCount }, (_, idx) => (r.cells[idx] ?? '').trim()))
    .filter((row) => row.some((cell) => cell.length > 0));

  const nonEmptyCells =
    headers.filter(Boolean).length + rows.reduce((acc, r) => acc + r.filter(Boolean).length, 0);
  if (nonEmptyCells < 2) return null;

  const records = rows.map((row) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = row[idx] ?? '';
    });
    return obj;
  });

  return {
    index,
    caption,
    headers,
    rows,
    records,
    rowCount: rows.length,
    colCount,
  };
}

/**
 * Escape a single cell for GFM Markdown tables.
 */
function escapeMdCell(value) {
  return String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .trim();
}

/**
 * Convert a single extracted table to GFM Markdown.
 * @param {{ caption?: string, headers: string[], rows: string[][] }} table
 * @param {{ includeCaption?: boolean }} options
 * @returns {string}
 */
export function tableToMarkdown(table, options = {}) {
  if (!table || !table.headers || table.headers.length === 0) return '';
  const headerLine = `| ${table.headers.map(escapeMdCell).join(' | ')} |`;
  const sepLine = `| ${table.headers.map(() => '---').join(' | ')} |`;
  const bodyLines = (table.rows || []).map(
    (row) => `| ${table.headers.map((_, idx) => escapeMdCell(row[idx] ?? '')).join(' | ')} |`
  );
  const lines = [headerLine, sepLine, ...bodyLines];
  if (options.includeCaption && table.caption) {
    return `### ${table.caption}\n\n${lines.join('\n')}`;
  }
  return lines.join('\n');
}

/**
 * Convert multiple extracted tables to GFM Markdown.
 */
export function tablesToMarkdown(tables) {
  if (!tables || tables.length === 0) return '';
  return tables
    .map((t) => tableToMarkdown(t, { includeCaption: tables.length > 1 }))
    .join('\n\n');
}

/**
 * Escape a single field according to RFC-4180 CSV rules.
 * @param {string} value
 * @returns {string}
 */
export function escapeCsvField(value) {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Convert a single extracted table to RFC-4180 CSV.
 * @param {{ headers: string[], rows: string[][] }} table
 * @param {{ crlf?: boolean }} options
 * @returns {string}
 */
export function tableToCsv(table, options = {}) {
  if (!table || !table.headers || table.headers.length === 0) return '';
  const eol = options.crlf === false ? '\n' : '\r\n';
  const lines = [
    table.headers.map(escapeCsvField).join(','),
    ...(table.rows || []).map((row) =>
      table.headers.map((_, idx) => escapeCsvField(row[idx] ?? '')).join(',')
    ),
  ];
  return lines.join(eol);
}

/**
 * Convert multiple tables to RFC-4180 CSV bundle.
 */
export function tablesToCsv(tables, options = {}) {
  if (!tables || tables.length === 0) return '';
  if (tables.length === 1) return tableToCsv(tables[0], options);
  const eol = options.crlf === false ? '\n' : '\r\n';
  return tables
    .map((t, idx) => `# Table ${idx + 1}: ${t.caption}${eol}${tableToCsv(t, options)}`)
    .join(`${eol}${eol}`);
}

/**
 * Convert a single table to formatted JSON.
 */
export function tableToJson(table) {
  if (!table) return 'null';
  return JSON.stringify(
    {
      caption: table.caption,
      headers: table.headers,
      rowCount: table.rowCount,
      colCount: table.colCount,
      rows: table.records,
    },
    null,
    2
  );
}

/**
 * Convert multiple tables to structured JSON.
 */
export function tablesToJson(tables) {
  return JSON.stringify(
    {
      tableCount: (tables || []).length,
      tables: (tables || []).map((t) => ({
        index: t.index,
        caption: t.caption,
        headers: t.headers,
        rowCount: t.rowCount,
        colCount: t.colCount,
        rows: t.records,
      })),
    },
    null,
    2
  );
}

/**
 * Extract all data HTML tables from raw HTML.
 * @param {string} html
 * @param {{ stripNoise?: boolean }} options
 */
export function extractTables(html, options = {}) {
  const stripNoise = options.stripNoise !== false;
  const ast = parseHtml(html);
  const tables = [];
  let lastHeading = '';

  function walk(node) {
    if (!node || !node.children) return;
    for (const child of node.children) {
      if (child.type !== 'element') continue;
      if (isNoiseElement(child, stripNoise)) continue;
      if (/^h[1-6]$/.test(child.tag)) {
        const text = getRawText(child);
        if (text) lastHeading = text;
        continue;
      }
      if (child.tag === 'table') {
        const parsed = parseTableNode(child, tables.length, lastHeading);
        if (parsed) tables.push(parsed);
        continue;
      }
      walk(child);
    }
  }

  walk(ast);
  return tables;
}

/**
 * Convert HTML into clean, LLM-ready Markdown.
 * @param {string} html
 * @param {{ url?: string, title?: string, stripNoise?: boolean, includeFrontmatter?: boolean, capturedAt?: string }} options
 * @returns {string}
 */
export function htmlToMarkdown(html, options = {}) {
  const {
    url = '',
    title = '',
    stripNoise = true,
    includeFrontmatter = false,
    capturedAt = new Date().toISOString(),
  } = options;

  const ast = parseHtml(html);
  const bodyNode = findFirstByTag(ast, 'body') || ast;

  // Prefer <main> or <article> when present with meaningful content
  let contentRoot = bodyNode;
  if (stripNoise) {
    const mainNode = findFirstByTag(bodyNode, 'main') || findFirstByTag(bodyNode, 'article');
    if (mainNode) {
      const mainLen = getRawText(mainNode).length;
      const bodyLen = getRawText(bodyNode).length;
      if (mainLen >= 80 && (bodyLen === 0 || mainLen / bodyLen >= 0.25)) {
        contentRoot = mainNode;
      }
    }
  }

  function renderChildren(node, ctx) {
    if (!node || !node.children) return '';
    return node.children.map((child) => renderNode(child, ctx)).join('');
  }

  function renderNode(node, ctx) {
    if (!node) return '';
    if (node.type === 'text') {
      if (ctx.inPre) return node.value;
      return node.value.replace(/\s+/g, ' ');
    }
    if (node.type !== 'element') return '';
    if (isNoiseElement(node, stripNoise)) return '';

    const tag = node.tag;

    if (/^h[1-6]$/.test(tag)) {
      const level = Number.parseInt(tag[1], 10);
      const text = renderChildren(node, ctx).replace(/\s+/g, ' ').trim();
      if (!text) return '';
      return `\n\n${'#'.repeat(level)} ${text}\n\n`;
    }

    if (tag === 'p') {
      const text = renderChildren(node, ctx).trim();
      return text ? `\n\n${text}\n\n` : '';
    }

    if (tag === 'br') {
      return ctx.inPre ? '\n' : '  \n';
    }

    if (tag === 'hr') {
      return '\n\n---\n\n';
    }

    if (tag === 'pre') {
      const lang = detectCodeLanguage(node);
      const raw = getRawText(node, true).replace(/^\n+|\n+$/g, '');
      const fence = raw.includes('```') ? '````' : '```';
      return `\n\n${fence}${lang}\n${raw}\n${fence}\n\n`;
    }

    if (tag === 'code') {
      if (ctx.inPre) return getRawText(node, true);
      const raw = getRawText(node, false);
      if (!raw) return '';
      if (raw.includes('`')) return `\`\` ${raw} \`\``;
      return `\`${raw}\``;
    }

    if (tag === 'strong' || tag === 'b') {
      const text = renderChildren(node, ctx).trim();
      return text ? `**${text}**` : '';
    }

    if (tag === 'em' || tag === 'i') {
      const text = renderChildren(node, ctx).trim();
      return text ? `*${text}*` : '';
    }

    if (tag === 'del' || tag === 's' || tag === 'strike') {
      const text = renderChildren(node, ctx).trim();
      return text ? `~~${text}~~` : '';
    }

    if (tag === 'a') {
      const label = renderChildren(node, ctx).replace(/\s+/g, ' ').trim();
      const href = resolveUrl(node.attrs?.href || '', url);
      if (!label) return '';
      if (!href) return label;
      return `[${label}](${href})`;
    }

    if (tag === 'img') {
      const alt = (node.attrs?.alt || '').replace(/\s+/g, ' ').trim();
      const src = resolveUrl(node.attrs?.src || '', url);
      if (!src || !alt) return '';
      return `![${alt}](${src})`;
    }

    if (tag === 'blockquote') {
      const inner = renderChildren(node, ctx).trim();
      if (!inner) return '';
      const quoted = inner
        .split('\n')
        .map((line) => (line.trim() ? `> ${line}` : '>'))
        .join('\n');
      return `\n\n${quoted}\n\n`;
    }

    if (tag === 'ul' || tag === 'ol') {
      const ordered = tag === 'ol';
      const depth = ctx.listDepth || 0;
      const indent = '  '.repeat(depth);
      let itemIndex = Number.parseInt(node.attrs?.start || '1', 10) || 1;
      const lines = [];

      for (const child of node.children || []) {
        if (child.type !== 'element' || child.tag !== 'li') continue;
        const bullet = ordered ? `${itemIndex++}. ` : '- ';
        const liContent = renderChildren(child, { ...ctx, listDepth: depth + 1 })
          .replace(/^\n+|\n+$/g, '')
          .replace(/\n{3,}/g, '\n\n');
        if (!liContent.trim()) continue;
        const subLines = liContent.split('\n');
        const first = subLines[0].trim();
        const rest = subLines
          .slice(1)
          .map((l) => (l.trim() ? `${indent}  ${l.trimStart()}` : ''))
          .filter(Boolean);
        lines.push(`${indent}${bullet}${first}${rest.length ? `\n${rest.join('\n')}` : ''}`);
      }

      if (lines.length === 0) return '';
      return depth === 0 ? `\n\n${lines.join('\n')}\n\n` : `\n${lines.join('\n')}`;
    }

    if (tag === 'table') {
      const parsed = parseTableNode(node, 0);
      if (!parsed) return '';
      return `\n\n${tableToMarkdown(parsed)}\n\n`;
    }

    const isBlock = [
      'div', 'section', 'article', 'main', 'header', 'figure', 'figcaption',
      'dl', 'dt', 'dd', 'details', 'summary', 'address',
    ].includes(tag);

    const rendered = renderChildren(node, ctx);
    if (!rendered.trim()) return '';
    return isBlock ? `\n\n${rendered.trim()}\n\n` : rendered;
  }

  let markdown = renderNode(contentRoot, { inPre: false, listDepth: 0 })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (includeFrontmatter) {
    const fm = [
      '---',
      `title: ${yamlQuote(title || 'Untitled Page')}`,
      `url: ${yamlQuote(url)}`,
      `captured_at: ${yamlQuote(capturedAt)}`,
      '---',
      '',
    ].join('\n');
    markdown = `${fm}${markdown}`;
  }

  return markdown;
}

/**
 * Estimate token count (~4 chars/token), word count, and LLM context window usage.
 * @param {string} text
 */
export function estimateTokens(text) {
  const str = String(text || '');
  const chars = str.length;
  const trimmed = str.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const lines = trimmed ? str.split(/\r?\n/).length : 0;
  const tokens = chars === 0 ? 0 : Math.ceil(chars / 4);

  return {
    chars,
    words,
    lines,
    tokens,
    windows: {
      gpt4o_128k: Number(((tokens / 128000) * 100).toFixed(2)),
      claude_200k: Number(((tokens / 200000) * 100).toFixed(2)),
      gemini_1m: Number(((tokens / 1000000) * 100).toFixed(3)),
    },
  };
}

/**
 * Split a single oversized block into pieces strictly <= maxChars.
 */
function splitOversizedBlock(block, maxChars) {
  if (block.length <= maxChars) return [block];
  const pieces = [];
  const sentences = block.split(/(?<=[.!?])\s+/);
  let buf = '';

  for (const sentence of sentences) {
    if (sentence.length > maxChars) {
      if (buf.trim()) {
        pieces.push(buf.trim());
        buf = '';
      }
      // Word-level fallback
      const words = sentence.split(/\s+/);
      let wordBuf = '';
      for (const word of words) {
        if (word.length > maxChars) {
          if (wordBuf.trim()) {
            pieces.push(wordBuf.trim());
            wordBuf = '';
          }
          for (let pos = 0; pos < word.length; pos += maxChars) {
            pieces.push(word.slice(pos, pos + maxChars));
          }
        } else if ((wordBuf ? `${wordBuf} ${word}` : word).length > maxChars) {
          pieces.push(wordBuf.trim());
          wordBuf = word;
        } else {
          wordBuf = wordBuf ? `${wordBuf} ${word}` : word;
        }
      }
      if (wordBuf.trim()) pieces.push(wordBuf.trim());
    } else if ((buf ? `${buf} ${sentence}` : sentence).length > maxChars) {
      pieces.push(buf.trim());
      buf = sentence;
    } else {
      buf = buf ? `${buf} ${sentence}` : sentence;
    }
  }
  if (buf.trim()) pieces.push(buf.trim());
  return pieces;
}

/**
 * Extract trailing ~targetChars on a clean word boundary for chunk overlap.
 */
function getOverlapTail(text, targetChars) {
  if (!text || targetChars <= 0) return '';
  if (text.length <= targetChars) return text;
  const slice = text.slice(text.length - targetChars);
  const firstSpace = slice.indexOf(' ');
  return firstSpace > 0 && firstSpace < slice.length - 1 ? slice.slice(firstSpace + 1).trim() : slice.trim();
}

/**
 * Split Markdown into token-bounded overlapping chunks with YAML frontmatter for RAG pipelines.
 * @param {string} markdown
 * @param {{ maxTokens?: number, overlapTokens?: number, url?: string, title?: string, capturedAt?: string }} options
 */
export function chunkForRag(markdown, options = {}) {
  const maxTokens = Math.max(50, Number(options.maxTokens) || 1000);
  const requestedOverlap = Math.max(0, Number(options.overlapTokens) || 0);
  const overlapTokens = Math.min(requestedOverlap, Math.floor(maxTokens * 0.4));
  const maxChars = maxTokens * 4;
  const overlapChars = overlapTokens * 4;
  const url = options.url || '';
  const title = options.title || 'Untitled Document';
  const capturedAt = options.capturedAt || new Date().toISOString();

  const cleaned = String(markdown || '').trim();
  if (!cleaned) {
    return {
      totalChunks: 0,
      maxTokens,
      overlapTokens,
      chunks: [],
      combinedMarkdown: '',
    };
  }

  // Split into paragraph/block units first
  const rawBlocks = cleaned.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  const atomicBlocks = [];
  for (const block of rawBlocks) {
    atomicBlocks.push(...splitOversizedBlock(block, Math.max(40, maxChars - overlapChars)));
  }

  const rawBodies = [];
  let current = '';

  for (const block of atomicBlocks) {
    const candidate = current ? `${current}\n\n${block}` : block;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) rawBodies.push(current);
      const tail = overlapChars > 0 ? getOverlapTail(current, overlapChars) : '';
      const withOverlap = tail ? `${tail}\n\n${block}` : block;
      current = withOverlap.length <= maxChars ? withOverlap : block.slice(0, maxChars);
    }
  }
  if (current) rawBodies.push(current);

  const total = rawBodies.length;
  const chunks = rawBodies.map((body, idx) => {
    const stats = estimateTokens(body);
    const frontmatter = [
      '---',
      `url: ${yamlQuote(url)}`,
      `title: ${yamlQuote(title)}`,
      `captured_at: ${yamlQuote(capturedAt)}`,
      `chunk_index: ${idx}`,
      `chunk_total: ${total}`,
      `estimated_tokens: ${stats.tokens}`,
      '---',
    ].join('\n');
    const fullText = `${frontmatter}\n\n${body}`;
    return {
      index: idx,
      total,
      tokens: stats.tokens,
      chars: body.length,
      frontmatter,
      body,
      fullText,
    };
  });

  return {
    totalChunks: total,
    maxTokens,
    overlapTokens,
    chunks,
    combinedMarkdown: chunks.map((c) => c.fullText).join('\n\n<!-- CHUNK_BREAK -->\n\n'),
  };
}

/**
 * Build pre-filled Apify Actor JSON payloads for direct cloud scaling handoff.
 * @param {{ url?: string, title?: string }} pageInfo
 */
export function buildApifyPayloads(pageInfo = {}) {
  const pageUrl = pageInfo.url || 'https://example.com/';
  let origin = 'https://example.com';
  try {
    origin = new URL(pageUrl).origin;
  } catch {
    origin = 'https://example.com';
  }

  return [
    {
      actorId: 'pabloian92/pdf-table-extractor',
      actorSlug: 'pdf-table-extractor',
      label: 'PDF Table Extractor',
      description: 'Extract structured tables and clean Markdown from linked PDF reports at scale.',
      storeUrl: 'https://apify.com/pabloian92/pdf-table-extractor',
      payload: {
        pdfUrls: [pageUrl.endsWith('.pdf') ? pageUrl : `${origin}/report.pdf`],
        outputFormat: 'markdown_and_json',
        includeTokenEstimate: true,
        sourcePage: pageUrl,
      },
    },
    {
      actorId: 'pabloian92/rss-news-llm-aggregator',
      actorSlug: 'rss-news-llm-aggregator',
      label: 'RSS & News LLM Aggregator',
      description: 'Continuously monitor this site feed and emit clean LLM-ready Markdown digests.',
      storeUrl: 'https://apify.com/pabloian92/rss-news-llm-aggregator',
      payload: {
        feedUrls: [`${origin}/feed/`, `${origin}/rss.xml`],
        maxItemsPerFeed: 25,
        outputFormat: 'markdown',
        deduplicateByUrl: true,
        sourceTitle: pageInfo.title || '',
      },
    },
    {
      actorId: 'pabloian92/woocommerce-store-product-scraper',
      actorSlug: 'woocommerce-store-product-scraper',
      label: 'WooCommerce Store Product Scraper',
      description: 'Crawl full product catalogs, pricing tables, and attributes from WooCommerce stores.',
      storeUrl: 'https://apify.com/pabloian92/woocommerce-store-product-scraper',
      payload: {
        storeUrl: origin,
        maxProducts: 250,
        includeVariations: true,
        exportFormat: 'json',
        seedUrl: pageUrl,
      },
    },
  ];
}
