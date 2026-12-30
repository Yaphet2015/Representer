/** Zero-config public web search through DuckDuckGo HTML. Requests strictly omit cookies. */
import { AbortError } from './abort';

export const DUCKDUCKGO_SEARCH_URL = 'https://html.duckduckgo.com/html/';
export const WEB_SEARCH_TIMEOUT_MS = 12_000;
export const WEB_SEARCH_DEFAULT_RESULTS = 5;
export const WEB_SEARCH_MAX_RESULTS = 8;
const MAX_SEARCH_BYTES = 2 * 1024 * 1024;

export interface WebSearchHit {
  title: string;
  url: string;
  snippet: string;
}

export type WebSearchErrorCode = 'rate_limited' | 'http_error' | 'network_error' | 'timeout' | 'invalid_query';

export class WebSearchError extends Error {
  constructor(
    public readonly code: WebSearchErrorCode,
    message: string,
    public readonly status?: number,
    public readonly retryAfter?: string,
  ) {
    super(message);
    this.name = 'WebSearchError';
  }
}

export interface WebSearchOptions {
  maxResults?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface WebSearchResult {
  provider: 'duckduckgo';
  query: string;
  hits: WebSearchHit[];
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—',
  hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', copy: '©', reg: '®',
};

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === '#') {
      const cp = /^#x/i.test(code) ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10);
      return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : m;
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

function plain(html: string): string {
  return decode(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
}

function attributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = Object.create(null);
  const body = tag.replace(/^<\/?[a-z0-9]+/i, '').replace(/\/?>$/, '');
  const re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/g;
  for (const m of body.matchAll(re)) attrs[m[1]!.toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? '');
  return attrs;
}

const TAG = /<\/?[a-z][a-z0-9]*(?:\s+(?:"[^"]*"|'[^']*'|[^'">])*|\s*)\/?>/gi;
const classes = (attrs: Record<string, string>) => (attrs.class ?? '').split(/\s+/).filter(Boolean);
const isDuck = (host: string) => host === 'duckduckgo.com' || host.endsWith('.duckduckgo.com');

/** Unwrap DuckDuckGo's redirect and keep only public-style http(s) organic links. */
export function unwrapDuckDuckGoUrl(href: string): string | null {
  try {
    const raw = href.trim();
    if (!raw) return null;
    const link = new URL(raw, DUCKDUCKGO_SEARCH_URL);
    let target = link;
    if (isDuck(link.hostname.toLowerCase())) {
      if (link.pathname === '/y.js') return null;
      if (link.pathname !== '/l/' && link.pathname !== '/l') return null;
      const inner = link.searchParams.get('uddg');
      if (!inner) return null;
      target = new URL(inner);
    }
    if (target.protocol !== 'http:' && target.protocol !== 'https:') return null;
    if (target.username || target.password) return null;
    if (isDuck(target.hostname.toLowerCase()) && (target.pathname === '/y.js' || target.pathname === '/l/' || target.pathname === '/l')) return null;
    return target.toString();
  } catch {
    return null;
  }
}

interface ResultBlock { html: string; ad: boolean }

/** Extract top-level search result containers, including their nested divs. */
function resultBlocks(html: string): ResultBlock[] {
  const blocks: ResultBlock[] = [];
  let start = -1;
  let depth = 0;
  let ad = false;
  for (const m of html.matchAll(TAG)) {
    const tag = m[0];
    const isDiv = /^<\/?div\b/i.test(tag);
    if (!isDiv) continue;
    const closing = tag.startsWith('</');
    if (start < 0) {
      if (closing) continue;
      const cls = classes(attributes(tag));
      if (cls.includes('result') || cls.includes('web-result') || cls.includes('result--ad')) {
        start = m.index!;
        depth = 1;
        ad = cls.some((c) => c === 'result--ad' || c.includes('result--ad__') || c === 'ad');
      }
    } else {
      depth += closing ? -1 : 1;
      if (depth === 0) {
        blocks.push({ html: html.slice(start, m.index! + tag.length), ad });
        start = -1;
      }
    }
  }
  if (start >= 0) blocks.push({ html: html.slice(start), ad });
  return blocks;
}

