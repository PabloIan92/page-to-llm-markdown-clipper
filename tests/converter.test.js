import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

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
} from '../extension/lib/converter.js';

import {
  PRO_PRODUCT_PERMALINKS,
  OFFLINE_GRACE_MS,
  verifyGumroadLicense,
  loadLicenseState,
  clearLicenseState,
  revalidateIfStale,
  hasFeatureAccess,
} from '../extension/lib/license.js';

function createMemoryStorage() {
  const store = new Map();
  return {
    async get(key) {
      return store.has(key) ? structuredClone(store.get(key)) : null;
    },
    async set(key, val) {
      store.set(key, structuredClone(val));
    },
    async remove(key) {
      store.delete(key);
    },
  };
}

test('htmlToMarkdown converts headings, code blocks, links, lists, and strips scripts/nav/ads', () => {
  const html = `
    <!doctype html>
    <html>
      <head>
        <title>Vector Indexing Guide</title>
        <style>.hidden { display: none; }</style>
        <script>console.log("should never appear <tag>");</script>
      </head>
      <body>
        <nav class="site-nav"><a href="/home">Home</a><a href="/pricing">Pricing</a></nav>
        <div class="cookie-banner">Accept cookies now!</div>
        <main>
          <h1>Vector Indexing Guide</h1>
          <p>Use <strong>clean Markdown</strong> and <code>chunkForRag()</code> for high-recall retrieval.</p>
          <h2>Quickstart</h2>
          <p>Read the <a href="/docs/api">API Reference</a> or visit <a href="https://example.org">Example</a>.</p>
          <p>Bad link: <a href="javascript:alert(1)">Click me</a>.</p>
          <pre><code class="language-python">def chunk_text(text: str) -> list[str]:
    return [text[i:i+400] for i in range(0, len(text), 400)]</code></pre>
          <ul>
            <li>Strip navigation chrome</li>
            <li>Preserve code indentation</li>
          </ul>
          <ol>
            <li>Extract DOM locally</li>
            <li>Copy to prompt</li>
          </ol>
          <div class="ad-banner">Buy crypto ads!</div>
        </main>
        <footer>Copyright 2026 Noise Footer</footer>
      </body>
    </html>
  `;

  const md = htmlToMarkdown(html, {
    url: 'https://docs.example.com/guides/vector',
    title: 'Vector Indexing Guide',
  });

  assert.match(md, /^# Vector Indexing Guide/m);
  assert.match(md, /^## Quickstart/m);
  assert.match(md, /\*\*clean Markdown\*\*/);
  assert.match(md, /`chunkForRag\(\)`/);
  assert.match(md, /\[API Reference\]\(https:\/\/docs\.example\.com\/docs\/api\)/);
  assert.match(md, /\[Example\]\(https:\/\/example\.org\/\)/);
  assert.doesNotMatch(md, /javascript:/i);
  assert.match(md, /```python\ndef chunk_text\(text: str\) -> list\[str\]:\n    return \[text\[i:i\+400\] for i in range\(0, len\(text\), 400\)\]\n```/);
  assert.match(md, /- Strip navigation chrome\n- Preserve code indentation/);
  assert.match(md, /1\. Extract DOM locally\n2\. Copy to prompt/);

  // Stripped noise assertions
  assert.doesNotMatch(md, /should never appear/);
  assert.doesNotMatch(md, /Accept cookies now/);
  assert.doesNotMatch(md, /Buy crypto ads/);
  assert.doesNotMatch(md, /Noise Footer/);
  assert.doesNotMatch(md, /HomePricing|\[Home\]/);
});

test('htmlToMarkdown emits valid YAML frontmatter when requested', () => {
  const md = htmlToMarkdown('<article><h1>Hello "World"</h1><p>Body text.</p></article>', {
    url: 'https://example.com/post',
    title: 'Hello "World"',
    includeFrontmatter: true,
    capturedAt: '2026-12-07T00:00:00.000Z',
  });

  assert.ok(md.startsWith('---\n'));
  assert.match(md, /title: "Hello \\"World\\""/);
  assert.match(md, /url: "https:\/\/example\.com\/post"/);
  assert.match(md, /captured_at: "2026-12-07T00:00:00\.000Z"/);
});

test('extractTables parses multiple tables to JSON, RFC-4180 CSV, and Markdown with escaping', () => {
  const html = `
    <main>
      <h2>Quarterly Revenue</h2>
      <table>
        <caption>Q4 Metrics</caption>
        <thead>
          <tr><th>Region</th><th>Notes</th><th>Revenue</th></tr>
        </thead>
        <tbody>
          <tr><td>North, America</td><td>Includes "Enterprise" tier</td><td>$120,000</td></tr>
          <tr><td>EMEA | EU</td><td>Standard<br>Renewal</td><td>$85,500</td></tr>
        </tbody>
      </table>

      <h2>Model Pricing</h2>
      <table>
        <tr><th>Model</th><th>Context</th><th>Price</th></tr>
        <tr><td>GPT-4o</td><td>128k</td><td>$2.50</td></tr>
        <tr><td>Claude 3.7</td><td>200k</td><td>$3.00</td></tr>
      </table>
    </main>
  `;

  const tables = extractTables(html);
  assert.equal(tables.length, 2);
  assert.equal(tables[0].caption, 'Q4 Metrics');
  assert.equal(tables[0].rowCount, 2);
  assert.equal(tables[0].colCount, 3);
  assert.equal(tables[1].caption, 'Model Pricing');

  // RFC-4180 CSV escaping checks (comma, doubled quotes, CRLF)
  const csv = tableToCsv(tables[0]);
  assert.ok(csv.includes('\r\n'), 'CSV must use CRLF per RFC-4180');
  const csvLines = csv.split('\r\n');
  assert.equal(csvLines[0], 'Region,Notes,Revenue');
  assert.equal(csvLines[1], '"North, America","Includes ""Enterprise"" tier","$120,000"');
  assert.equal(csvLines[2], 'EMEA | EU,Standard Renewal,"$85,500"');

  // Multi-table CSV bundle
  const allCsv = tablesToCsv(tables);
  assert.match(allCsv, /# Table 1: Q4 Metrics/);
  assert.match(allCsv, /# Table 2: Model Pricing/);

  // Markdown pipe escaping
  const md = tableToMarkdown(tables[0]);
  assert.match(md, /\| Region \| Notes \| Revenue \|/);
  assert.match(md, /\| EMEA \\\| EU \| Standard Renewal \| \$85,500 \|/);

  const allMd = tablesToMarkdown(tables);
  assert.match(allMd, /### Q4 Metrics/);
  assert.match(allMd, /### Model Pricing/);

  // Structured JSON export
  const singleJson = JSON.parse(tableToJson(tables[0]));
  assert.equal(singleJson.rows[0].Region, 'North, America');
  assert.equal(singleJson.rows[0].Notes, 'Includes "Enterprise" tier');

  const multiJson = JSON.parse(tablesToJson(tables));
  assert.equal(multiJson.tableCount, 2);
  assert.equal(multiJson.tables[1].rows[1].Model, 'Claude 3.7');
});

test('estimateTokens calculates ~4 chars/token, words, and context percentages', () => {
  const sample = 'alpha beta gamma delta '.repeat(20).trim();
  const stats = estimateTokens(sample);
  assert.equal(stats.words, 80);
  assert.equal(stats.tokens, Math.ceil(sample.length / 4));
  assert.ok(stats.windows.gpt4o_128k > 0);
  assert.ok(stats.windows.claude_200k > 0);

  const empty = estimateTokens('');
  assert.equal(empty.tokens, 0);
  assert.equal(empty.words, 0);
});

test('chunkForRag enforces token bounds, overlap, and YAML frontmatter', () => {
  const paragraphs = Array.from({ length: 14 }, (_, idx) =>
    `Paragraph ${idx + 1}: ` + `Tokenized retrieval benchmarks evaluate recall precision latency across chunks. `.repeat(6)
  ).join('\n\n');

  const res = chunkForRag(paragraphs, {
    maxTokens: 200,
    overlapTokens: 40,
    url: 'https://example.com/rag-spec',
    title: 'RAG Spec v2',
    capturedAt: '2026-12-07T02:00:00.000Z',
  });

  assert.ok(res.totalChunks >= 3, `expected >= 3 chunks, got ${res.totalChunks}`);
  for (let i = 0; i < res.chunks.length; i++) {
    const chunk = res.chunks[i];
    assert.equal(chunk.index, i);
    assert.equal(chunk.total, res.totalChunks);
    assert.ok(chunk.tokens <= 200, `chunk ${i} exceeded maxTokens: ${chunk.tokens}`);
    assert.match(chunk.frontmatter, /^---\nurl: "https:\/\/example\.com\/rag-spec"/);
    assert.match(chunk.frontmatter, /title: "RAG Spec v2"/);
    assert.match(chunk.frontmatter, /captured_at: "2026-12-07T02:00:00\.000Z"/);
    assert.match(chunk.frontmatter, new RegExp(`chunk_index: ${i}`));
    assert.match(chunk.frontmatter, new RegExp(`chunk_total: ${res.totalChunks}`));
  }

  // Verify consecutive overlap: trailing words of chunk 0 appear at start of chunk 1
  const tailWords = res.chunks[0].body.split(/\s+/).slice(-6).join(' ');
  assert.ok(
    res.chunks[1].body.includes(tailWords),
    `expected chunk 1 to include overlap tail "${tailWords}"`
  );
});

test('buildApifyPayloads pre-fills all 3 live Actors from page context', () => {
  const payloads = buildApifyPayloads({
    url: 'https://shop.example.com/catalog/widgets',
    title: 'Widgets Catalog',
  });
  assert.equal(payloads.length, 3);
  const slugs = payloads.map((p) => p.actorSlug);
  assert.deepEqual(slugs, [
    'pdf-table-extractor',
    'rss-news-llm-aggregator',
    'woocommerce-store-product-scraper',
  ]);
  assert.equal(payloads[2].payload.storeUrl, 'https://shop.example.com');
  assert.equal(payloads[1].payload.sourceTitle, 'Widgets Catalog');
});

test('Gumroad license verification: valid key activates Pro and supports all 5 product permalinks', async () => {
  assert.deepEqual(PRO_PRODUCT_PERMALINKS, ['voenjr', 'smojj', 'dtczmd', 'scdaox', 'loollg']);
  const storage = createMemoryStorage();
  const attempted = [];

  const mockFetch = async (_url, init) => {
    const params = new URLSearchParams(init.body);
    const slug = params.get('product_permalink');
    attempted.push(slug);
    if (slug === 'dtczmd') {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            success: true,
            uses: 2,
            purchase: {
              refunded: false,
              chargebacked: false,
              disputed: false,
              product_name: 'Developer Pro Bundle',
            },
          };
        },
      };
    }
    return {
      ok: false,
      status: 404,
      async json() {
        return { success: false, message: 'Not found' };
      },
    };
  };

  const now = Date.parse('2026-12-07T02:30:00.000Z');
  const res = await verifyGumroadLicense('ABCD-1234-EFGH-5678', {
    fetchFn: mockFetch,
    storage,
    now,
  });

  assert.equal(res.valid, true);
  assert.equal(res.tier, 'pro');
  assert.equal(res.productPermalink, 'dtczmd');
  assert.equal(res.source, 'gumroad');
  assert.deepEqual(attempted, ['voenjr', 'smojj', 'dtczmd']);

  const loaded = await loadLicenseState(storage, now + 1000);
  assert.equal(loaded.tier, 'pro');
  assert.equal(hasFeatureAccess(loaded, 'rag_chunker').allowed, true);
  assert.equal(hasFeatureAccess(loaded, 'batch_all_tables').allowed, true);
});

test('Gumroad license verification: invalid key and refunded key stay on Free tier', async () => {
  const storage = createMemoryStorage();

  const invalidFetch = async () => ({
    ok: false,
    status: 404,
    async json() {
      return { success: false };
    },
  });

  const invalidRes = await verifyGumroadLicense('INVALID-KEY-0000', {
    fetchFn: invalidFetch,
    storage,
  });
  assert.equal(invalidRes.valid, false);
  assert.equal(invalidRes.tier, 'free');
  assert.equal(invalidRes.reason, 'invalid_key');

  // Feature gate checks on Free tier
  assert.equal(hasFeatureAccess(invalidRes, 'markdown_clip').allowed, true);
  assert.equal(hasFeatureAccess(invalidRes, 'primary_table_csv').allowed, true);
  const ragGate = hasFeatureAccess(invalidRes, 'rag_chunker');
  assert.equal(ragGate.allowed, false);
  assert.match(ragGate.upgradeUrl, /gumroad\.com/);

  // Refunded license check
  const refundedFetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return {
        success: true,
        purchase: { refunded: true, chargebacked: false, disputed: false },
      };
    },
  });
  const refRes = await verifyGumroadLicense('REFUNDED-KEY-9999', {
    fetchFn: refundedFetch,
    storage,
  });
  assert.equal(refRes.valid, false);
  assert.equal(refRes.reason, 'revoked');
});

