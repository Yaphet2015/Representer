import { useState } from 'react';
import type { ExternalSource } from '@/lib/types';
import { sourceDomain } from '@/lib/external-sources';
import { useLang, useT } from './i18n';
import { BulletIcons, ChevronRight, ExternalLink, Globe, TabIcon } from './Icons';

export function summarizeSourceGroups(sources: readonly ExternalSource[]) {
  let web = 0;
  let tabs = 0;
  let notes = 0;
  for (const s of sources) {
    if (s.kind === 'web_search' || s.kind === 'web_fetch') web++;
    else if (s.kind === 'tab') tabs++;
    else if (s.kind === 'local_note') notes++;
  }
  return { web, tabs, notes };
}

/** Compact, collapsible attribution bar rendered above assistant answers that used external sources. */
export function SourceStrip({ sources }: { sources?: readonly ExternalSource[] }) {
  const t = useT();
  const lang = useLang();
  const [open, setOpen] = useState(false);

  if (!sources?.length) return null;
  const counts = summarizeSourceGroups(sources);
  const snippetOf = (src: ExternalSource): string | undefined => {
    const e = src.searchError;
    if (!e || lang !== 'zh-CN') return src.snippet;
    const detail = [e.httpStatus ? 'HTTP ' + e.httpStatus : '', e.retryAfter ? 'Retry-After: ' + e.retryAfter : ''].filter(Boolean).join('；');
    const suffix = detail ? '（' + detail + '）' : '';
    if (e.code === 'rate_limited') return 'DuckDuckGo 网页搜索触发了限流或反自动化验证' + suffix + '，请稍后重试。';
    if (e.code === 'timeout') return 'DuckDuckGo 网页搜索超时，请稍后重试。';
    return 'DuckDuckGo 网页搜索失败' + suffix + '：' + (src.snippet || '');
  };

  const kindLabel = (kind: ExternalSource['kind']) => {
    if (kind === 'web_search') return t.sourceKindSearch;
    if (kind === 'web_fetch') return t.sourceKindFetch;
    if (kind === 'tab') return t.sourceKindTab;
    return t.sourceKindNote;
  };

  return (
    <div data-source-strip className="mb-2">
      <button
        type="button"
        data-source-toggle
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-lg border border-[var(--edge)] bg-[color-mix(in_srgb,var(--ink)_4%,var(--surface))] px-2.5 py-1 text-[11.5px] font-medium text-ink-2 transition-colors hover:bg-hover hover:text-ink"
      >
        {counts.web > 0 && (
          <span className="inline-flex items-center gap-1">
            <Globe className="size-3.5 shrink-0 text-accent" />
            <span>{t.sourceWebCount(counts.web)}</span>
          </span>
        )}
        {counts.web > 0 && (counts.tabs > 0 || counts.notes > 0) && <span aria-hidden className="text-ink-3">/</span>}
        {counts.tabs > 0 && (
          <span className="inline-flex items-center gap-1">
            <TabIcon className="size-3.5 shrink-0 text-accent" />
            <span>{t.sourceTabCount(counts.tabs)}</span>
          </span>
        )}
        {counts.tabs > 0 && counts.notes > 0 && <span aria-hidden className="text-ink-3">/</span>}
        {counts.notes > 0 && (
          <span className="inline-flex items-center gap-1">
            <BulletIcons.book className="size-3.5 shrink-0 text-accent" />
            <span>{t.sourceNoteCount(counts.notes)}</span>
          </span>
        )}
        <ChevronRight className={`size-3 shrink-0 text-ink-3 transition-transform duration-150 ${open ? 'rotate-90' : ''}`} />
      </button>

      {!open && sources.some((src) => src.status === 'error') && (
        <div role="status" className="mt-1 space-y-0.5 text-[11.5px] leading-snug text-red">
          {sources.filter((src) => src.status === 'error').map((src) => (
            <p key={src.id} className="break-words">{snippetOf(src) || src.title}</p>
          ))}
        </div>
      )}

      {open && (
        <div
          data-source-list
          className="mt-1.5 space-y-1.5 rounded-xl border border-[var(--edge)] bg-[color-mix(in_srgb,var(--ink)_3%,var(--surface))] p-2.5 text-[12px]"
        >
          <p className="text-[11px] text-ink-3">{t.sourceExternalNote}</p>
          <ul className="space-y-1.5">
            {sources.map((src) => {
              const hasLink = /^https?:\/\//.test(src.url);
              const domain = src.url ? sourceDomain(src.url) : '';
              return (
                <li key={src.id} className="rounded-lg border border-line/70 bg-surface px-2.5 py-1.5">
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 inline-flex shrink-0 items-center rounded bg-accent-tint px-1.5 py-0.5 text-[10px] font-medium text-accent-ink">
                      {kindLabel(src.kind)}
                    </span>
                    <div className="min-w-0 flex-1">
                      {hasLink ? (
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group/link inline-flex max-w-full items-center gap-1 font-medium text-ink hover:text-accent hover:underline"
                        >
                          <span className="truncate">{src.title || src.url}</span>
                          <ExternalLink className="size-3 shrink-0 opacity-60 group-hover/link:opacity-100" />
                        </a>
                      ) : (
                        <span className="block truncate font-medium text-ink">{src.title}</span>
                      )}
                      {domain && <div className="truncate text-[11px] text-ink-3">{domain}</div>}
                      {src.snippet && (
                        <p className={`mt-0.5 line-clamp-2 text-[11.5px] leading-snug ${src.status === 'error' ? 'text-red' : 'text-ink-2'}`}>
                          {snippetOf(src)}
                        </p>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
