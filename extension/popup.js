import {
  htmlToMarkdown,
  extractTables,
  tableToMarkdown,
  tablesToMarkdown,
  tableToCsv,
  tablesToCsv,
  tableToJson,
  tablesToJson,
  estimateTokens,
  chunkForRag,
  buildApifyPayloads,
} from './lib/converter.js';

import {
  loadLicenseState,
  verifyGumroadLicense,
  clearLicenseState,
  revalidateIfStale,
  hasFeatureAccess,
} from './lib/license.js';

const state = {
  activeTab: 'markdown',
  tableScope: 'primary', // 'primary' | 'all'
  tableFormat: 'markdown', // 'markdown' | 'csv' | 'json'
  page: {
    html: '',
    title: '',
    url: '',
  },
  markdown: '',
  tables: [],
  ragResult: null,
  license: { tier: 'free', valid: false },
};

const el = {
  tierBadge: document.getElementById('tierBadge'),
  toggleLicenseBtn: document.getElementById('toggleLicenseBtn'),
  licenseDrawer: document.getElementById('licenseDrawer'),
  licenseActiveInfo: document.getElementById('licenseActiveInfo'),
  licenseProductLabel: document.getElementById('licenseProductLabel'),
  licenseMetaLabel: document.getElementById('licenseMetaLabel'),
  deactivateLicenseBtn: document.getElementById('deactivateLicenseBtn'),
  licenseForm: document.getElementById('licenseForm'),
  licenseKeyInput: document.getElementById('licenseKeyInput'),
  activateLicenseBtn: document.getElementById('activateLicenseBtn'),
  licenseFeedback: document.getElementById('licenseFeedback'),

  pageTitle: document.getElementById('pageTitle'),
  pageHost: document.getElementById('pageHost'),
  refreshBtn: document.getElementById('refreshBtn'),
  pageErrorBox: document.getElementById('pageErrorBox'),

  statTokens: document.getElementById('statTokens'),
  statWords: document.getElementById('statWords'),
  statTables: document.getElementById('statTables'),
  statWindowPct: document.getElementById('statWindowPct'),
  windowMeterTrack: document.getElementById('windowMeterTrack'),
  windowMeterFill: document.getElementById('windowMeterFill'),
  tabTableCount: document.getElementById('tabTableCount'),

  optStripNoise: document.getElementById('optStripNoise'),
  optFrontmatter: document.getElementById('optFrontmatter'),
  markdownPreview: document.getElementById('markdownPreview'),
  copyMarkdownBtn: document.getElementById('copyMarkdownBtn'),
  downloadMarkdownBtn: document.getElementById('downloadMarkdownBtn'),

  tablesProGate: document.getElementById('tablesProGate'),
  tablesProGateTitle: document.getElementById('tablesProGateTitle'),
  tablesProGateReason: document.getElementById('tablesProGateReason'),
  tablesEmptyState: document.getElementById('tablesEmptyState'),
  tablesPreview: document.getElementById('tablesPreview'),
  copyTablesBtn: document.getElementById('copyTablesBtn'),
  downloadTablesBtn: document.getElementById('downloadTablesBtn'),

  ragMaxTokens: document.getElementById('ragMaxTokens'),
  ragOverlapTokens: document.getElementById('ragOverlapTokens'),
  ragSummaryBadge: document.getElementById('ragSummaryBadge'),
  ragProGate: document.getElementById('ragProGate'),
  ragPreview: document.getElementById('ragPreview'),
  copyRagBtn: document.getElementById('copyRagBtn'),
  downloadRagBtn: document.getElementById('downloadRagBtn'),

  apifyProGate: document.getElementById('apifyProGate'),
  apifyCards: document.getElementById('apifyCards'),
  toastMsg: document.getElementById('toastMsg'),
};

let toastTimer = null;
function showToast(msg) {
  el.toastMsg.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toastMsg.textContent = '';
  }, 2400);
}

