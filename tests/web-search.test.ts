import { describe, expect, it, vi } from 'vitest';
import { runWebSearch } from '../lib/web-search';

describe('runWebSearch', () => {
  it('returns actionable unconfigured message when provider is none', async () => {
    const res = await runWebSearch('vitest', { provider: 'none' });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.unconfigured).toBe(true);
      expect(res.error).toContain('Settings');
      expect(res.error).toContain('fetch_public_url');
    }
  });

  it('calls Tavily with credentials: omit and maps results', async () => {
    const mockFetch = vi.fn(async () => new Response(JSON.stringify({
      results: [
        { title: 'Result 1', url: 'https://example.com/1', content: 'Snippet one' },
        { title: 'Bad', url: 'javascript:alert(1)', content: 'ignored' },
      ],
    }), { status: 200, headers: { 'content-type': 'application/json' } }));

    const res = await runWebSearch('representer', { provider: 'tavily', apiKey: 'tvly-test' }, 3, { fetch: mockFetch as any });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0] as any;
    expect(url).toBe('https://api.tavily.com/search');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('omit');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.provider).toBe('tavily');
      expect(res.hits).toEqual([{ title: 'Result 1', url: 'https://example.com/1', snippet: 'Snippet one' }]);
    }
  });

  it('calls Brave Search with X-Subscription-Token and credentials: omit', async () => {
    const mockFetch = vi.fn(async () => new Response(JSON.stringify({
      web: { results: [{ title: 'Brave Hit', url: 'https://brave.example/a', description: 'Desc A' }] },
    }), { status: 200 }));

    const res = await runWebSearch('chrome mv3', { provider: 'brave', apiKey: 'BSA-key' }, 4, { fetch: mockFetch as any });
    const [url, init] = mockFetch.mock.calls[0] as any;
    expect(url).toContain('https://api.search.brave.com/res/v1/web/search?q=chrome%20mv3&count=4');
    expect(init.credentials).toBe('omit');
    expect(init.headers['X-Subscription-Token']).toBe('BSA-key');
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.hits[0]?.title).toBe('Brave Hit');
  });

  it('calls SearXNG JSON endpoint with credentials: omit', async () => {
    const mockFetch = vi.fn(async () => new Response(JSON.stringify({
      results: [{ title: 'SearX Hit', url: 'https://docs.example.org/', content: 'Open docs' }],
    }), { status: 200 }));

    const res = await runWebSearch('wxt', { provider: 'searxng', baseUrl: 'https://search.example.org/' }, 5, { fetch: mockFetch as any });
    const [url, init] = mockFetch.mock.calls[0] as any;
    expect(url).toBe('https://search.example.org/search?q=wxt&format=json');
    expect(init.credentials).toBe('omit');
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.hits[0]?.snippet).toBe('Open docs');
  });

  it('flags missing API key or invalid SearXNG baseUrl as unconfigured', async () => {
    const r1 = await runWebSearch('test', { provider: 'tavily', apiKey: '' });
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.unconfigured).toBe(true);

    const r2 = await runWebSearch('test', { provider: 'searxng', baseUrl: 'not-a-url' });
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.unconfigured).toBe(true);
  });
});
