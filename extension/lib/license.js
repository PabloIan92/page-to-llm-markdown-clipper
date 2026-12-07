/**
 * Gumroad License Verification & Freemium Feature Gate
 * Supports multi-product Pro unlocks with 7-day offline-grace caching.
 */

export const GUMROAD_VERIFY_URL = 'https://api.gumroad.com/v2/licenses/verify';
export const GUMROAD_CHECKOUT_URL = 'https://pablian.gumroad.com/l/voenjr';
export const PRO_PRODUCT_PERMALINKS = ['voenjr', 'smojj', 'dtczmd', 'scdaox', 'loollg'];
export const LICENSE_STORAGE_KEY = 'llmClipperLicenseState';

export const OFFLINE_GRACE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const REVALIDATE_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours

export const FREE_FEATURES = new Set([
  'markdown_clip',
  'primary_table_md',
  'primary_table_csv',
  'token_estimate',
  'clipboard_copy',
]);

export const PRO_FEATURES = {
  batch_all_tables: 'Batch export of all tables on the page requires a Pro license.',
  table_json_export: 'Structured JSON table export requires a Pro license.',
  rag_chunker: 'Token-bounded RAG chunking with YAML frontmatter requires a Pro license.',
  apify_handoff: 'Direct Apify Cloud Handoff payloads require a Pro license.',
};

/**
 * Default storage adapter wrapping chrome.storage.local when available,
 * with a clean in-memory fallback for non-extension runtimes.
 */
export function createDefaultStorage() {
  if (typeof globalThis.chrome !== 'undefined' && globalThis.chrome?.storage?.local) {
    return {
      async get(key) {
        const res = await globalThis.chrome.storage.local.get([key]);
        return res[key] ?? null;
      },
      async set(key, value) {
        await globalThis.chrome.storage.local.set({ [key]: value });
      },
      async remove(key) {
        await globalThis.chrome.storage.local.remove([key]);
      },
    };
  }
  const mem = new Map();
  return {
    async get(key) {
      return mem.has(key) ? mem.get(key) : null;
    },
    async set(key, value) {
      mem.set(key, value);
    },
    async remove(key) {
      mem.delete(key);
    },
  };
}

export function createFreeState() {
  return {
    tier: 'free',
    valid: false,
    licenseKey: '',
    productPermalink: '',
    productName: '',
    verifiedAt: null,
    lastCheckedAt: null,
    offlineGraceUntil: null,
    offlineGrace: false,
  };
}

/**
 * Check whether the cached Pro license is still within its offline grace window.
 */
export function isWithinOfflineGrace(state, now = Date.now()) {
  if (!state || state.tier !== 'pro' || !state.offlineGraceUntil) return false;
  const graceMs = Date.parse(state.offlineGraceUntil);
  return Number.isFinite(graceMs) && now < graceMs;
}

/**
 * Load persisted license state from storage without blocking on network.
 */
export async function loadLicenseState(storage = createDefaultStorage(), now = Date.now()) {
  const saved = await storage.get(LICENSE_STORAGE_KEY);
  if (!saved || saved.tier !== 'pro' || !saved.licenseKey) {
    return createFreeState();
  }
  if (!isWithinOfflineGrace(saved, now)) {
    return {
      ...saved,
      tier: 'free',
      valid: false,
      offlineGrace: false,
      expiredCache: true,
    };
  }
  return {
    ...saved,
    tier: 'pro',
    valid: true,
  };
}

/**
 * Clear stored license and revert cleanly to Free tier.
 */
export async function clearLicenseState(storage = createDefaultStorage()) {
  await storage.remove(LICENSE_STORAGE_KEY);
  return createFreeState();
}

/**
 * Verify a Gumroad license key across all accepted Pro product permalinks.
 * @param {string} rawKey
 * @param {{
 *   fetchFn?: typeof fetch,
 *   storage?: { get: Function, set: Function, remove: Function },
 *   permalinks?: string[],
 *   preferredPermalink?: string,
 *   incrementUsesCount?: boolean,
 *   now?: number,
 *   timeoutMs?: number,
 * }} options
 */