async function copyText(text, label = 'Copied') {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    showToast(label);
  } catch {
    const tmp = document.createElement('textarea');
    tmp.value = text;
    document.body.appendChild(tmp);
    tmp.select();
    document.execCommand('copy');
    tmp.remove();
    showToast(label);
  }
}

function downloadFile(content, filename, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}

function slugifyFilename(title) {
  return (
    String(title || 'clipped-page')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'clipped-page'
  );
}

function renderLicenseUi() {
  const isPro = state.license?.tier === 'pro' && state.license?.valid;
  document.body.classList.toggle('is-pro', Boolean(isPro));
  el.tierBadge.textContent = isPro ? 'PRO' : 'FREE';
  el.tierBadge.className = `tier-pill ${isPro ? 'tier-pro' : 'tier-free'}`;

  if (isPro) {
    el.licenseActiveInfo.hidden = false;
    el.licenseProductLabel.textContent = `${state.license.productName || 'Pro Active'} (${state.license.productPermalink})`;
    const verifiedDate = state.license.verifiedAt ? new Date(state.license.verifiedAt).toLocaleDateString() : 'Active';
    el.licenseMetaLabel.textContent = state.license.offlineGrace
      ? `Offline grace active · Last verified ${verifiedDate}`
      : `Verified via Gumroad · ${verifiedDate}`;
  } else {
    el.licenseActiveInfo.hidden = true;
  }
}

function updateStats(text) {
  const stats = estimateTokens(text);
  el.statTokens.textContent = stats.tokens.toLocaleString();
  el.statWords.textContent = stats.words.toLocaleString();
  el.statTables.textContent = String(state.tables.length);
  el.tabTableCount.textContent = String(state.tables.length);

  const pct = Math.min(100, stats.windows.gpt4o_128k);
  el.statWindowPct.textContent = `${stats.windows.gpt4o_128k}%`;
  el.windowMeterTrack.setAttribute('aria-valuenow', String(Math.round(pct)));
  el.windowMeterFill.style.width = `${Math.max(stats.tokens > 0 ? 2 : 0, pct)}%`;
  el.windowMeterFill.classList.toggle('warn', stats.windows.gpt4o_128k >= 75);
}

function renderMarkdownPanel() {
  state.markdown = htmlToMarkdown(state.page.html, {
    url: state.page.url,
    title: state.page.title,
    stripNoise: el.optStripNoise.checked,
    includeFrontmatter: el.optFrontmatter.checked,
  });
  el.markdownPreview.value = state.markdown;
  el.copyMarkdownBtn.disabled = !state.markdown;
  el.downloadMarkdownBtn.disabled = !state.markdown;
  if (state.activeTab === 'markdown') {
    updateStats(state.markdown);
  }
}

function getTablesOutput() {
  if (state.tables.length === 0) return { text: '', locked: false, reason: '' };

  if (state.tableScope === 'all') {
    const gate = hasFeatureAccess(state.license, 'batch_all_tables');
    if (!gate.allowed) {
      return { text: '', locked: true, title: 'Batch All-Tables Export (Pro)', reason: gate.reason };
    }
  }
  if (state.tableFormat === 'json') {
    const gate = hasFeatureAccess(state.license, 'table_json_export');
    if (!gate.allowed) {
      return { text: '', locked: true, title: 'Structured JSON Export (Pro)', reason: gate.reason };
    }
  }

  const subset = state.tableScope === 'all' ? state.tables : [state.tables[0]];
  if (state.tableFormat === 'markdown') {
    return {
      text: state.tableScope === 'all' ? tablesToMarkdown(subset) : tableToMarkdown(subset[0]),
      locked: false,
    };
  }
  if (state.tableFormat === 'csv') {
    return {
      text: state.tableScope === 'all' ? tablesToCsv(subset) : tableToCsv(subset[0]),
      locked: false,
    };
  }
  return {
    text: state.tableScope === 'all' ? tablesToJson(subset) : tableToJson(subset[0]),
    locked: false,
  };
}