test('Gumroad license verification: network error falls back to offline grace cache when previously verified', async () => {
  const storage = createMemoryStorage();
  const t0 = Date.parse('2026-12-07T00:00:00.000Z');

  // Initial successful verification
  const okFetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return {
        success: true,
        uses: 1,
        purchase: { refunded: false, product_name: 'LLM Clipper Pro' },
      };
    },
  });
  const first = await verifyGumroadLicense('PRO-KEY-7777-8888', {
    fetchFn: okFetch,
    storage,
    now: t0,
  });
  assert.equal(first.tier, 'pro');

  // 2 days later, network is down -> offline grace must keep Pro active!
  const offlineFetch = async () => {
    throw new Error('ECONNREFUSED');
  };
  const t2Days = t0 + 2 * 24 * 60 * 60 * 1000;
  const revalidated = await revalidateIfStale(storage, {
    fetchFn: offlineFetch,
    now: t2Days,
  });
  assert.equal(revalidated.valid, true);
  assert.equal(revalidated.tier, 'pro');
  assert.equal(revalidated.offlineGrace, true);
  assert.equal(revalidated.source, 'cache');

  // After 8 days (past 7-day grace window), offline must NOT grant Pro
  const t8Days = t0 + OFFLINE_GRACE_MS + 24 * 60 * 60 * 1000;
  const expired = await verifyGumroadLicense('PRO-KEY-7777-8888', {
    fetchFn: offlineFetch,
    storage,
    now: t8Days,
  });
  assert.equal(expired.valid, false);
  assert.equal(expired.tier, 'free');
  assert.equal(expired.networkError, true);

  // Clear license works cleanly
  const cleared = await clearLicenseState(storage);
  assert.equal(cleared.tier, 'free');
});

