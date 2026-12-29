import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import type { AttachedTab } from '@/lib/types';
import { parseAtMention, stripAtMention } from '@/lib/tabs-context';
import { useT } from './i18n';
import { AtSign, Globe, Plus } from './Icons';
import { SlashMenu, slashKeyAction, type SlashItem } from './SlashMenu';
import { filterTabsByQuery, TabChips, TabPicker } from './TabPicker';

const LINE_PX = 18; // 13px * 1.4 line-height, rounded
const MAX_LINES = 6;
const MIN_PX = 36;

interface Props {
  value: string; onChange(v: string): void; onSubmit(): void;
  disabled: boolean; canSend: boolean; status: string;
  /** non-empty → the slash menu is open */
  slashItems: SlashItem[]; onPickSlash(it: SlashItem): void;
  /** every quick action, for the + menu; picking one uses what is typed as its input */
  quickItems: SlashItem[]; onPickQuick(it: SlashItem): void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  /** Public web search toggle (default OFF, persisted in chrome.storage.local) */
  webSearch?: boolean;
  onToggleWebSearch?: () => void;
  /** Explicit @Tab multi-tab attachment */
  attachedTabs?: readonly AttachedTab[];
  onAttachTab?: (tab: AttachedTab) => void;
  onRemoveTab?: (tabId: number) => void;
  openTabs?: readonly AttachedTab[];
  openTabsLoading?: boolean;
  onRequestOpenTabs?: () => void;
}

/** Which menu is showing: typing "/" wins over the + menu. */
export function openMenu(slash: SlashItem[], quick: SlashItem[], plusOpen: boolean): { mode: 'slash' | 'plus' | null; items: SlashItem[] } {
  if (slash.length) return { mode: 'slash', items: slash };
  if (plusOpen && quick.length) return { mode: 'plus', items: quick };
  return { mode: null, items: [] };
}

/**
 * Floating glass composer (G2) with the quick-actions + button (H5b), public web globe toggle, and explicit @Tab picker:
 * auto-growing input (1–6 lines, then scroll), "/" / "+" and "@" menus sharing one clean keyboard model (↑↓, Tab/Enter, Esc).
 */