function contentOf(html: string, className: string): { html: string; attrs: Record<string, string> } | null {
  for (const m of html.matchAll(TAG)) {
    const tag = m[0];
    if (tag.startsWith('</')) continue;
    const attrs = attributes(tag);
    if (!classes(attrs).includes(className)) continue;
    const name = /^<([a-z0-9]+)/i.exec(tag)![1]!.toLowerCase();
    const begin = m.index! + tag.length;
    const close = new RegExp('</' + name + '\\s*>', 'i');
    const rest = html.slice(begin);
    const end = rest.search(close);
    return { html: end >= 0 ? rest.slice(0, end) : rest, attrs };
  }
  return null;
}

function cleanHtml(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ');
}

function parseBlocks(blocks: ResultBlock[], maxResults: number): WebSearchHit[] {
  const hits: WebSearchHit[] = [];
  const seen = new Set<string>();
  for (const block of blocks) {
    if (block.ad) continue;
    const title = contentOf(block.html, 'result__a');
    if (!title?.attrs.href) continue;
    const url = unwrapDuckDuckGoUrl(title.attrs.href);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const snippet = contentOf(block.html, 'result__snippet');
    hits.push({
      title: plain(title.html) || url,
      url,
      snippet: snippet ? plain(snippet.html).slice(0, 320) : '',
    });
    if (hits.length >= maxResults) break;
  }
  return hits;
}

function limit(n?: number): number {
  if (n === undefined || !Number.isFinite(n)) return WEB_SEARCH_DEFAULT_RESULTS;
  return Math.max(1, Math.min(WEB_SEARCH_MAX_RESULTS, Math.round(n)));
}

function details(status?: number, retryAfter?: string): string {
  const parts: string[] = [];
  if (status !== undefined) parts.push('HTTP ' + status);
  if (retryAfter) parts.push('Retry-After: ' + retryAfter);
  return parts.length ? ' (' + parts.join('; ') + ')' : '';
}

function rateLimited(status: number, retryAfter?: string): WebSearchError {
  return new WebSearchError(
    'rate_limited',
    'DuckDuckGo web search was rate-limited or blocked by an anti-bot challenge' + details(status, retryAfter) + '. Try again later.',
    status,
    retryAfter,
  );
}

