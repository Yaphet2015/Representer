/** pi-durable tools for external context: web_search, fetch_public_url, and read_attached_tab. */
import { Type } from '@earendil-works/pi-ai';
import { defineTool } from '@earendil-works/pi-durable';
import { fetchPublicUrl, type FetchPublicUrlDeps } from './public-fetch';
import { DUCKDUCKGO_SEARCH_URL, webSearch, WebSearchError, type WebSearchOptions } from './web-search';
import { AbortError } from './abort';
import { INLINE_TAB_CHARS } from './tabs-context';
import type { ExtractedTab, SourceCollector } from './external-sources';

const textOut = (t: string) => ({ output: [{ type: 'text' as const, text: t }] });

export interface ExternalToolsOptions {
  attachedTabs?: readonly ExtractedTab[];
  sources?: SourceCollector;
  signal?: AbortSignal;
  fetchDeps?: FetchPublicUrlDeps;
  searchDeps?: Pick<WebSearchOptions, 'fetchImpl' | 'timeoutMs'>;
}

/**
 * Default follow-up chat tools:
 * - web_search and fetch_public_url are always available
 * - read_attached_tab ONLY for user-attached tabs whose content exceeds INLINE_TAB_CHARS
 * Never exposes any tool to list or read unselected browser tabs.
 */
export function externalChatTools(opts: ExternalToolsOptions) {
  const tools = [];

  tools.push(
      defineTool({
        name: 'web_search',
        description: 'Search the public web for up-to-date facts or background outside the current page. Requests never send browser cookies.',
        parameters: Type.Object({
          query: Type.String({ description: 'Search query' }),
          maxResults: Type.Optional(Type.Number({ description: 'Number of results (1-8, default 5)' })),
        }),
        replay: 'safe',
        execute: async (args) => {
          let res: Awaited<ReturnType<typeof webSearch>>;
          try {
            res = await webSearch(args.query, { ...opts.searchDeps, maxResults: args.maxResults, signal: opts.signal });
          } catch (e) {
            if (e instanceof AbortError || opts.signal?.aborted) throw e;
            const error = e instanceof WebSearchError
              ? e
              : new WebSearchError('network_error', 'DuckDuckGo web search failed: ' + (e instanceof Error ? e.message : String(e)));
            opts.sources?.add({
              kind: 'web_search',
              title: error.code === 'rate_limited' ? 'DuckDuckGo' : 'DuckDuckGo — ' + args.query,
              url: DUCKDUCKGO_SEARCH_URL + '?q=' + encodeURIComponent(args.query),
              snippet: error.message,
              status: 'error',
              searchError: {
                code: error.code,
                ...(error.status !== undefined ? { httpStatus: error.status } : {}),
                ...(error.retryAfter ? { retryAfter: error.retryAfter } : {}),
              },
            });
            return textOut(
              'Web search failed [' + error.code + ']: ' + error.message +
              (error.code === 'rate_limited'
                ? '\nTell the user clearly that web search hit DuckDuckGo\'s rate limit or anti-bot check. Do not repeat the search in this turn. This does not mean there are no results. Do not invent facts.'
                : '\nTell the user that web search failed. This does not mean there are no results. Do not invent facts.'),
            );
          }
          if (!res.hits.length) return textOut(`No public web results found for "${res.query}".`);
          opts.sources?.addMany(
            res.hits.map((h) => ({
              kind: 'web_search' as const,
              title: h.title,
              url: h.url,
              snippet: h.snippet,
              status: 'ok' as const,
            })),
          );
          const lines = res.hits.map((h, i) => `[${i + 1}] ${h.title}\nURL: ${h.url}\n${h.snippet}`);
          return textOut(`Web search results (${res.provider}) for "${res.query}":\n\n${lines.join('\n\n')}`);
        },
      }),
    );
  tools.push(
    defineTool({
      name: 'fetch_public_url',
      description: 'Fetch and read the main text of a public http(s) webpage without sending browser cookies or credentials. Private/local URLs are blocked.',
      parameters: Type.Object({
        url: Type.String({ description: 'Public http:// or https:// URL to fetch' }),
      }),
      replay: 'safe',
      execute: async (args) => {
        const res = await fetchPublicUrl(args.url, { ...opts.fetchDeps, signal: opts.signal });
        if (!res.ok) {
          opts.sources?.add({
            kind: 'web_fetch',
            title: args.url,
            url: res.url,
            snippet: res.error,
            status: 'error',
          });
          return textOut(`Failed to fetch "${args.url}": ${res.error}`);
        }
        opts.sources?.add({
          kind: 'web_fetch',
          title: res.title,
          url: res.url,
          snippet: res.snippet,
          status: 'ok',
        });
        return textOut(
          `Title: ${res.title}\nURL: ${res.url}${res.truncated ? ' (truncated)' : ''}\n\n${res.text}`,
        );
      },
    }),
  );

  const longTabs = (opts.attachedTabs ?? []).filter((t) => !t.error && t.content.length > INLINE_TAB_CHARS);
  if (longTabs.length) {
    const byId = new Map(longTabs.map((t) => [t.tabId, t]));
    tools.push(
      defineTool({
        name: 'read_attached_tab',
        description: 'Read further text from one of the user-attached browser tabs (only tabIds explicitly attached by the user are accessible).',
        parameters: Type.Object({
          tabId: Type.Number({ description: 'tab_id of an attached tab from <external_tab>' }),
          offset: Type.Optional(Type.Number({ description: 'Character offset to start from (default 0)' })),
          limit: Type.Optional(Type.Number({ description: 'Maximum characters to return (default 4000, max 8000)' })),
        }),
        replay: 'safe',
        execute: async (args) => {
          const tab = byId.get(args.tabId);
          if (!tab) return textOut(`Tab ${args.tabId} is not an attached tab.`);
          const start = Math.max(0, Math.floor(args.offset ?? 0));
          const len = Math.max(200, Math.min(8000, Math.floor(args.limit ?? 4000)));
          const slice = tab.content.slice(start, start + len);
          const next = start + slice.length;
          const tail = next < tab.content.length ? `\n… (${tab.content.length - next} chars remaining; continue at offset ${next})` : '';
          return textOut(`[Attached Tab: ${tab.title} (${tab.url})]\n${slice}${tail}`);
        },
      }),
    );
  }

  return tools;
}