function renderTablesPanel() {
  const hasTables = state.tables.length > 0;
  el.tablesEmptyState.hidden = hasTables;
  el.tablesPreview.hidden = !hasTables;

  const out = getTablesOutput();
  if (!hasTables) {
    el.tablesProGate.hidden = true;
    el.tablesPreview.value = '';
    el.copyTablesBtn.disabled = true;
    el.downloadTablesBtn.disabled = true;
    return;
  }

  if (out.locked) {
    el.tablesProGate.hidden = false;
    el.tablesProGateTitle.textContent = out.title;
    el.tablesProGateReason.textContent = `${out.reason} Switch back to Primary + MD/CSV for instant free export.`;
    el.tablesPreview.value = 'Locked in Free tier — unlock Pro with a Gumroad license key to batch-export all tables or export structured JSON.';
    el.copyTablesBtn.disabled = true;
    el.downloadTablesBtn.disabled = true;
  } else {
    el.tablesProGate.hidden = true;
    el.tablesPreview.value = out.text;
    el.copyTablesBtn.disabled = !out.text;
    el.downloadTablesBtn.disabled = !out.text;
    if (state.activeTab === 'tables') {
      updateStats(out.text);
    }
  }
}

function renderRagPanel() {
  const maxTokens = Number(el.ragMaxTokens.value) || 1000;
  const overlapTokens = Number(el.ragOverlapTokens.value) || 100;
  state.ragResult = chunkForRag(state.markdown, {
    maxTokens,
    overlapTokens,
    url: state.page.url,
    title: state.page.title,
  });

  const total = state.ragResult.totalChunks;
  el.ragSummaryBadge.textContent = `${total} ${total === 1 ? 'chunk' : 'chunks'}`;

  const gate = hasFeatureAccess(state.license, 'rag_chunker');
  el.ragProGate.hidden = gate.allowed;

  if (!gate.allowed) {
    const firstChunk = state.ragResult.chunks[0];
    el.ragPreview.value = firstChunk
      ? `${firstChunk.frontmatter}\n\n${firstChunk.body.slice(0, 260)}...\n\n[Preview truncated — activate Pro to copy or download all ${total} overlapping RAG chunks]`
      : 'Extract a page first to preview RAG chunks.';
    el.copyRagBtn.disabled = true;
    el.downloadRagBtn.disabled = true;
  } else {
    el.ragPreview.value = state.ragResult.combinedMarkdown;
    el.copyRagBtn.disabled = total === 0;
    el.downloadRagBtn.disabled = total === 0;
    if (state.activeTab === 'rag') {
      updateStats(state.ragResult.combinedMarkdown);
    }
  }
}

function renderApifyPanel() {
  const gate = hasFeatureAccess(state.license, 'apify_handoff');
  el.apifyProGate.hidden = gate.allowed;
  const payloads = buildApifyPayloads({ url: state.page.url, title: state.page.title });

  el.apifyCards.textContent = '';
  for (const item of payloads) {
    const jsonStr = JSON.stringify(item.payload, null, 2);
    const card = document.createElement('article');
    card.className = 'apify-card';

    const head = document.createElement('div');
    head.className = 'apify-card-head';
    const title = document.createElement('strong');
    title.textContent = item.label;
    const slug = document.createElement('span');
    slug.className = 'apify-slug';
    slug.textContent = item.actorId;
    head.append(title, slug);

    const desc = document.createElement('p');
    desc.className = 'apify-desc';
    desc.textContent = item.description;

    const pre = document.createElement('pre');
    pre.className = 'apify-code';
    pre.textContent = jsonStr;

    const actions = document.createElement('div');
    actions.className = 'apify-actions';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn-primary btn-xs';
    copyBtn.textContent = gate.allowed ? 'Copy Actor JSON' : 'Pro Required to Copy';
    copyBtn.disabled = !gate.allowed;
    copyBtn.addEventListener('click', () => copyText(jsonStr, `Copied ${item.actorSlug} JSON`));

    const link = document.createElement('a');
    link.href = item.storeUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.className = 'link-inline';
    link.textContent = 'Open on Apify →';

    actions.append(copyBtn, link);
    card.append(head, desc, pre, actions);
    el.apifyCards.appendChild(card);
  }
}

