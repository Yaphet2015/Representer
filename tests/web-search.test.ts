import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseDuckDuckGoHtml, unwrapDuckDuckGoUrl, webSearch, WebSearchError } from '../lib/web-search';
import { externalChatTools } from '../lib/external-tools';
import { SourceCollector } from '../lib/external-sources';

const redirect = (url: string, prefix = '//duckduckgo.com') => prefix + '/l/?uddg=' + encodeURIComponent(url) + '&amp;rut=abc';
function result(title: string, href: string, snippet = '', cls = 'result results_links results_links_deep web-result') {
  return '<div class="' + cls + '"><div class="links_main result__body"><h2 class="result__title"><a rel="nofollow" class="result__a" href="' + href + '">' + title + '</a></h2><div class="result__extras"><a class="result__url">example.com</a></div><a class="result__snippet" href="' + href + '">' + snippet + '</a></div></div>';
}
const html = (body: string, status = 200, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers: { 'content-type': 'text/html; charset=UTF-8', ...headers } });

const fixture = [
  '<html><body><div id="links" class="results">',
  result('Sponsored', 'https://duckduckgo.com/y.js?ad_domain=ads.example', 'Buy now', 'result result--ad'),
  result('Another sponsored result', 'https://ads.example/', 'Ad', 'result result--ad'),
  result('First &amp; <b>Best</b>', redirect('https://example.com/one?a=1&b=2'), 'A <b>useful</b> snippet &#8212; &#x4e2d;文.'),
  result('Second', redirect('https://example.org/two', ''), 'Second snippet'),
  result('Direct', 'https://direct.example/path', 'Direct snippet'),
  result('Script', redirect('javascript:alert(1)')),
  result('File', 'file:///etc/passwd'),
  result('Duplicate', redirect('https://example.com/one?a=1&b=2')),
  '</div></body></html>',
].join('');

afterEach(() => vi.useRealTimers());

