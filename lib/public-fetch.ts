/** Credential-less public URL fetcher with strict SSRF & content guards (MV3 service-worker safe). */

export const PUBLIC_FETCH_TIMEOUT_MS = 12_000;
export const PUBLIC_FETCH_MAX_BYTES = 512 * 1024;
export const PUBLIC_FETCH_MAX_CHARS = 16_000;
export const PUBLIC_FETCH_MAX_REDIRECTS = 3;

export type UrlCheck = { ok: true; url: URL } | { ok: false; reason: string };

export type FetchPublicUrlResult =
  | { ok: true; url: string; title: string; text: string; snippet: string; truncated: boolean }
  | { ok: false; url: string; error: string };

const BLOCKED_HOSTS = new Set(['localhost', 'localhost.localdomain', 'ip6-localhost', 'ip6-loopback']);
const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa'];

function isPrivateIpv4Octets(a: number, b: number, c: number, d: number): boolean {
  if ([a, b, c, d].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a >= 224) return true; // multicast + reserved + broadcast
  return false;
}

/** Parses standard dotted-quad or numeric/hex/octal IPv4 forms into 4 octets, or null if not an IPv4 literal. */
function parseIpv4Literal(host: string): [number, number, number, number] | null {
  if (/^\d+$/.test(host)) {
    const n = Number(host);
    if (!Number.isSafeInteger(n) || n < 0 || n > 0xffffffff) return [0, 0, 0, 0];
    return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  }
  if (/^0x[0-9a-f]+$/i.test(host)) {
    const n = Number.parseInt(host, 16);
    if (!Number.isSafeInteger(n) || n < 0 || n > 0xffffffff) return [0, 0, 0, 0];
    return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  }
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const p of parts) {
    if (!/^(?:0x[0-9a-f]+|0[0-7]*|\d+)$/i.test(p)) return null;
    const v = p.startsWith('0x') || p.startsWith('0X')
      ? Number.parseInt(p, 16)
      : p.startsWith('0') && p.length > 1
        ? Number.parseInt(p, 8)
        : Number.parseInt(p, 10);
    if (!Number.isFinite(v) || v < 0 || v > 255) return [0, 0, 0, 0];
    nums.push(v);
  }
  return [nums[0]!, nums[1]!, nums[2]!, nums[3]!];
}

