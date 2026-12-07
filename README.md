# LLM Markdown & Table Clipper: Local-First Chrome Extension for Every Developer & AI Team

Extract clean **LLM-ready Markdown**, **RFC-4180 CSV / JSON tables**, **live token counts**, and **overlapping RAG chunks** from any webpage in under 1 second. Built as a zero-tracking **Manifest V3 Chrome Extension** for any developer, data engineer, or AI team who wants clean context without navbars, ads, or remote scraping proxies.

- **Try Now (Interactive Browser Demo, Free):** [https://pabloian92.github.io/page-to-llm-markdown-clipper/](https://pabloian92.github.io/page-to-llm-markdown-clipper/)
- **Download Latest Release (`v1.0.0` ZIP):** [https://github.com/PabloIan92/page-to-llm-markdown-clipper/releases/tag/v1.0.0](https://github.com/PabloIan92/page-to-llm-markdown-clipper/releases/tag/v1.0.0)
- **Unlock Pro Tier via Gumroad License Key (`$29` one-time):** [https://pablian.gumroad.com/l/voenjr](https://pablian.gumroad.com/l/voenjr)

## Quick Install & Local Verification (60 Seconds)

1. Download `page-to-llm-markdown-clipper-v1.0.0.zip` from [GitHub Releases](https://github.com/PabloIan92/page-to-llm-markdown-clipper/releases/latest) and extract it.
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the extracted folder containing `manifest.json`.

Or clone and run the zero-dependency test suite locally (Node.js 20+):

```bash
git clone https://github.com/PabloIan92/page-to-llm-markdown-clipper.git
cd page-to-llm-markdown-clipper
npm test
npm run build
```

Verified test output (`12/12` passing in `91ms`):

```text
$ npm test
✔ htmlToMarkdown converts headings, code blocks, links, lists, and strips scripts/nav/ads (4.67ms)
✔ extractTables parses multiple tables to JSON, RFC-4180 CSV, and Markdown with escaping (1.60ms)
✔ chunkForRag enforces token bounds, overlap, and YAML frontmatter (1.21ms)
✔ Gumroad license verification: valid key activates Pro and supports all 5 product permalinks (1.25ms)
ℹ tests 12 | pass 12 | fail 0 | duration_ms 91.47
```

Sample structured JSON output produced by the local table & RAG engine:

```json
{
  "title": "Q4 API Pricing Benchmarks",
  "tokenEstimate": 412,
  "tablesExtracted": 2,
  "ragChunks": [
    {
      "chunkIndex": 1,
      "tokens": 412,
      "overlapTokens": 50,
      "format": "markdown-with-yaml-frontmatter"
    }
  ]
}
```

## Pricing: Free Tier vs. Pro Tier (`$29` One-Time)

Core Markdown clipping, token estimation, and primary table export are **free and open-source (MIT License)**. Unlocking Pro via any active Gumroad license key (starting at `$29` one-time via [MCP Server Launch Kit](https://pablian.gumroad.com/l/voenjr)) adds batch table extraction, full RAG chunking, and 1-click Apify Cloud handoff:

| Feature | Free Tier (`$0`) | Pro Tier (`$29` one-time Gumroad Key) |
| :--- | :--- | :--- |
| 1-click webpage to clean Markdown (strips nav, ads, scripts, footers) | Included | Included |
| Live token estimator (~4 chars/token) + word count + 128k context bar | Included | Included |
| 1-click Copy to Clipboard & `.md` download | Included | Included |
| Primary HTML table to GFM Markdown or RFC-4180 CSV | Included | Included |
| **Batch Multi-Table Export** (all tables on page to JSON, CSV, Markdown) | Primary table only | **Unlocked** |
| **RAG Chunker** (`500` / `1000` / `2000` tokens, overlap & YAML frontmatter) | Header preview | **Unlocked** |
| **Direct Apify Cloud Handoff** (pre-filled payloads for 3 live Actors) | View only | **1-Click Copy** |
| **Offline-Grace License Cache** (7-day window in `chrome.storage.local`) | N/A | **Included** |

### Direct Apify Cloud Handoff (Pro)

When a one-off browser clip needs scheduled cloud automation, copy pre-filled JSON payloads directly for:
- [PDF Table Extractor (`$0.01/PDF`)](https://apify.com/pabloian92/pdf-table-extractor)
- [RSS & News Multi-Feed Aggregator (`$0.002/feed`)](https://apify.com/pabloian92/rss-news-llm-aggregator)
- [WooCommerce Store Product Scraper (`$0.001/product`)](https://apify.com/pabloian92/woocommerce-store-product-scraper)

## Security, Privacy & Zero-Credentials Guarantee

- **Local-First & Read-Only:** Page parsing, table conversion, token counting, and RAG chunking execute strictly inside your browser tab with no data stored externally.
- **Minimal Manifest V3 Permissions:** Only `activeTab`, `scripting`, `storage`, and `clipboardWrite`. **No `<all_urls>` permission**, no background telemetry, and strict extension CSP (`script-src 'self'; object-src 'self';`).
- **Single Optional Host Permission:** `https://api.gumroad.com/*` is contacted exclusively when you manually paste a Pro license key to verify or revalidate it.

## FAQ

### Does the extension send my browsing history or page contents to any server?
No. The extension is 100% local-first and never uploads page HTML, clipped Markdown, or tables. The only network call it can make is verifying a Gumroad license key if you choose to activate Pro.

### Which Gumroad products unlock the Pro tier?
Open the extension popup, click **License**, and paste a valid license key from any of these 5 active products (`voenjr`, `smojj`, `dtczmd`, `scdaox`, `loollg`). Once verified, a 7-day offline-grace cache keeps Pro active even when working without internet access.

### Which browsers are supported?
Any Chromium-based browser supporting Manifest V3, including Google Chrome, Brave, Microsoft Edge, and Arc.

## License

MIT License. See [LICENSE](./LICENSE).