export function Composer({
  value, onChange, onSubmit, disabled, canSend, status,
  slashItems, onPickSlash, quickItems, onPickQuick, inputRef,
  webSearch = false, onToggleWebSearch,
  attachedTabs = [], onAttachTab, onRemoveTab,
  openTabs = [], openTabsLoading = false, onRequestOpenTabs,
}: Props) {
  const t = useT();
  const [active, setActive] = useState(0);
  const [plusOpen, setPlusOpen] = useState(false);
  const [tabMenuManual, setTabMenuManual] = useState(false);
  const [tabManualQuery, setTabManualQuery] = useState('');
  const [tabActive, setTabActive] = useState(0);

  const atMention = onAttachTab && !disabled ? parseAtMention(value) : null;
  const tabMenuOpen = Boolean(onAttachTab && !disabled && (atMention !== null || tabMenuManual));
  const tabQuery = atMention !== null ? atMention.query : tabManualQuery;
  const filteredTabs = filterTabsByQuery(openTabs, tabQuery, attachedTabs.map((x) => x.tabId));

  const menu = tabMenuOpen ? { mode: null as null, items: [] as SlashItem[] } : openMenu(slashItems, disabled ? [] : quickItems, plusOpen);

  useEffect(() => setActive(0), [value, menu.mode]);
  useEffect(() => setTabActive(0), [tabQuery, tabMenuOpen]);
  useEffect(() => { if (disabled) { setPlusOpen(false); setTabMenuManual(false); } }, [disabled]);
  useEffect(() => { if (tabMenuOpen) onRequestOpenTabs?.(); }, [tabMenuOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const el = inputRef.current; if (!el) return;
    el.style.height = 'auto';
    const max = LINE_PX * MAX_LINES;
    el.style.height = `${Math.min(Math.max(el.scrollHeight, MIN_PX), max)}px`;
    el.style.overflowY = el.scrollHeight > max ? 'auto' : 'hidden';
  }, [value]);

  const pick = (it: SlashItem) => {
    if (menu.mode === 'plus') { setPlusOpen(false); onPickQuick(it); } else onPickSlash(it);
  };
  const pickTab = (tab: AttachedTab) => {
    onAttachTab?.(tab);
    if (atMention !== null) onChange(stripAtMention(value));
    setTabMenuManual(false);
    setTabManualQuery('');
    requestAnimationFrame(() => inputRef.current?.focus());
  };
  const plusOn = menu.mode === 'plus';

  return (
    <div data-dock className="pointer-events-none absolute inset-x-0 bottom-0 z-[6] px-3 pb-3">
      <div className="pointer-events-auto">
        {tabMenuOpen ? (
          <TabPicker
            id="rp-tab-picker"
            open={tabMenuOpen}
            tabs={filteredTabs}
            loading={openTabsLoading}
            query={tabQuery}
            onQueryChange={atMention === null ? setTabManualQuery : undefined}
            showSearchInput={atMention === null}
            active={tabActive}
            onHover={setTabActive}
            onPick={pickTab}
          />
        ) : (
          <SlashMenu id="rp-quick-menu" items={menu.items} active={active} onPick={pick} onHover={setActive} />
        )}
      </div>
      <div
        role="presentation" data-composer
        onClick={() => inputRef.current?.focus()}
        className="rp-composer pointer-events-auto flex cursor-text flex-col gap-1.5 px-3 pb-2 pt-2.5"
      >
        {onRemoveTab && <TabChips tabs={attachedTabs} onRemove={onRemoveTab} disabled={disabled} />}
        <textarea
          ref={inputRef} rows={1} value={value} disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => setPlusOpen(false)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.nativeEvent.isComposing) return;
            if (tabMenuOpen) {
              if (e.key === 'Escape') {
                e.preventDefault();
                setTabMenuManual(false);
                if (atMention !== null) onChange(stripAtMention(value));
                return;
              }
              if (filteredTabs.length) {
                if (e.key === 'ArrowDown') { e.preventDefault(); setTabActive((i) => (i + 1) % filteredTabs.length); return; }
                if (e.key === 'ArrowUp') { e.preventDefault(); setTabActive((i) => (i - 1 + filteredTabs.length) % filteredTabs.length); return; }
                if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
                  e.preventDefault();
                  const target = filteredTabs[tabActive] ?? filteredTabs[0];
                  if (target) pickTab(target);
                  return;
                }
              }
            }
            const act = slashKeyAction(e, menu.items, active, value);
            if (act) {
              e.preventDefault();
              if (act.type === 'move') setActive(act.active);
              else if (act.type === 'close') { if (menu.mode === 'plus') setPlusOpen(false); else onChange(''); }
              else pick(act.item);
              return;
            }
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onSubmit(); }
          }}
          placeholder={disabled ? t.placeholderWait : t.placeholder}
          aria-label={t.inputLabel}
          aria-controls={tabMenuOpen ? 'rp-tab-picker' : menu.mode ? 'rp-quick-menu' : undefined}
          className="rp-scroll block min-h-[36px] w-full resize-none overflow-hidden bg-transparent text-[13px] leading-[18px] text-ink outline-none placeholder:text-ink-3"
        />
        <div className="flex items-center gap-1.5">
          <button
            type="button" data-plus aria-label={t.quickActions} title={t.quickActions} aria-haspopup="listbox" aria-expanded={plusOn}
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault() /* keep the input focused, so the keyboard drives the menu */}
            onClick={(e) => { e.stopPropagation(); setTabMenuManual(false); if (menu.mode === 'slash') { onChange(''); setPlusOpen(true); } else setPlusOpen((o) => !o); inputRef.current?.focus(); }}
            className={`grid size-7 shrink-0 place-items-center rounded-lg transition-[background-color,color] duration-150 disabled:opacity-50 ${plusOn ? 'bg-[color-mix(in_srgb,var(--accent)_14%,rgba(var(--glass-rgb),.6))] text-accent-ink' : 'text-ink-2 enabled:hover:bg-hover'}`}
          >
            <Plus className={`size-4 transition-transform duration-200 ease-out motion-reduce:transition-none ${plusOn ? 'rotate-45' : ''}`} />
          </button>
          {onToggleWebSearch && (
            <button
              type="button"
              data-web-toggle
              aria-pressed={webSearch}
              aria-label={webSearch ? t.webSearchOn : t.webSearchOff}
              title={webSearch ? t.webSearchOn : t.webSearchOff}
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => { e.stopPropagation(); onToggleWebSearch(); }}
              className={`grid size-7 shrink-0 place-items-center rounded-lg transition-[background-color,color] duration-150 disabled:opacity-50 ${
                webSearch
                  ? 'bg-[color-mix(in_srgb,var(--accent)_16%,rgba(var(--glass-rgb),.6))] text-accent-ink'
                  : 'text-ink-2 enabled:hover:bg-hover'
              }`}
            >
              <Globe className="size-4" />
            </button>
          )}
          {onAttachTab && (
            <button
              type="button"
              data-tab-btn
              aria-label={t.attachTab}
              title={t.attachTab}
              aria-haspopup="listbox"
              aria-expanded={tabMenuOpen}
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.stopPropagation();
                setPlusOpen(false);
                setTabManualQuery('');
                setTabMenuManual((o) => !o);
              }}
              className={`grid size-7 shrink-0 place-items-center rounded-lg transition-[background-color,color] duration-150 disabled:opacity-50 ${
                tabMenuOpen || attachedTabs.length > 0
                  ? 'bg-[color-mix(in_srgb,var(--accent)_14%,rgba(var(--glass-rgb),.6))] text-accent-ink'
                  : 'text-ink-2 enabled:hover:bg-hover'
              }`}
            >
              <AtSign className="size-4" />
            </button>
          )}
          <span className="min-w-0 flex-1 truncate text-[11px] text-ink-3">{status}</span>
          <button
            type="button" data-send aria-label={t.send} title={t.send} disabled={!canSend} onClick={onSubmit}
            className="grid size-7 shrink-0 place-items-center rounded-full transition-[background-color,color,transform,box-shadow] duration-200 enabled:active:scale-[0.96]"
            style={canSend
              ? { background: 'var(--accent)', color: '#fff', boxShadow: '0 2px 6px -1px color-mix(in srgb, var(--accent) 50%, transparent)' }
              : { background: 'var(--line-strong)', color: 'var(--ink-2)' }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
          </button>
        </div>
      </div>
    </div>
  );
}