function renderAllPanels() {
  renderLicenseUi();
  renderMarkdownPanel();
  renderTablesPanel();
  renderRagPanel();
  renderApifyPanel();
  updateStats(state.activeTab === 'tables' ? el.tablesPreview.value : state.markdown);
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.hidden = panel.id !== `panel-${tabName}`;
  });
  if (tabName === 'markdown') updateStats(state.markdown);
  else if (tabName === 'tables' && !getTablesOutput().locked) updateStats(el.tablesPreview.value);
  else if (tabName === 'rag' && state.ragResult) updateStats(state.ragResult.combinedMarkdown);
}

async function extractActiveTab() {
  el.pageErrorBox.hidden = true;
  el.pageTitle.textContent = 'Extracting active tab...';

  if (typeof chrome === 'undefined' || !chrome.tabs || !chrome.scripting) {
    state.page = {
      title: 'Local Preview Mode',
      url: 'https://example.com/preview',
      html: '<main><h1>Preview Mode</h1><p>Open inside Chrome to clip any active tab locally.</p></main>',
    };
    el.pageTitle.textContent = state.page.title;
    el.pageHost.textContent = 'example.com';
    state.tables = extractTables(state.page.html);
    renderAllPanels();
    return;
  }

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) {
      throw new Error('No active browser tab found.');
    }
    const tabUrl = tab.url || '';
    if (/^(chrome|edge|about|chrome-extension|devtools):/i.test(tabUrl)) {
      throw new Error('Browser internal pages cannot be scripted. Navigate to any http:// or https:// webpage.');
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => ({
        html: document.documentElement ? document.documentElement.outerHTML : '',
        title: document.title || '',
        url: window.location.href || '',
      }),
    });

    const payload = results?.[0]?.result;
    if (!payload || !payload.html) {
      throw new Error('Could not read DOM content from this page.');
    }

    state.page = payload;
    el.pageTitle.textContent = payload.title || 'Untitled Page';
    try {
      el.pageHost.textContent = new URL(payload.url).host;
    } catch {
      el.pageHost.textContent = payload.url;
    }

    state.tables = extractTables(state.page.html, { stripNoise: el.optStripNoise.checked });
    renderAllPanels();
  } catch (err) {
    el.pageTitle.textContent = 'Extraction unavailable';
    el.pageHost.textContent = '';
    el.pageErrorBox.hidden = false;
    el.pageErrorBox.textContent = err?.message || 'Unable to access the active tab.';
    state.page = { html: '', title: '', url: '' };
    state.tables = [];
    renderAllPanels();
  }
}

