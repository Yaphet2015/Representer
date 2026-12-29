/** Unified external source & attribution protocol shared by web search, public URL fetch, @Tab, and future local notes. */

export type ExternalSourceKind = 'web_search' | 'web_fetch' | 'tab' | 'local_note';

export interface ExternalSource {
  id: string;
  kind: ExternalSourceKind;
  title: string;
  url: string;
  snippet?: string;
  status?: 'ok' | 'error';
  tabId?: number;
}

export interface AttachedTab {
  tabId: number;
  title: string;
  url: string;
  favIconUrl?: string;
}

export interface ExtractedTab extends AttachedTab {
  content: string;
  truncated?: boolean;
  error?: string;
}

export type SearchProvider = 'none' | 'tavily' | 'brave' | 'searxng';

export interface SearchConfig {
  provider: SearchProvider;
  apiKey?: string;
  baseUrl?: string;
}

export const DEFAULT_SEARCH_CONFIG: SearchConfig = {
  provider: 'none',
  apiKey: '',
  baseUrl: '',
};

export function resolveSearchConfig(cfg?: Partial<SearchConfig> | null): SearchConfig {
  const provider: SearchProvider =
    cfg?.provider === 'tavily' || cfg?.provider === 'brave' || cfg?.provider === 'searxng'
      ? cfg.provider
      : 'none';
  return {
    provider,
    apiKey: (cfg?.apiKey ?? '').trim(),
    baseUrl: (cfg?.baseUrl ?? '').trim(),
  };
}

/** Collects and deduplicates external sources during a single assistant turn. */
export class SourceCollector {
  private readonly items: ExternalSource[] = [];
  private readonly index = new Map<string, number>();

  constructor(private readonly onUpdate?: (sources: ExternalSource[]) => void) {}

  add(source: Omit<ExternalSource, 'id'> & { id?: string }): ExternalSource {
    const key = `${source.kind}::${source.tabId ?? ''}::${source.url}`;
    const existingIdx = this.index.get(key);
    if (existingIdx !== undefined) {
      const prev = this.items[existingIdx]!;
      const merged: ExternalSource = {
        ...prev,
        ...source,
        id: prev.id,
        title: source.title || prev.title,
        snippet: source.snippet || prev.snippet,
      };
      this.items[existingIdx] = merged;
      this.onUpdate?.(this.list());
      return merged;
    }
    const entry: ExternalSource = {
      ...source,
      id: source.id || `src_${this.items.length + 1}`,
    };
    this.index.set(key, this.items.length);
    this.items.push(entry);
    this.onUpdate?.(this.list());
    return entry;
  }

  addMany(sources: Array<Omit<ExternalSource, 'id'> & { id?: string }>): void {
    let changed = false;
    for (const s of sources) {
      const key = `${s.kind}::${s.tabId ?? ''}::${s.url}`;
      const existingIdx = this.index.get(key);
      if (existingIdx !== undefined) {
        const prev = this.items[existingIdx]!;
        this.items[existingIdx] = { ...prev, ...s, id: prev.id, title: s.title || prev.title, snippet: s.snippet || prev.snippet };
      } else {
        this.index.set(key, this.items.length);
        this.items.push({ ...s, id: s.id || `src_${this.items.length + 1}` });
      }
      changed = true;
    }
    if (changed) this.onUpdate?.(this.list());
  }

  list(): ExternalSource[] {
    return this.items.map((x) => ({ ...x }));
  }

  get size(): number {
    return this.items.length;
  }
}

export function sourceDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
