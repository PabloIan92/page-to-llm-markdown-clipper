# LLM Markdown & Table Clipper

Zero-tracking **Manifest V3 Chrome Extension** that turns messy web pages and HTML tables into clean **LLM-ready Markdown**, **RFC-4180 CSV / structured JSON tables**, **live token counts**, and **overlapping RAG chunks** — 100% locally in your browser.

- **Interactive Live Demo (CSP `connect-src 'none'`):** https://pabloian92.github.io/page-to-llm-markdown-clipper/
- **Latest Release (`v1.0.0` ZIP):** https://github.com/PabloIan92/page-to-llm-markdown-clipper/releases/tag/v1.0.0
- **Unlock Pro License on Gumroad:** https://pablian.gumroad.com/l/voenjr

---

## Why Developers Use It

Copying documentation pages, dashboards, or financial tables into ChatGPT, Claude, or vector databases usually drags along navbars, cookie modals, inline scripts, and broken table markup.

**LLM Markdown & Table Clipper** parses the active tab DOM locally using a zero-dependency HTML-to-Markdown & table extraction engine with **minimal Manifest V3 permissions** (`activeTab`, `scripting`, `storage`, `clipboardWrite`) — **no `<all_urls>` permission**, no remote proxy servers, and zero analytics.

---

## Free vs. Pro Features

| Feature | Free Tier | Pro Tier (Gumroad License Key) |
| --- | --- | --- |
| 1-click clean webpage &rarr; Markdown (strips nav, ads, scripts, footers) | Included | Included |
| Live token estimator (~4 chars/token) + word count + 128k context bar | Included | Included |
| 1-click Copy to Clipboard &amp; `.md` download | Included | Included |
| Primary HTML table &rarr; GFM Markdown or RFC-4180 CSV | Included | Included |
| **Batch Multi-Table Export** (all tables on page &rarr; JSON, CSV, MD) | Primary table only | **Unlocked** |
| **RAG Chunker** (`500` / `1000` / `2000` tokens, configurable overlap, YAML frontmatter) | Header preview | **Unlocked** |
| **Direct Apify Cloud Handoff** (pre-filled payloads for 3 live Actors) | View only | **1-Click Copy** |
| **Offline-Grace License Cache** (7-day grace window in `chrome.storage.local`) | N/A | **Included** |

### Gumroad Pro License Integration

Open the extension popup, click **License**, and paste your Gumroad license key. Verification runs directly against `https://api.gumroad.com/v2/licenses/verify` across active Pro license products (`voenjr`, `smojj`, `dtczmd`, `scdaox`, `loollg`), caches verified state in `chrome.storage.local`, and provides a 7-day offline-grace window so offline work is never interrupted.

### Direct Apify Cloud Handoff (Pro)

When a one-off browser clip needs scheduled cloud automation, copy pre-filled JSON payloads directly for:
- `pabloian92/pdf-table-extractor` — https://apify.com/pabloian92/pdf-table-extractor
- `pabloian92/rss-news-llm-aggregator` — https://apify.com/pabloian92/rss-news-llm-aggregator
- `pabloian92/woocommerce-store-product-scraper` — https://apify.com/pabloian92/woocommerce-store-product-scraper

---

## Quick Install (Chrome / Brave / Edge / Arc)

1. Download `page-to-llm-markdown-clipper-v1.0.0.zip` from [GitHub Releases](https://github.com/PabloIan92/page-to-llm-markdown-clipper/releases/latest).
2. Extract the ZIP to a folder on your machine.
3. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the extracted folder (containing `manifest.json`).

---

## Development & Testing

Zero runtime dependencies required (Node.js 20+ and Python 3.10+):

```bash
# Run full unit test suite (HTML->MD, tables, RFC-4180 CSV, JSON, RAG chunker, Gumroad license verification)
npm test

# Regenerate icons and build dist/page-to-llm-markdown-clipper-v1.0.0.zip + sync docs/converter.js
npm run build
```

## Security & Privacy

- **Minimal MV3 Permissions:** `activeTab`, `scripting`, `storage`, `clipboardWrite`.
- **Single Host Permission:** `https://api.gumroad.com/*` — used exclusively when verifying or revalidating a user-entered Gumroad license key.
- **No `<all_urls>`**, no background telemetry, and strict extension CSP (`script-src 'self'; object-src 'self';`).

## License

MIT — see [LICENSE](./LICENSE).