test('extractTables handles colspan and deduplicates identical header names', () => {
  const html = `
    <table>
      <thead>
        <tr><th>Metric</th><th>Value</th><th>Value</th></tr>
      </thead>
      <tbody>
        <tr><td colspan="2">Combined Row</td><td>42</td></tr>
        <tr><td>Latency</td><td>12ms</td><td>18ms</td></tr>
      </tbody>
    </table>
  `;
  const tables = extractTables(html);
  assert.equal(tables.length, 1);
  assert.deepEqual(tables[0].headers, ['Metric', 'Value', 'Value (2)']);
  assert.equal(tables[0].rows[0].length, 3);
  assert.equal(tables[0].records[1]['Value (2)'], '18ms');
});

test('chunkForRag splits an oversized single paragraph strictly within maxTokens', () => {
  const megaParagraph = 'Semantic retrieval chunks must stay strictly under context limits. '.repeat(45);
  const res = chunkForRag(megaParagraph, { maxTokens: 120, overlapTokens: 20 });
  assert.ok(res.totalChunks >= 5);
  for (const chunk of res.chunks) {
    assert.ok(chunk.tokens <= 120, `oversized chunk detected: ${chunk.tokens} tokens`);
  }
});

test('manifest.json is valid MV3 with minimal permissions, no <all_urls>, and existing PNG icons', () => {
  const manifestPath = path.join(ROOT, 'extension', 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'storage', 'clipboardWrite']);
  assert.deepEqual(manifest.host_permissions, ['https://api.gumroad.com/*']);
  assert.ok(!JSON.stringify(manifest).includes('<all_urls>'));

  for (const size of ['16', '48', '128']) {
    const iconRel = manifest.icons[size];
    const iconPath = path.join(ROOT, 'extension', iconRel);
    assert.ok(fs.existsSync(iconPath), `missing icon ${iconRel}`);
    const sig = fs.readFileSync(iconPath).subarray(0, 8);
    assert.deepEqual([...sig], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], `${iconRel} must be valid PNG`);
  }
});

