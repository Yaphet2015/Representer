/** BYOK public web search adapters (Tavily, Brave, SearXNG). All requests strictly omit cookies. */
import { resolveSearchConfig, type SearchConfig } from './external-sources';

export const WEB_SEARCH_TIMEOUT_MS = 12_000;
export const WEB_SEARCH_DEFAULT_RESULTS = 5;
export const WEB_SEARCH_MAX_RESULTS = 8;

export interface WebSearchHit {
  title: string;
  url: string;
  snippet: string;
}

export type WebSearchResult =
  | { ok: true; provider: string; query: string; hits: WebSearchHit[] }
  | { ok: false; unconfigured?: boolean; error: string };

export interface WebSearchDeps {
  fetch?: typeof fetch;
  timeoutMs?: number;
  signal?: AbortSignal;
}

function clampResults(n?: number): number {
  if (!n || !Number.isFinite(n)) return WEB_SEARCH_DEFAULT_RESULTS;
  return Math.max(1, Math.min(WEB_SEARCH_MAX_RESULTS, Math.round(n)));
}

function cleanSnippet(s: unknown): string {
  return String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 320);
}

function isHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** A search provider is usable only when its required API key or URL is configured. */
export function isSearchConfigured(config?: Partial<SearchConfig> | null): boolean {
  const cfg = resolveSearchConfig(config);
  if (cfg.provider === 'tavily' || cfg.provider === 'brave') return Boolean(cfg.apiKey);
  if (cfg.provider === 'searxng') return Boolean(cfg.baseUrl && isHttpUrl(cfg.baseUrl));
  return false;
}

export async function runWebSearch(
  query: string,
  config: Partial<SearchConfig> | undefined,
  maxResults?: number,
  deps: WebSearchDeps = {},
): Promise<WebSearchResult> {
  const q = query.trim();
  if (!q) return { ok: false, error: 'Search query cannot be empty.' };

  const cfg = resolveSearchConfig(config);
  const count = clampResults(maxResults);

  if (cfg.provider === 'none') {
    return {
      ok: false,
      unconfigured: true,
      error: 'No web search provider is configured yet. Open Representer Settings → Web Search to configure Tavily, Brave Search, or SearXNG. You can still use fetch_public_url to read any public URL directly.',
    };
  }
  if ((cfg.provider === 'tavily' || cfg.provider === 'brave') && !cfg.apiKey) {
    return {
      ok: false,
      unconfigured: true,
      error: `Search provider "${cfg.provider}" requires an API key. Please add it in Representer Settings → Web Search.`,
    };
  }
  if (cfg.provider === 'searxng' && (!cfg.baseUrl || !isHttpUrl(cfg.baseUrl))) {
    return {
      ok: false,
      unconfigured: true,
      error: 'SearXNG requires a valid http(s) Base URL in Representer Settings → Web Search.',
    };
  }

  const doFetch = deps.fetch ?? fetch;
  const timeoutMs = deps.timeoutMs ?? WEB_SEARCH_TIMEOUT_MS;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error('Search timed out')), timeoutMs);
  const onOuterAbort = () => ac.abort(deps.signal?.reason);
  if (deps.signal?.aborted) ac.abort(deps.signal.reason);
  else deps.signal?.addEventListener('abort', onOuterAbort, { once: true });

  try {
    if (cfg.provider === 'tavily') {
      const res = await doFetch('https://api.tavily.com/search', {
        method: 'POST',
        credentials: 'omit',
        signal: ac.signal,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ api_key: cfg.apiKey, query: q, max_results: count, search_depth: 'basic' }),
      });
      if (!res.ok) return { ok: false, error: `Tavily search failed (HTTP ${res.status}).` };
      const data = (await res.json()) as { results?: Array<{ title?: string; url?: string; content?: string }> };
      const hits: WebSearchHit[] = (data.results ?? [])
        .filter((r) => typeof r.url === 'string' && isHttpUrl(r.url))
        .slice(0, count)
        .map((r) => ({ title: String(r.title || r.url), url: r.url!, snippet: cleanSnippet(r.content) }));
      return { ok: true, provider: 'tavily', query: q, hits };
    }

    if (cfg.provider === 'brave') {
      const endpoint = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}&count=${count}`;
      const res = await doFetch(endpoint, {
        method: 'GET',
        credentials: 'omit',
        signal: ac.signal,
        headers: { Accept: 'application/json', 'X-Subscription-Token': cfg.apiKey! },
      });
      if (!res.ok) return { ok: false, error: `Brave search failed (HTTP ${res.status}).` };
      const data = (await res.json()) as { web?: { results?: Array<{ title?: string; url?: string; description?: string }> } };
      const hits: WebSearchHit[] = (data.web?.results ?? [])
        .filter((r) => typeof r.url === 'string' && isHttpUrl(r.url))
        .slice(0, count)
        .map((r) => ({ title: String(r.title || r.url), url: r.url!, snippet: cleanSnippet(r.description) }));
      return { ok: true, provider: 'brave', query: q, hits };
    }

    // searxng
    const base = cfg.baseUrl!.replace(/\/+$/, '');
    const endpoint = `${base}/search?q=${encodeURIComponent(q)}&format=json`;
    const res = await doFetch(endpoint, {
      method: 'GET',
      credentials: 'omit',
      signal: ac.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return { ok: false, error: `SearXNG search failed (HTTP ${res.status}).` };
    const data = (await res.json()) as { results?: Array<{ title?: string; url?: string; content?: string }> };
    const hits: WebSearchHit[] = (data.results ?? [])
      .filter((r) => typeof r.url === 'string' && isHttpUrl(r.url))
      .slice(0, count)
      .map((r) => ({ title: String(r.title || r.url), url: r.url!, snippet: cleanSnippet(r.content) }));
    return { ok: true, provider: 'searxng', query: q, hits };
  } catch (e: any) {
    if (ac.signal.aborted) {
      return { ok: false, error: deps.signal?.aborted ? 'Cancelled' : `Web search timed out after ${Math.round(timeoutMs / 1000)}s.` };
    }
    return { ok: false, error: String(e?.message ?? e) };
  } finally {
    clearTimeout(timer);
    deps.signal?.removeEventListener('abort', onOuterAbort);
  }
}