function isPrivateIpv6(rawHost: string): boolean {
  const host = rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
  const lower = host.toLowerCase().split('%')[0]!;
  if (lower === '::' || lower === '::1' || lower === '0:0:0:0:0:0:0:0' || lower === '0:0:0:0:0:0:0:1') return true;
  // IPv4-mapped IPv6: ::ffff:a.b.c.d or ::ffff:xxxx:xxxx
  if (lower.startsWith('::ffff:')) {
    const tail = lower.slice(7);
    const v4 = parseIpv4Literal(tail);
    if (v4) return isPrivateIpv4Octets(...v4);
    const hexParts = tail.split(':');
    if (hexParts.length === 2 && /^[0-9a-f]{1,4}$/.test(hexParts[0]!) && /^[0-9a-f]{1,4}$/.test(hexParts[1]!)) {
      const hi = Number.parseInt(hexParts[0]!, 16);
      const lo = Number.parseInt(hexParts[1]!, 16);
      return isPrivateIpv4Octets((hi >>> 8) & 255, hi & 255, (lo >>> 8) & 255, lo & 255);
    }
    return true;
  }
  const firstHextet = lower.split(':')[0] || '0';
  if (/^[0-9a-f]{1,4}$/.test(firstHextet)) {
    const n = Number.parseInt(firstHextet, 16);
    if ((n & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
    if ((n & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((n & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  }
  return false;
}

export function validatePublicUrl(rawUrl: string): UrlCheck {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: 'Invalid URL' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, reason: `Unsupported protocol "${url.protocol}". Only http: and https: are allowed.` };
  }
  if (url.username || url.password) {
    return { ok: false, reason: 'URLs with embedded credentials are not allowed.' };
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return { ok: false, reason: 'Missing hostname.' };
  if (BLOCKED_HOSTS.has(host) || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) {
    return { ok: false, reason: `Blocked local/private hostname "${host}".` };
  }
  if (host.includes(':')) {
    if (isPrivateIpv6(host)) return { ok: false, reason: `Blocked private IPv6 address "${host}".` };
    return { ok: true, url };
  }
  const v4 = parseIpv4Literal(host);
  if (v4) {
    if (isPrivateIpv4Octets(...v4)) return { ok: false, reason: `Blocked private or reserved IP address "${host}".` };
    return { ok: true, url };
  }
  // Reject bare single-label intranet hostnames (no dot)
  if (!host.includes('.')) {
    return { ok: false, reason: `Blocked single-label hostname "${host}".` };
  }
  return { ok: true, url };
}

const ENTITY_MAP: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', copy: '©',
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, code: string) => {
    const low = code.toLowerCase();
    if (low in ENTITY_MAP) return ENTITY_MAP[low]!;
    if (low.startsWith('#x')) {
      const cp = Number.parseInt(low.slice(2), 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    if (low.startsWith('#')) {
      const cp = Number.parseInt(low.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return m;
  });
}

/** Pure-TS HTML to readable text extractor (safe inside MV3 Service Workers without DOMParser). */
export function extractReadableHtml(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeEntities(titleMatch[1]!.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim() : '';

  // Prefer <main> or <article> when substantial, otherwise full <body> or raw HTML
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  let body = bodyMatch ? bodyMatch[1]! : html;

  // Strip non-content tags & comments
  body = body
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(head|title|script|style|noscript|svg|template|iframe|object|embed|canvas)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(nav|footer|aside)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');

  // Preserve paragraph/line breaks on block elements
  body = body
    .replace(/<\/(p|div|section|article|main|li|tr|h[1-6]|blockquote|pre|dt|dd)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const text = decodeEntities(body)
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/ *\n+ */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { title, text };
}

function isAllowedContentType(ct: string | null): boolean {
  if (!ct) return true;
  const mime = ct.split(';')[0]!.trim().toLowerCase();
  return (
    mime.startsWith('text/') ||
    mime === 'application/xhtml+xml' ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'application/rss+xml' ||
    mime === 'application/atom+xml'
  );
}

async function readBodyCapped(res: Response, maxBytes: number): Promise<{ text: string; byteTruncated: boolean }> {
  const reader = res.body?.getReader?.();
  if (!reader) {
    const raw = await res.text();
    const enc = new TextEncoder().encode(raw);
    if (enc.byteLength <= maxBytes) return { text: raw, byteTruncated: false };
    return { text: new TextDecoder('utf-8', { fatal: false }).decode(enc.slice(0, maxBytes)), byteTruncated: true };
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  let byteTruncated = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      if (total + value.byteLength > maxBytes) {
        const take = maxBytes - total;
        if (take > 0) chunks.push(value.slice(0, take));
        byteTruncated = true;
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    try { await reader.cancel(); } catch { /* ignore */ }
  }
  const merged = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
  let offset = 0;
  for (const c of chunks) { merged.set(c, offset); offset += c.byteLength; }
  return { text: new TextDecoder('utf-8', { fatal: false }).decode(merged), byteTruncated };
}

export interface FetchPublicUrlDeps {
  fetch?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
  maxChars?: number;
  signal?: AbortSignal;
}

export async function fetchPublicUrl(rawUrl: string, deps: FetchPublicUrlDeps = {}): Promise<FetchPublicUrlResult> {
  const doFetch = deps.fetch ?? fetch;
  const timeoutMs = deps.timeoutMs ?? PUBLIC_FETCH_TIMEOUT_MS;
  const maxBytes = deps.maxBytes ?? PUBLIC_FETCH_MAX_BYTES;
  const maxChars = deps.maxChars ?? PUBLIC_FETCH_MAX_CHARS;

  const initial = validatePublicUrl(rawUrl);
  if (!initial.ok) return { ok: false, url: rawUrl, error: initial.reason };

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error('Request timed out')), timeoutMs);
  const onOuterAbort = () => ac.abort(deps.signal?.reason);
  if (deps.signal?.aborted) ac.abort(deps.signal.reason);
  else deps.signal?.addEventListener('abort', onOuterAbort, { once: true });

  let currentUrl = initial.url.toString();
  try {
    let res: Response | null = null;
    for (let hop = 0; hop <= PUBLIC_FETCH_MAX_REDIRECTS; hop++) {
      res = await doFetch(currentUrl, {
        method: 'GET',
        credentials: 'omit',
        redirect: 'manual',
        signal: ac.signal,
        headers: { Accept: 'text/html, text/plain, text/markdown, application/json;q=0.8' },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) return { ok: false, url: currentUrl, error: `Redirect (${res.status}) without Location header.` };
        if (hop === PUBLIC_FETCH_MAX_REDIRECTS) return { ok: false, url: currentUrl, error: 'Too many redirects.' };
        let nextUrl: string;
        try { nextUrl = new URL(loc, currentUrl).toString(); }
        catch { return { ok: false, url: currentUrl, error: 'Invalid redirect URL.' }; }
        const check = validatePublicUrl(nextUrl);
        if (!check.ok) return { ok: false, url: nextUrl, error: `Redirect blocked: ${check.reason}` };
        currentUrl = check.url.toString();
        continue;
      }
      break;
    }

    if (!res) return { ok: false, url: currentUrl, error: 'No response received.' };
    if (!res.ok) return { ok: false, url: currentUrl, error: `HTTP ${res.status} ${res.statusText}`.trim() };

    const contentType = res.headers.get('content-type');
    if (!isAllowedContentType(contentType)) {
      return { ok: false, url: currentUrl, error: `Unsupported content type "${contentType}". Only text/HTML/JSON pages can be read.` };
    }

    const { text: rawBody, byteTruncated } = await readBodyCapped(res, maxBytes);
    const isHtml = !contentType || /html|xhtml/i.test(contentType);
    const extracted = isHtml
      ? extractReadableHtml(rawBody)
      : { title: new URL(currentUrl).hostname, text: rawBody.trim() };

    const charTruncated = extracted.text.length > maxChars;
    const text = charTruncated ? extracted.text.slice(0, maxChars) : extracted.text;
    const title = extracted.title || new URL(currentUrl).hostname;
    const snippet = text.replace(/\s+/g, ' ').slice(0, 180);

    return { ok: true, url: currentUrl, title, text, snippet, truncated: byteTruncated || charTruncated };
  } catch (e: any) {
    if (ac.signal.aborted) {
      return { ok: false, url: currentUrl, error: deps.signal?.aborted ? 'Cancelled' : `Request timed out after ${Math.round(timeoutMs / 1000)}s` };
    }
    return { ok: false, url: currentUrl, error: String(e?.message ?? e) };
  } finally {
    clearTimeout(timer);
    deps.signal?.removeEventListener('abort', onOuterAbort);
  }
}