/** Parse a DuckDuckGo response; challenge pages and unknown layouts are errors, never empty results. */
export function parseDuckDuckGoHtml(html: string, maxResults = WEB_SEARCH_DEFAULT_RESULTS, status = 200, retryAfter?: string): WebSearchHit[] {
  if ([202, 403, 429, 503].includes(status)) throw rateLimited(status, retryAfter);
  const cleaned = cleanHtml(html);
  const blocks = resultBlocks(cleaned);

  let structuralChallenge = false;
  let noResults = false;
  for (const m of cleaned.matchAll(TAG)) {
    if (m[0].startsWith('</')) continue;
    const a = attributes(m[0]);
    const markers = (a.class ?? '') + ' ' + (a.id ?? '') + ' ' + (a.form ?? '');
    if (/\banomaly-modal\b|anomaly-modal__|--anomaly|\bchallenge-form\b|\bcaptcha\b/i.test(markers) ||
        /(?:^|\/)anomaly\.js(?:\?|$)|\/challenge(?:\?|$)/i.test(a.action ?? '')) {
      structuralChallenge = true;
    }
    if (classes(a).includes('no-results')) noResults = true;
  }
  if (structuralChallenge) throw rateLimited(status, retryAfter);

  // A normal search for "captcha" or "rate limit" can contain those words in its results.
  let outside = cleaned;
  for (const b of blocks) outside = outside.replace(b.html, () => ' ');
  const visible = decode(outside.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ');
  if (/Unfortunately, bots use DuckDuckGo too|Please complete the following challenge|Select all squares containing a duck|anomaly in the network|unusual traffic|rate[ -]limit(?:ed|ing)?|too many requests|captcha|botnet|bot challenge/i.test(visible)) {
    throw rateLimited(status, retryAfter);
  }

  const hits = parseBlocks(blocks, limit(maxResults));
  if (!hits.length && !blocks.length && !noResults) {
    throw new WebSearchError(
      'http_error',
      'DuckDuckGo returned an unrecognized search response' + details(status, retryAfter) + '. No search results could be read.',
      status,
      retryAfter,
    );
  }
  return hits;
}

async function readHtml(res: Response, status: number): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) {
    const text = await res.text();
    if (new TextEncoder().encode(text).byteLength > MAX_SEARCH_BYTES) {
      throw new WebSearchError('http_error', 'DuckDuckGo search response was too large (HTTP ' + status + ').', status);
    }
    return text;
  }
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_SEARCH_BYTES) {
        void reader.cancel().catch(() => {});
        throw new WebSearchError('http_error', 'DuckDuckGo search response was too large (HTTP ' + status + ').', status);
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

export async function webSearch(query: string, options: WebSearchOptions = {}): Promise<WebSearchResult> {
  const q = query.trim();
  if (!q) throw new WebSearchError('invalid_query', 'Search query cannot be empty.');
  if (options.signal?.aborted) throw new AbortError();

  const doFetch = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? WEB_SEARCH_TIMEOUT_MS;
  const ac = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;

  try {
    const interrupted = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        ac.abort();
        reject(new WebSearchError('timeout', 'DuckDuckGo web search timed out after ' + Math.round(timeoutMs / 1000) + 's.'));
      }, timeoutMs);
      onAbort = () => { ac.abort(); reject(new AbortError()); };
      options.signal?.addEventListener('abort', onAbort, { once: true });
    });

    const request = (async () => {
      const res = await doFetch(DUCKDUCKGO_SEARCH_URL, {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: ac.signal,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'text/html' },
        body: new URLSearchParams({ q }).toString(),
      });
      const retryAfter = res.headers.get('retry-after')?.trim() || undefined;
      if ([202, 403, 429, 503].includes(res.status)) {
        void res.body?.cancel().catch(() => {});
        throw rateLimited(res.status, retryAfter);
      }
      const ct = res.headers.get('content-type');
      if (res.ok && ct && !/text\/html|application\/xhtml\+xml/i.test(ct)) {
        void res.body?.cancel().catch(() => {});
        throw new WebSearchError('http_error', 'DuckDuckGo returned unexpected content type "' + ct + '"' + details(res.status, retryAfter) + '.', res.status, retryAfter);
      }
      const html = await readHtml(res, res.status);
      if (!res.ok) {
        try {
          parseDuckDuckGoHtml(html, limit(options.maxResults), res.status, retryAfter);
        } catch (e) {
          if (e instanceof WebSearchError && e.code === 'rate_limited') throw e;
        }
        throw new WebSearchError('http_error', 'DuckDuckGo web search failed' + details(res.status, retryAfter) + '.', res.status, retryAfter);
      }
      return { provider: 'duckduckgo' as const, query: q, hits: parseDuckDuckGoHtml(html, limit(options.maxResults), res.status, retryAfter) };
    })();
    return await Promise.race([request, interrupted]);
  } catch (e) {
    if (options.signal?.aborted) throw new AbortError();
    if (timedOut) throw new WebSearchError('timeout', 'DuckDuckGo web search timed out after ' + Math.round(timeoutMs / 1000) + 's.');
    if (e instanceof WebSearchError || e instanceof AbortError) throw e;
    throw new WebSearchError('network_error', 'DuckDuckGo web search network error: ' + (e instanceof Error ? e.message : String(e)));
  } finally {
    if (timer) clearTimeout(timer);
    if (onAbort) options.signal?.removeEventListener('abort', onAbort);
  }
}
