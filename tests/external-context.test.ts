import { describe, expect, it, vi } from 'vitest';
import { SourceCollector } from '../lib/external-sources';
import { externalChatTools } from '../lib/external-tools';
import { chatTools } from '../lib/provider';
import { chatSystem } from '../lib/prompts';
import { DEFAULT_SETTINGS, type SearchConfig } from '../lib/types';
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
  const names = (search?: SearchConfig) =>
    ((chatTools(context, { ...DEFAULT_SETTINGS, search })?.tools ?? []) as readonly { name: string }[]).map((t) => t.name);

  it('registers public URL fetching by default without registering unconfigured search', async () => {
    expect((chatTools(context)?.tools as readonly { name: string }[]).map((t) => t.name)).toEqual(['fetch_public_url']);
    expect(names({ provider: 'none' })).toEqual(['fetch_public_url']);
    expect(names({ provider: 'none', apiKey: 'unused', baseUrl: 'https://search.example.com' })).toEqual(['fetch_public_url']);
    expect(names({ provider: 'tavily', apiKey: '  ' })).toEqual(['fetch_public_url']);
    expect(names({ provider: 'brave' })).toEqual(['fetch_public_url']);
    expect(names({ provider: 'searxng' })).toEqual(['fetch_public_url']);
    expect(names({ provider: 'searxng', baseUrl: 'file:///tmp/search' })).toEqual(['fetch_public_url']);

    const mockFetch = vi.fn(async () => new Response('<title>Public</title><p>Readable</p>', {
      status: 200, headers: { 'content-type': 'text/html' },
    }));
    vi.stubGlobal('fetch', mockFetch);
    try {
      const tools = chatTools(context)!.tools as any[];
      await tools[0].execute({ url: 'https://example.com/public' }, {}, {});
      await tools[0].execute({ url: 'http://127.0.0.1/private' }, {}, {});
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect((mockFetch.mock.calls[0] as any)[1].credentials).toBe('omit');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('automatically registers web search for each fully configured provider', () => {
    expect(names({ provider: 'tavily', apiKey: 'k' })).toEqual(['web_search', 'fetch_public_url']);
    expect(names({ provider: 'brave', apiKey: 'k' })).toEqual(['web_search', 'fetch_public_url']);
    expect(names({ provider: 'searxng', baseUrl: 'https://search.example.com' })).toEqual(['web_search', 'fetch_public_url']);
  });

  it('keeps long-page reading tools alongside default public web tools', () => {
    const tools = chatTools({ ...context, summary: null, content: 'Long paragraph of text.\n'.repeat(5000) })!.tools as readonly { name: string }[];
    expect(tools.map((t) => t.name)).toEqual(['read_page', 'search_page', 'fetch_public_url']);
  });

  it('describes the available public web tools without mentioning a toggle', () => {
    const basic = chatSystem('T', context.summary, context.content);
    const searchable = chatSystem('T', context.summary, context.content, undefined, undefined, { webSearch: true });
    expect(basic).toContain('fetch_public_url({ url })');
    expect(basic).not.toContain('web_search({ query })');
    expect(searchable).toContain('web_search({ query }) or fetch_public_url({ url })');
    expect(basic + searchable).not.toMatch(/toggle|enabled for this turn/i);
  });

  it('registers web_search and fetch_public_url for a configured provider and records attributions', async () => {
    const collector = new SourceCollector();
    const mockSearchFetch = vi.fn(async () => new Response(JSON.stringify({
      results: [{ title: 'Spec', url: 'https://spec.example.com/', content: 'Details here' }],
    }), { status: 200 }));
    const mockPageFetch = vi.fn(async () => new Response('<title>Spec Page</title><p>Full text</p>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    }));

    const tools = externalChatTools({
      searchConfig: { provider: 'tavily', apiKey: 'k' },
      sources: collector,
      searchDeps: { fetch: mockSearchFetch as any },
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
    expect(tools.map((t) => t.name)).toEqual(['fetch_public_url', 'read_attached_tab']);

    const okRes = await tools[1]!.execute({ tabId: 42, offset: INLINE_TAB_CHARS, limit: 500 } as any, {} as any, {} as any);
    expect((okRes.output?.[0] as any).text).toContain('Long Tab');

    const denied = await tools[1]!.execute({ tabId: 777, offset: 0, limit: 500 } as any, {} as any, {} as any);
    expect((denied.output?.[0] as any).text).toContain('not an attached tab');
  });
});
