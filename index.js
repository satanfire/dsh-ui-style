/**
 * Host half of the DSH UI style bundle.
 *
 * Styling lives in the Client module. This half owns the one thing the browser
 * cannot do itself: read a provider subscription quota with a stored API key
 * and answer it as JSON on the shared Connection Fetch channel. The key never
 * leaves the Host.
 */

/** Exact Fetch route the Client calls; the browser reads it as `/api/...`. */
const USAGE_PATH = '/api/dsh-ui-style/usage';

/** Provider route served here, keyed by the LLM provider id it belongs to. */
const OPENCODE_GO = 'opencode-go';

/** Loader entry cap, copied from the shipped inventory reader. */
const MAX_ENTRIES = 10000;

/** Row defaults, applied when the profile config omits a field. */
const DEFAULTS = {
  usageUrl: 'https://opencode.ai/zen/go/v1/usage',
  credentialRef: 'OPENCODE_GO_API_KEY',
  billingUrl: 'https://opencode.ai/console',
  requestTimeoutMs: 8000,
  cacheSeconds: 60,
  refreshSeconds: 60,
};

/** Answer one route read with a JSON response. */
function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

/** Whether one configured value is an absolute http(s) URL. */
function isHttpUrl(text) {
  try {
    const url = new URL(text);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Whether one configured value can name a credential reference. */
function isCredentialRef(text) {
  return text.length <= 200 && !/\s/.test(text);
}

/**
 * Read one optional string field, recording a Standard Schema issue.
 * @param source - raw row config.
 * @param key - field name.
 * @param fallback - value used when the field is absent or invalid.
 * @param issues - issue list the validation result carries.
 * @param check - predicate the trimmed value must satisfy.
 * @param hint - what the value must be, for the issue message.
 * @returns the trimmed value, or the fallback.
 */
function readText(source, key, fallback, issues, check, hint) {
  const raw = source[key];
  if (raw === undefined) return fallback;
  if (typeof raw !== 'string' || raw.trim() === '' || !check(raw.trim())) {
    issues.push({ message: `${key} must be ${hint}`, path: [key] });
    return fallback;
  }
  return raw.trim();
}

/**
 * Read one optional integer field inside an inclusive range.
 * @param source - raw row config.
 * @param key - field name.
 * @param fallback - value used when the field is absent or invalid.
 * @param issues - issue list the validation result carries.
 * @param min - smallest accepted value.
 * @param max - largest accepted value.
 * @returns the value, or the fallback.
 */
function readInteger(source, key, fallback, issues, min, max) {
  const raw = source[key];
  if (raw === undefined) return fallback;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < min || raw > max) {
    issues.push({ message: `${key} must be an integer from ${min} to ${max}`, path: [key] });
    return fallback;
  }
  return raw;
}

/**
 * Row config: the quota endpoint, the credential it authenticates with, the
 * billing page, and the cadence the Client polls at. Declared as a Standard
 * Schema so the bundle stays dependency-free while the Loader still validates
 * the row and reports a bad value instead of starting with it.
 */
export const Config = {
  '~standard': {
    version: 1,
    vendor: '@satanfire/dsh-ui-style',
    /**
     * Normalize one row config: known fields are type-checked, omissions take
     * the defaults, and unknown fields are dropped.
     * @param value - raw row config.
     * @returns the complete config, or the validation issues.
     */
    validate(value) {
      const source = value !== null && typeof value === 'object' ? value : {};
      const issues = [];
      const config = {
        usageUrl: readText(source, 'usageUrl', DEFAULTS.usageUrl, issues, isHttpUrl, 'an http(s) URL'),
        credentialRef: readText(
          source,
          'credentialRef',
          DEFAULTS.credentialRef,
          issues,
          isCredentialRef,
          'a credential reference name',
        ),
        billingUrl: readText(source, 'billingUrl', DEFAULTS.billingUrl, issues, isHttpUrl, 'an http(s) URL'),
        requestTimeoutMs: readInteger(
          source,
          'requestTimeoutMs',
          DEFAULTS.requestTimeoutMs,
          issues,
          1000,
          60000,
        ),
        cacheSeconds: readInteger(source, 'cacheSeconds', DEFAULTS.cacheSeconds, issues, 0, 3600),
        refreshSeconds: readInteger(source, 'refreshSeconds', DEFAULTS.refreshSeconds, issues, 15, 3600),
      };
      return issues.length === 0 ? { value: config } : { issues };
    },
  },
};

/**
 * Read every Loader entry defensively: a generator is pulled one row at a time
 * so a bogus iterable cannot abort the Host.
 * @param ctx - the Host plugin Context.
 * @returns Loader entries, or an empty list when unavailable.
 */
function readEntries(ctx) {
  const loader = ctx.get('loader');
  if (loader === undefined || typeof loader.entries !== 'function') return [];
  try {
    const iterated = loader.entries();
    if (iterated === null || typeof iterated !== 'object') return [];
    if (typeof iterated[Symbol.iterator] !== 'function') return [];
    if (Number.isSafeInteger(iterated.length)) {
      if (iterated.length < 0 || iterated.length > MAX_ENTRIES) return [];
      return Array.from(iterated);
    }
    const rows = [];
    for (const row of iterated) {
      if (rows.length >= MAX_ENTRIES) return [];
      rows.push(row);
    }
    return rows;
  } catch {
    return [];
  }
}

/**
 * Resolve the credential reference the OpenCode Go route authenticates with.
 * The provider profile names it; the configured fallback answers when the
 * profile is mounted elsewhere or names none.
 * @param ctx - the Host plugin Context.
 * @param fallback - reference used when no profile names one.
 * @returns the reference to resolve.
 */
function keyRefFor(ctx, fallback) {
  for (const entry of readEntries(ctx)) {
    if (entry?.options?.name !== '@deepseek-ai/dsh-llm-pi-ai') continue;
    const profile = entry.options.config?.providers?.[OPENCODE_GO];
    const ref = profile?.apiKeyEnv;
    if (typeof ref === 'string' && ref !== '') return ref;
  }
  return fallback;
}

/** Keep only the fields the panel renders; never forward provider extras. */
function projectUsage(body) {
  const usage = body?.usage;
  if (usage === null || typeof usage !== 'object') return null;
  const windows = {};
  for (const name of ['rolling', 'weekly', 'monthly']) {
    const window = usage[name];
    if (window === null || typeof window !== 'object') continue;
    const percent = typeof window.percent === 'number' && Number.isFinite(window.percent) ? window.percent : null;
    if (percent === null) continue;
    windows[name] = {
      percent,
      status: typeof window.status === 'string' ? window.status : 'ok',
      resetsAt: typeof window.resetsAt === 'string' ? window.resetsAt : null,
    };
  }
  return Object.keys(windows).length === 0 ? null : windows;
}

/**
 * Mount the quota route.
 * @param ctx - the Host plugin Context.
 * @param config - validated row config.
 */
export function apply(ctx, config) {
  const settings = config === undefined || config === null ? { ...DEFAULTS } : config;
  const cacheMs = settings.cacheSeconds * 1000;
  /** Cached quota answers, owned by this activation so a config change clears them. */
  const cache = new Map();

  /**
   * Resolve one provider API key through the credentials service, which reads
   * the stored value before any ambient fallback.
   * @param ref - credential reference name.
   * @returns the secret, or null when it is unset.
   */
  async function readSecret(ref) {
    const credentials = ctx.get('credentials');
    if (credentials === undefined || typeof credentials.resolve !== 'function') return null;
    const resolved = await credentials.resolve(ref);
    if (resolved === undefined || resolved === null || typeof resolved.value !== 'string') return null;
    return resolved.value === '' ? null : resolved.value;
  }

  /** Read the OpenCode Go subscription quota with its platform API key. */
  async function readOpencodeGo() {
    const ref = keyRefFor(ctx, settings.credentialRef);
    const key = await readSecret(ref);
    if (key === null) return { ok: false, error: `missing-credential:${ref}` };
    const response = await fetch(settings.usageUrl, {
      method: 'GET',
      headers: {
        authorization: `Bearer ${key}`,
        'user-agent': 'dsh-ui-style/1.1',
        accept: 'application/json',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(settings.requestTimeoutMs),
    });
    if (!response.ok) return { ok: false, error: `http:${response.status}` };
    let body;
    try {
      body = await response.json();
    } catch {
      return { ok: false, error: 'protocol' };
    }
    const windows = projectUsage(body);
    if (windows === null) return { ok: false, error: 'protocol' };
    return { ok: true, at: Date.now(), usage: windows };
  }

  /** Provider id → quota reader. Another subscription adds one entry here. */
  const READERS = {
    [OPENCODE_GO]: readOpencodeGo,
  };

  /**
   * Read one provider quota, reusing the last answer inside the cache window.
   * @param provider - LLM provider id.
   * @returns the quota answer the Client renders.
   */
  async function readUsage(provider) {
    const reader = READERS[provider];
    if (reader === undefined) return { ok: false, error: 'unsupported-provider' };
    const cached = cache.get(provider);
    if (cached !== undefined && Date.now() - cached.at < cacheMs) return cached.value;
    let value;
    try {
      value = await reader();
    } catch (error) {
      if (error?.name === 'TimeoutError') value = { ok: false, error: 'timeout' };
      else value = { ok: false, error: 'network' };
    }
    cache.set(provider, { at: Date.now(), value });
    return value;
  }

  ctx.inject(['connection'], (scoped) => {
    const connection = scoped.connection;
    if (connection === undefined) return;
    const fetchChannel = connection.fetch;
    if (fetchChannel === undefined || typeof fetchChannel.register !== 'function') return;
    scoped.effect(
      () =>
        fetchChannel.register({
          path: USAGE_PATH,
          methods: ['POST'],
          requestBody: 'buffered',
          fetch: async (request) => {
            let payload = {};
            try {
              const parsed = await request.json();
              if (parsed !== null && typeof parsed === 'object') payload = parsed;
            } catch {
              payload = {};
            }
            const provider = typeof payload.provider === 'string' ? payload.provider : '';
            if (provider === '') return json({ ok: false, error: 'provider is required' }, 400);
            const value = await readUsage(provider);
            /* The Client renders the billing page and its own cadence from the
               same answer, so one config controls both halves. */
            return json({
              ...value,
              billingUrl: settings.billingUrl,
              refreshSeconds: settings.refreshSeconds,
            });
          },
        }),
      'dsh-ui-style: provider usage route',
    );
  });
}