function bindEvents() {
  // Tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // License drawer toggle
  const openDrawer = (forceOpen = null) => {
    const shouldOpen = forceOpen !== null ? forceOpen : el.licenseDrawer.hidden;
    el.licenseDrawer.hidden = !shouldOpen;
    el.toggleLicenseBtn.setAttribute('aria-expanded', String(shouldOpen));
    if (shouldOpen) el.licenseKeyInput.focus();
  };

  el.toggleLicenseBtn.addEventListener('click', () => openDrawer());
  document.querySelectorAll('.js-open-license').forEach((btn) => {
    btn.addEventListener('click', () => openDrawer(true));
  });

  // License verification submit
  el.licenseForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const key = el.licenseKeyInput.value.trim();
    el.activateLicenseBtn.disabled = true;
    el.activateLicenseBtn.textContent = 'Checking...';
    el.licenseFeedback.className = 'feedback-msg';
    el.licenseFeedback.textContent = 'Verifying license with Gumroad...';

    const res = await verifyGumroadLicense(key, { incrementUsesCount: true });
    state.license = res;

    el.activateLicenseBtn.disabled = false;
    el.activateLicenseBtn.textContent = 'Verify';

    if (res.valid) {
      el.licenseKeyInput.value = '';
      el.licenseFeedback.className = 'feedback-msg ok';
      el.licenseFeedback.textContent = res.warning || `Pro unlocked via ${res.productPermalink}!`;
      renderAllPanels();
    } else {
      el.licenseFeedback.className = 'feedback-msg err';
      el.licenseFeedback.textContent = res.error || 'Invalid license key.';
    }
  });

  el.deactivateLicenseBtn.addEventListener('click', async () => {
    state.license = await clearLicenseState();
    el.licenseFeedback.className = 'feedback-msg';
    el.licenseFeedback.textContent = 'License removed. Switched to Free tier.';
    renderAllPanels();
  });

  // Refresh & Markdown toggles
  el.refreshBtn.addEventListener('click', () => extractActiveTab());
  el.optStripNoise.addEventListener('change', () => {
    state.tables = extractTables(state.page.html, { stripNoise: el.optStripNoise.checked });
    renderAllPanels();
  });
  el.optFrontmatter.addEventListener('change', () => {
    renderMarkdownPanel();
    renderRagPanel();
  });

  el.copyMarkdownBtn.addEventListener('click', () => copyText(state.markdown, 'Markdown copied'));
  el.downloadMarkdownBtn.addEventListener('click', () => {
    downloadFile(state.markdown, `${slugifyFilename(state.page.title)}.md`, 'text/markdown;charset=utf-8');
    showToast('Downloaded .md');
  });

  // Table scope & format buttons
  document.querySelectorAll('[data-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tableScope = btn.dataset.scope;
      document.querySelectorAll('[data-scope]').forEach((b) => b.classList.toggle('active', b === btn));
      renderTablesPanel();
    });
  });

  document.querySelectorAll('[data-format]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tableFormat = btn.dataset.format;
      document.querySelectorAll('[data-format]').forEach((b) => b.classList.toggle('active', b === btn));
      renderTablesPanel();
    });
  });

  el.copyTablesBtn.addEventListener('click', () => {
    const out = getTablesOutput();
    if (!out.locked && out.text) copyText(out.text, `${state.tableFormat.toUpperCase()} copied`);
  });

  el.downloadTablesBtn.addEventListener('click', () => {
    const out = getTablesOutput();
    if (out.locked || !out.text) return;
    const ext = state.tableFormat === 'markdown' ? 'md' : state.tableFormat;
    const mime =
      ext === 'csv'
        ? 'text/csv;charset=utf-8'
        : ext === 'json'
        ? 'application/json;charset=utf-8'
        : 'text/markdown;charset=utf-8';
    downloadFile(out.text, `${slugifyFilename(state.page.title)}-tables.${ext}`, mime);
    showToast(`Downloaded .${ext}`);
  });

  // RAG Chunker controls
  el.ragMaxTokens.addEventListener('change', () => renderRagPanel());
  el.ragOverlapTokens.addEventListener('change', () => renderRagPanel());
  el.copyRagBtn.addEventListener('click', () => {
    if (state.ragResult?.combinedMarkdown) {
      copyText(state.ragResult.combinedMarkdown, `Copied ${state.ragResult.totalChunks} chunks`);
    }
  });
  el.downloadRagBtn.addEventListener('click', () => {
    if (state.ragResult?.combinedMarkdown) {
      downloadFile(
        state.ragResult.combinedMarkdown,
        `${slugifyFilename(state.page.title)}-rag-chunks.md`,
        'text/markdown;charset=utf-8'
      );
      showToast('Downloaded RAG chunks');
    }
  });
}

async function init() {
  bindEvents();
  // Load cached license instantly without blocking UI
  state.license = await loadLicenseState();
  renderLicenseUi();
  await extractActiveTab();

  // Silent non-blocking revalidation if cached Pro license is stale (>24h)
  if (state.license.tier === 'pro') {
    revalidateIfStale().then((updated) => {
      if (updated && (updated.tier !== state.license.tier || updated.offlineGrace !== state.license.offlineGrace)) {
        state.license = updated;
        renderAllPanels();
      }
    }).catch(() => {});
  }
}

init();
