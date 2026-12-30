import { describe, expect, it, vi } from 'vitest';
import { SourceCollector } from '../lib/external-sources';
import { externalChatTools } from '../lib/external-tools';
import { chatTools } from '../lib/provider';
import { chatSystem } from '../lib/prompts';
import { DEFAULT_SETTINGS } from '../lib/types';
import { loadSettings, memKV } from '../lib/storage';
import {
  extractSelectedTabs,
  filterOpenTabs,
  INLINE_TAB_CHARS,
  MAX_ATTACHED_TABS,
  parseAtMention,
  stripAtMention,
} from '../lib/tabs-context';

describe('@Tab filtering and explicit-only extraction', () => {
  it('filters to http(s) tabs excluding the current/active tab', () => {
    const raw = [
      { id: 1, title: 'Current', url: 'https://current.example.com/', active: true },
      { id: 2, title: 'GitHub', url: 'https://github.com/org/repo', favIconUrl: 'https://github.com/favicon.ico' },
      { id: 3, title: 'Extensions', url: 'chrome://extensions' },
      { id: 4, title: 'Blank', url: 'about:blank' },
      { id: 5, title: 'Docs', url: 'http://docs.example.com/guide' },
    ];
    const filtered = filterOpenTabs(raw, 1);
    expect(filtered.map((t) => t.tabId)).toEqual([2, 5]);
    expect(filtered[0]?.favIconUrl).toBe('https://github.com/favicon.ico');
  });

  it('extracts ONLY explicitly selected tabIds, deduplicated and capped', async () => {
    const seen: number[] = [];
    const extractor = vi.fn(async (tabId: number) => {
      seen.push(tabId);
      if (tabId === 99) throw new Error('Tab closed');
      return { title: `Page ${tabId}`, url: `https://example.com/${tabId}`, content: `Body ${tabId}` };
    });

    const { tabs, sources } = await extractSelectedTabs([10, 10, 20, 99, 30, 40, 50, 60], extractor);
    expect(seen).toEqual([10, 20, 99, 30, 40]);
    expect(tabs.length).toBe(MAX_ATTACHED_TABS);
    expect(sources.find((s) => s.tabId === 10)?.status).toBe('ok');
    expect(sources.find((s) => s.tabId === 99)?.status).toBe('error');
  });

  it('parses and strips @mention tokens accurately', () => {
    expect(parseAtMention('@')).toEqual({ query: '', start: 0 });
    expect(parseAtMention('compare with @git')).toEqual({ query: 'git', start: 13 });
    expect(parseAtMention('email test@example.com')).toBeNull();
    expect(stripAtMention('compare with @git')).toBe('compare with ');
    expect(stripAtMention('@git')).toBe('');
  });
});

describe('chat tool registration boundaries', () => {
  const context = { title: 'T', summary: { overview: 'o', sections: [] }, content: 'short page', attachedTabs: [] };
  it('registers web search and public URL fetching by default with zero configuration', async () => {
    for (const ext of [chatTools(context), chatTools(context, DEFAULT_SETTINGS)]) {
      expect((ext?.tools ?? []).map((t) => t.name)).toEqual(['web_search', 'fetch_public_url']);
    }
    expect(DEFAULT_SETTINGS).not.toHaveProperty('search');

    const mockFetch = vi.fn(async (url: string | URL | Request) => String(url).includes('duckduckgo.com')
      ? new Response('<div class="result web-result"><a class="result__a" href="https://example.com/">Example</a></div>', { status: 200, headers: { 'content-type': 'text/html' } })
      : new Response('<title>Public</title><p>Readable</p>', { status: 200, headers: { 'content-type': 'text/html' } }));
    vi.stubGlobal('fetch', mockFetch);
    try {
      const tools = chatTools(context)!.tools as any[];
      await tools.find((t) => t.name === 'web_search').execute({ query: 'example' }, {}, {});
      await tools.find((t) => t.name === 'fetch_public_url').execute({ url: 'https://example.com/public' }, {}, {});
      await tools.find((t) => t.name === 'fetch_public_url').execute({ url: 'http://127.0.0.1/private' }, {}, {});
      expect(mockFetch).toHaveBeenCalledTimes(2);
      for (const call of mockFetch.mock.calls as any[]) expect(call[1].credentials).toBe('omit');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('discards obsolete search settings while preserving other saved settings', async () => {
    const kv = memKV();
    await kv.set('settings', { model: 'custom-model', search: { provider: 'tavily', apiKey: 'old' } });
    const loaded = await loadSettings(kv);
    expect(loaded.model).toBe('custom-model');
    expect(loaded).not.toHaveProperty('search');
  });

  it('keeps long-page reading tools alongside default public web tools', () => {
    const tools = chatTools({ ...context, summary: null, content: 'Long paragraph of text.\n'.repeat(5000) })!.tools as readonly { name: string }[];
    expect(tools.map((t) => t.name)).toEqual(['read_page', 'search_page', 'web_search', 'fetch_public_url']);
  });

  it('describes default public web tools and requires transparent rate-limit reporting', () => {
    for (const prompt of [chatSystem('T', context.summary, context.content), chatSystem('T', null, context.content)]) {
      expect(prompt).toContain('web_search({ query }) or fetch_public_url({ url })');
      expect(prompt).toContain('If web_search reports a rate limit or anti-bot challenge, transparently tell the user');
      expect(prompt).toContain('do not invent facts');
      expect(prompt).not.toMatch(/toggle|enabled for this turn|no search provider is configured/i);
    }
  });

  it('registers default web_search and fetch_public_url and records attributions', async () => {
    const collector = new SourceCollector();
    const mockSearchFetch = vi.fn(async () => new Response(
      '<div class="result web-result"><div class="result__body"><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fspec.example.com%2F">Spec</a><a class="result__snippet">Details here</a></div></div>',
      { status: 200, headers: { 'content-type': 'text/html' } },
    ));
    const mockPageFetch = vi.fn(async () => new Response('<title>Spec Page</title><p>Full text</p>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    }));

    const tools = externalChatTools({
      sources: collector,
      searchDeps: { fetchImpl: mockSearchFetch as any },
      fetchDeps: { fetch: mockPageFetch as any },
    });

    expect(tools.map((t) => t.name)).toEqual(['web_search', 'fetch_public_url']);
    await tools[0]!.execute({ query: 'spec' } as any, {} as any, {} as any);
    await tools[1]!.execute({ url: 'https://spec.example.com/' } as any, {} as any, {} as any);

    const list = collector.list();
    expect(list.map((s) => s.kind)).toEqual(['web_search', 'web_fetch']);
    expect(list[1]?.title).toBe('Spec Page');
  });

  it('only exposes read_attached_tab for long attached tabs and refuses unselected tabIds', async () => {
    const longTab = {
      tabId: 42,
      title: 'Long Tab',
      url: 'https://example.com/long',
      content: 'X'.repeat(INLINE_TAB_CHARS + 500),
    };
    const tools = externalChatTools({ attachedTabs: [longTab] });
    expect(tools.map((t) => t.name)).toEqual(['web_search', 'fetch_public_url', 'read_attached_tab']);

    const okRes = await tools[2]!.execute({ tabId: 42, offset: INLINE_TAB_CHARS, limit: 500 } as any, {} as any, {} as any);
    expect((okRes.output?.[0] as any).text).toContain('Long Tab');

    const denied = await tools[2]!.execute({ tabId: 777, offset: 0, limit: 500 } as any, {} as any, {} as any);
    expect((denied.output?.[0] as any).text).toContain('not an attached tab');
  });
});
