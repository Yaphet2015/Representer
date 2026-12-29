import { useEffect, useRef, useState } from 'react';
import type { AttachedTab } from '@/lib/types';
import { sourceDomain } from '@/lib/external-sources';
import { useT } from './i18n';
import { CloseX, TabIcon } from './Icons';

function TabFavicon({ src }: { src?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <TabIcon className="size-3.5 shrink-0 text-ink-2" />;
  return (
    <img
      src={src}
      alt=""
      aria-hidden
      width={14}
      height={14}
      onError={() => setFailed(true)}
      className="size-3.5 shrink-0 rounded-[3px] object-contain"
    />
  );
}

/** Removable chips for user-attached @Tab pages shown above the chat input. */
export function TabChips({
  tabs,
  onRemove,
  disabled,
}: {
  tabs: readonly AttachedTab[];
  onRemove: (tabId: number) => void;
  disabled?: boolean;
}) {
  const t = useT();
  if (!tabs.length) return null;
  return (
    <div data-tab-chips className="flex flex-wrap items-center gap-1.5 pb-1">
      {tabs.map((tab) => (
        <span
          key={tab.tabId}
          data-tab-chip={tab.tabId}
          title={`${tab.title} (${tab.url})`}
          className="inline-flex max-w-[210px] items-center gap-1.5 rounded-lg border border-accent-ring/60 bg-[color-mix(in_srgb,var(--accent)_10%,var(--surface))] px-2 py-0.5 text-[11.5px] font-medium text-ink"
        >
          <TabFavicon src={tab.favIconUrl} />
          <span className="truncate">{tab.title}</span>
          <button
            type="button"
            disabled={disabled}
            aria-label={t.removeTab(tab.title)}
            onClick={(e) => { e.stopPropagation(); onRemove(tab.tabId); }}
            className="grid size-4 shrink-0 place-items-center rounded text-ink-3 transition-colors hover:bg-hover hover:text-ink disabled:opacity-50"
          >
            <CloseX className="size-3" />
          </button>
        </span>
      ))}
    </div>
  );
}

export function filterTabsByQuery(tabs: readonly AttachedTab[], query: string, attachedIds: readonly number[]): AttachedTab[] {
  const q = query.trim().toLowerCase();
  const used = new Set(attachedIds);
  return tabs.filter((tab) => {
    if (used.has(tab.tabId)) return false;
    if (!q) return true;
    return tab.title.toLowerCase().includes(q) || tab.url.toLowerCase().includes(q);
  });
}

/** Popover listing open http(s) tabs in the current window for explicit @Tab selection. */
export function TabPicker({
  id = 'rp-tab-picker',
  open,
  tabs,
  loading,
  query,
  onQueryChange,
  showSearchInput,
  active,
  onHover,
  onPick,
}: {
  id?: string;
  open: boolean;
  tabs: readonly AttachedTab[];
  loading: boolean;
  query: string;
  onQueryChange?: (q: string) => void;
  showSearchInput?: boolean;
  active: number;
  onHover: (i: number) => void;
  onPick: (tab: AttachedTab) => void;
}) {
  const t = useT();
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const item = listRef.current?.querySelector<HTMLElement>(`[data-tab-idx="${active}"]`);
    item?.scrollIntoView?.({ block: 'nearest' });
  }, [active, open]);

  if (!open) return null;

  return (
    <div
      id={id}
      role="listbox"
      data-tab-picker
      aria-label={t.attachTab}
      className="rp-glass mb-2 overflow-hidden rounded-xl border border-[var(--edge)] bg-surface shadow-[0_12px_32px_-8px_rgba(0,0,0,0.22)]"
    >
      {showSearchInput && onQueryChange && (
        <div className="border-b border-line px-2.5 py-2">
          <input
            type="text"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder={t.attachTabHint}
            aria-label={t.attachTabHint}
            className="w-full rounded-md bg-field px-2.5 py-1 text-[12px] text-ink outline-none placeholder:text-ink-3 focus:shadow-[inset_0_0_0_1px_var(--accent)]"
          />
        </div>
      )}
      <div ref={listRef} className="rp-scroll max-h-[210px] overflow-y-auto p-1">
        {loading ? (
          <div className="px-2.5 py-3 text-center text-[12px] text-ink-3">{t.attachTabLoading}</div>
        ) : !tabs.length ? (
          <div className="px-2.5 py-3 text-center text-[12px] text-ink-3">{t.attachTabEmpty}</div>
        ) : (
          tabs.map((tab, i) => {
            const selected = i === active;
            return (
              <button
                key={tab.tabId}
                type="button"
                role="option"
                aria-selected={selected}
                data-tab-idx={i}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => onHover(i)}
                onClick={() => onPick(tab)}
                className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                  selected ? 'bg-[color-mix(in_srgb,var(--accent)_14%,transparent)] text-accent-ink' : 'text-ink hover:bg-hover'
                }`}
              >
                <TabFavicon src={tab.favIconUrl} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-medium leading-tight">{tab.title}</span>
                  <span className="block truncate text-[11px] text-ink-3">{sourceDomain(tab.url)}</span>
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