describe('DuckDuckGo webSearch', () => {
  it('posts an encoded query without credentials and parses organic results', async () => {
    const fetchImpl = vi.fn(async () => html(fixture));
    const res = await webSearch('  中文 & a=b + c  ', { fetchImpl: fetchImpl as any });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://html.duckduckgo.com/html/');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('omit');
    expect(new URLSearchParams(String(init.body)).get('q')).toBe('中文 & a=b + c');
    expect([...new URLSearchParams(String(init.body)).keys()]).toEqual(['q']);
    expect(res).toEqual({
      provider: 'duckduckgo',
      query: '中文 & a=b + c',
      hits: [
        { title: 'First & Best', url: 'https://example.com/one?a=1&b=2', snippet: 'A useful snippet — 中文.' },
        { title: 'Second', url: 'https://example.org/two', snippet: 'Second snippet' },
        { title: 'Direct', url: 'https://direct.example/path', snippet: 'Direct snippet' },
      ],
    });
  });

  it('limits and clamps the number of results', async () => {
    const fetchImpl = vi.fn(async () => html(fixture)) as any;
    expect((await webSearch('test', { maxResults: 2, fetchImpl })).hits).toHaveLength(2);
    expect((await webSearch('test', { maxResults: 0, fetchImpl })).hits).toHaveLength(1);
    const many = Array.from({ length: 12 }, (_, i) => result('R' + i, 'https://example.com/' + i)).join('');
    expect((await webSearch('test', { maxResults: 100, fetchImpl: (async () => html(many)) as any })).hits).toHaveLength(8);
    expect((await webSearch('test', { fetchImpl: (async () => html(many)) as any })).hits).toHaveLength(5);
  });

  it('unwraps redirects and rejects ads, credentials, and non-http URLs', () => {
    expect(unwrapDuckDuckGoUrl('/l/?uddg=http%3A%2F%2Fexample.com%2Fa')).toBe('http://example.com/a');
    expect(unwrapDuckDuckGoUrl('https://duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2F')).toBe('https://example.com/');
    for (const bad of [
      '', 'javascript:alert(1)', 'data:text/html,hello', 'file:///tmp/a', '/l/?rut=missing',
      '//duckduckgo.com/y.js?ad_provider=x', '/l/?uddg=javascript%3Aalert(1)',
      '/l/?uddg=https%3A%2F%2Fuser%3Apass%40example.com',
      '/l/?uddg=https%3A%2F%2Fduckduckgo.com%2Fy.js',
    ]) expect(unwrapDuckDuckGoUrl(bad), bad).toBeNull();
  });

  it('returns an empty list only for an actual no-results page', async () => {
    const res = await webSearch('nothing', { fetchImpl: (async () => html('<div class="no-results"><h1>No results found</h1></div>')) as any });
    expect(res.hits).toEqual([]);
    await expect(webSearch('unknown', { fetchImpl: (async () => html('<html><body>Unexpected page</body></html>')) as any }))
      .rejects.toMatchObject({ code: 'http_error', status: 200 });
  });

  it.each([
    [429, 'Too many requests'],
    [403, 'Forbidden'],
    [503, 'Service unavailable'],
    [202, '<html>accepted</html>'],
  ])('reports HTTP %i as a typed rate-limit error', async (status, body) => {
    const promise = webSearch('test', { fetchImpl: (async () => html(body, status, { 'Retry-After': '60' })) as any });
    await expect(promise).rejects.toBeInstanceOf(WebSearchError);
    await expect(promise).rejects.toMatchObject({
      code: 'rate_limited', status, retryAfter: '60',
      message: expect.stringContaining('HTTP ' + status + '; Retry-After: 60'),
    });
  });

  it.each([
    '<div class="anomaly-modal"><p>anomaly</p></div>',
    '<form id="challenge-form" action="//duckduckgo.com/anomaly.js"></form>',
    '<p>Unfortunately, bots use DuckDuckGo too.</p>',
    '<p>Please complete the following challenge</p>',
    '<div class="g-recaptcha" id="captcha">CAPTCHA</div>',
    '<p>Rate limit exceeded</p>',
  ])('detects soft-block pages returned with HTTP 200: %s', async (body) => {
    await expect(webSearch('test', { fetchImpl: (async () => html(body)) as any }))
      .rejects.toMatchObject({ code: 'rate_limited', status: 200 });
  });

  it('still returns normal results about CAPTCHAs and rate limits', () => {
    const body = '<form><input name="q" value="captcha rate limit"></form>' +
      result('CAPTCHA documentation', 'https://example.com/captcha', 'How to handle a rate limit or botnet.');
    expect(parseDuckDuckGoHtml(body)).toHaveLength(1);
  });

  it('distinguishes HTTP, network, timeout, cancellation, and invalid-query errors', async () => {
    await expect(webSearch('test', { fetchImpl: (async () => html('Oops', 500)) as any }))
      .rejects.toMatchObject({ code: 'http_error', status: 500 });
    await expect(webSearch('test', { fetchImpl: (async () => { throw new TypeError('Failed to fetch'); }) as any }))
      .rejects.toMatchObject({ code: 'network_error' });
    await expect(webSearch('test', { fetchImpl: (() => new Promise(() => {})) as any, timeoutMs: 10 }))
      .rejects.toMatchObject({ code: 'timeout' });

    const ac = new AbortController();
    const pending = webSearch('test', { fetchImpl: (() => new Promise(() => {})) as any, signal: ac.signal });
    ac.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });

    const fetchImpl = vi.fn();
    await expect(webSearch('  ', { fetchImpl: fetchImpl as any })).rejects.toMatchObject({ code: 'invalid_query' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('web_search tool rate-limit passthrough', () => {
  it.each([
    [429, 'Too many requests', { 'Retry-After': '120' }],
    [202, '<div class="anomaly-modal">Unfortunately, bots use DuckDuckGo too.</div>', {}],
    [403, 'Forbidden', {}],
  ] as [number, string, Record<string, string>][])('surfaces HTTP %i to the model and records an error source', async (status, body, headers) => {
    const sources = new SourceCollector();
    const fetchImpl = vi.fn(async () => html(body, status, headers));
    const tool = externalChatTools({ sources, searchDeps: { fetchImpl: fetchImpl as any } }).find((t) => t.name === 'web_search')!;
    const out = await tool.execute({ query: 'latest news' } as any, {} as any, {} as any);
    const text = (out.output?.[0] as any).text as string;
    expect(text).toContain('Web search failed [rate_limited]');
    expect(text).toContain('HTTP ' + status);
    if (status === 429) expect(text).toContain('Retry-After: 120');
    expect(text).toContain("Tell the user clearly that web search hit DuckDuckGo's rate limit or anti-bot check");
    expect(text).not.toContain('No public web results found');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(sources.list()).toEqual([expect.objectContaining({
      kind: 'web_search',
      status: 'error',
      snippet: expect.stringContaining('HTTP ' + status),
    })]);
  });
});