export async function verifyGumroadLicense(rawKey, options = {}) {
  const licenseKey = String(rawKey || '').trim();
  const now = options.now ?? Date.now();
  const fetchFn = options.fetchFn ?? globalThis.fetch;
  const storage = options.storage ?? createDefaultStorage();
  const incrementUsesCount = Boolean(options.incrementUsesCount);
  const timeoutMs = options.timeoutMs ?? 8000;

  if (licenseKey.length < 8) {
    return {
      ...createFreeState(),
      reason: 'invalid_format',
      error: 'Enter a valid Gumroad license key (at least 8 characters).',
    };
  }

  const baseList = Array.isArray(options.permalinks) && options.permalinks.length > 0
    ? [...options.permalinks]
    : [...PRO_PRODUCT_PERMALINKS];

  const cached = await storage.get(LICENSE_STORAGE_KEY);
  const preferred = options.preferredPermalink || (cached?.licenseKey === licenseKey ? cached?.productPermalink : '');
  const orderedPermalinks = preferred && baseList.includes(preferred)
    ? [preferred, ...baseList.filter((p) => p !== preferred)]
    : baseList;

  let hadNetworkError = false;
  let lastErrorMessage = '';

  for (const permalink of orderedPermalinks) {
    const body = new URLSearchParams({
      product_permalink: permalink,
      license_key: licenseKey,
      increment_uses_count: incrementUsesCount ? 'true' : 'false',
    });

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
      const response = await fetchFn(GUMROAD_VERIFY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: controller?.signal,
      });

      if (timer) clearTimeout(timer);

      if (response.status >= 500) {
        hadNetworkError = true;
        lastErrorMessage = `Gumroad license server returned HTTP ${response.status}.`;
        continue;
      }

      let data = null;
      try {
        data = await response.json();
      } catch {
        hadNetworkError = true;
        lastErrorMessage = 'Invalid response from Gumroad license server.';
        continue;
      }

      if (response.ok && data && data.success === true) {
        const purchase = data.purchase || {};
        if (purchase.refunded || purchase.chargebacked || purchase.disputed) {
          await storage.remove(LICENSE_STORAGE_KEY);
          return {
            ...createFreeState(),
            reason: 'revoked',
            error: 'This license was refunded or disputed and is no longer active.',
          };
        }

        const verifiedAt = new Date(now).toISOString();
        const offlineGraceUntil = new Date(now + OFFLINE_GRACE_MS).toISOString();
        const activeState = {
          tier: 'pro',
          valid: true,
          licenseKey,
          productPermalink: permalink,
          productName: String(purchase.product_name || `Pro License (${permalink})`),
          uses: Number(data.uses || 1),
          verifiedAt,
          lastCheckedAt: verifiedAt,
          offlineGraceUntil,
          offlineGrace: false,
          source: 'gumroad',
        };
        await storage.set(LICENSE_STORAGE_KEY, activeState);
        return activeState;
      }
    } catch (err) {
      if (timer) clearTimeout(timer);
      hadNetworkError = true;
      lastErrorMessage = err?.name === 'AbortError'
        ? 'License verification timed out.'
        : (err?.message || 'Network error while verifying license.');
    }
  }

  // Offline-grace fallback: if network failed and cached key matches & is still in grace window
  if (hadNetworkError && cached && cached.licenseKey === licenseKey && isWithinOfflineGrace(cached, now)) {
    const graceState = {
      ...cached,
      tier: 'pro',
      valid: true,
      offlineGrace: true,
      lastCheckedAt: new Date(now).toISOString(),
      source: 'cache',
      warning: 'Offline grace active — Pro stays unlocked while Gumroad is unreachable.',
    };
    await storage.set(LICENSE_STORAGE_KEY, graceState);
    return graceState;
  }

  if (hadNetworkError) {
    return {
      ...createFreeState(),
      networkError: true,
      reason: 'network_error',
      error: lastErrorMessage || 'Could not reach Gumroad to verify your license key.',
    };
  }

  // Confirmed invalid across all accepted product permalinks
  if (cached && cached.licenseKey === licenseKey) {
    await storage.remove(LICENSE_STORAGE_KEY);
  }
  return {
    ...createFreeState(),
    reason: 'invalid_key',
    error: 'License key not found for any active Pro product.',
  };
}

/**
 * Non-blocking re-validation for cached Pro licenses older than 24h.
 */
export async function revalidateIfStale(storage = createDefaultStorage(), options = {}) {
  const now = options.now ?? Date.now();
  const cached = await storage.get(LICENSE_STORAGE_KEY);
  if (!cached || cached.tier !== 'pro' || !cached.licenseKey) {
    return createFreeState();
  }

  const lastChecked = Date.parse(cached.lastCheckedAt || cached.verifiedAt || '');
  if (Number.isFinite(lastChecked) && now - lastChecked < REVALIDATE_INTERVAL_MS) {
    return { ...cached, valid: true };
  }

  return verifyGumroadLicense(cached.licenseKey, {
    ...options,
    storage,
    now,
    preferredPermalink: cached.productPermalink,
    incrementUsesCount: false,
  });
}

/**
 * Evaluate Free vs Pro access for a named capability.
 */
export function hasFeatureAccess(licenseState, featureName) {
  if (FREE_FEATURES.has(featureName)) {
    return { allowed: true, requiredTier: 'free', feature: featureName };
  }
  const isPro = Boolean(licenseState && licenseState.tier === 'pro' && licenseState.valid !== false);
  if (isPro) {
    return { allowed: true, requiredTier: 'pro', feature: featureName };
  }
  return {
    allowed: false,
    requiredTier: 'pro',
    feature: featureName,
    reason: PRO_FEATURES[featureName] || 'This feature requires an active Pro license.',
    upgradeUrl: GUMROAD_CHECKOUT_URL,
  };
}
