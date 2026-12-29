import { useCallback, useEffect, useRef, useState } from 'react';
import { CHAT_PORT, rpc, type ChatEvent, type ChatRequest } from '@/lib/messages';
import { chromeKV, KEYS, onStorageChange } from '@/lib/storage';
import { MAX_ATTACHED_TABS, parseAtMention, stripAtMention } from '@/lib/tabs-context';
import { MAIN_ID } from '@/lib/sessions';
import type { AttachedTab, ChatMessage } from '@/lib/types';
import { Markdown } from '../Markdown';
import { SourceStrip } from '../SourceStrip';
import { filterTabsByQuery, TabChips, TabPicker } from '../TabPicker';
import { AtSign, Globe } from '../Icons';
import { Button } from '../bui/Button';
import { useT } from '../i18n';

/** PDF chat uses the same sessions, settings and background chat protocol as a webpage, with a PDF-namespaced key. */
export function PdfChat({ url, validate, ensureVisual }: { url: string; validate: () => Promise<void>; ensureVisual?: () => Promise<void> }) {
  const t = useT();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [webSearch, setWebSearch] = useState(false);
  const [attachedTabs, setAttachedTabs] = useState<AttachedTab[]>([]);
  const [openTabs, setOpenTabs] = useState<AttachedTab[]>([]);
  const [openTabsLoading, setOpenTabsLoading] = useState(false);
  const [tabMenuManual, setTabMenuManual] = useState(false);
  const [tabManualQuery, setTabManualQuery] = useState('');
  const [tabActive, setTabActive] = useState(0);
  const sid = useRef(MAIN_ID), port = useRef<chrome.runtime.Port | null>(null), alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    setAttachedTabs([]);
    void rpc('getSessions', { url }).then((r) => {
      if (r.ok && alive.current) { sid.current = r.state.active; setMessages(r.state.sessions.find((s) => s.id === r.state.active)?.messages ?? []); }
    });
    return () => { alive.current = false; port.current?.disconnect(); };
  }, [url]);

  const webSearchKey = KEYS.webSearchEnabled ?? 'webSearchEnabled';
  useEffect(() => {
    const sync = () => { void Promise.resolve(chromeKV?.get?.(webSearchKey)).then((v) => { if (alive.current) setWebSearch(v === true); }); };
    sync();
    return onStorageChange([webSearchKey], sync);
  }, [webSearchKey]);

  const atMention = !busy ? parseAtMention(input) : null;
  const tabMenuOpen = !busy && (atMention !== null || tabMenuManual);
  const tabQuery = atMention !== null ? atMention.query : tabManualQuery;
  const filteredTabs = filterTabsByQuery(openTabs, tabQuery, attachedTabs.map((x) => x.tabId));

  const requestOpenTabs = useCallback(() => {
    setOpenTabsLoading(true);
    void rpc('listOpenTabs', { excludeUrl: url }).then((r) => {
      if (!alive.current) return;
      if (r.ok) setOpenTabs(r.tabs);
      setOpenTabsLoading(false);
    });
  }, [url]);

  useEffect(() => { setTabActive(0); }, [tabQuery, tabMenuOpen]);
  useEffect(() => { if (tabMenuOpen) requestOpenTabs(); }, [tabMenuOpen, requestOpenTabs]);

  const toggleWebSearch = () => {
    const next = !webSearch;
    setWebSearch(next);
    void chromeKV?.set?.(webSearchKey, next);
  };
  const attachTab = (tab: AttachedTab) => {
    setAttachedTabs((prev) => (prev.some((x) => x.tabId === tab.tabId) || prev.length >= MAX_ATTACHED_TABS ? prev : [...prev, tab]));
    if (atMention !== null) setInput(stripAtMention(input));
    setTabMenuManual(false);
    setTabManualQuery('');
  };
  const removeTab = (tabId: number) => setAttachedTabs((prev) => prev.filter((x) => x.tabId !== tabId));

  const send = async () => {
    if (!input.trim() || busy) return;
    setBusy(true); setError('');
    try {
      await validate(); await ensureVisual?.(); if (!alive.current) return;
      const text = input.trim();
      const tabIds = attachedTabs.map((x) => x.tabId);
      setInput('');
      if (tabIds.length) setAttachedTabs([]);
      setMessages((m) => [...m, { role: 'user', content: text }, { role: 'assistant', content: '' }]);
      const p = chrome.runtime.connect({ name: CHAT_PORT }); port.current = p;
      const stop = () => { if (alive.current) setBusy(false); if (port.current === p) port.current = null; };
      p.onDisconnect.addListener(stop);
      p.onMessage.addListener((msg: ChatEvent) => {
        if (!alive.current) return;
        if ('delta' in msg) setMessages((m) => { const last = m.at(-1); return last ? [...m.slice(0, -1), { ...last, content: last.content + msg.delta }] : m; });
        else if ('sources' in msg && !('done' in msg)) setMessages((m) => { const last = m.at(-1); return last ? [...m.slice(0, -1), { ...last, sources: msg.sources }] : m; });
        else {
          if ('done' in msg) {
            setMessages((m) => {
              const last = m.at(-1);
              if (!last) return m;
              return [...m.slice(0, -1), { ...last, ...(msg.text ? { content: msg.text } : {}), ...(msg.sources?.length ? { sources: msg.sources } : {}) }];
            });
          }
          if ('error' in msg) setError(msg.error);
          p.disconnect(); stop();
        }
      });
      p.postMessage({
        url,
        text,
        sid: sid.current,
        ...(webSearch ? { webSearch: true } : {}),
        ...(tabIds.length ? { attachedTabIds: tabIds } : {}),
      } satisfies ChatRequest);
    } catch (e) { if (alive.current) { setError(e instanceof Error ? e.message : String(e)); setBusy(false); } }
  };

  return <section aria-label={t.pdfChatLabel} className="flex min-h-0 flex-1 flex-col gap-3">
    <div className="rp-scroll min-h-0 flex-1 space-y-4 overflow-y-auto px-1" aria-live="polite">
      {messages.map((m, i) => (
        <div key={i} className={m.role === 'user' ? 'rounded-[10px] bg-field px-3 py-2 text-ink' : 'text-ink'}>
          <p className="mb-1 text-[11px] font-medium text-ink-3">{m.role === 'user' ? t.pdfChatYou : 'Representer'}</p>
          {m.role === 'assistant' && <SourceStrip sources={m.sources} />}
          <Markdown text={m.content} />
        </div>
      ))}
      {!messages.length && <p className="text-[13px] text-ink-3">{t.pdfChatEmpty}</p>}
    </div>
    {error && <p role="alert" className="text-[12px] text-red">{error}</p>}
    <form className="space-y-2 border-t border-line pt-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <TabPicker
        id="rp-pdf-tab-picker"
        open={tabMenuOpen}
        tabs={filteredTabs}
        loading={openTabsLoading}
        query={tabQuery}
        onQueryChange={atMention === null ? setTabManualQuery : undefined}
        showSearchInput={atMention === null}
        active={tabActive}
        onHover={setTabActive}
        onPick={attachTab}
      />
      <TabChips tabs={attachedTabs} onRemove={removeTab} disabled={busy} />
      <textarea
        aria-label={t.pdfChatInput}
        value={input}
        disabled={busy}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (tabMenuOpen) {
            if (e.key === 'Escape') { e.preventDefault(); setTabMenuManual(false); if (atMention !== null) setInput(stripAtMention(input)); return; }
            if (filteredTabs.length) {
              if (e.key === 'ArrowDown') { e.preventDefault(); setTabActive((i) => (i + 1) % filteredTabs.length); return; }
              if (e.key === 'ArrowUp') { e.preventDefault(); setTabActive((i) => (i - 1 + filteredTabs.length) % filteredTabs.length); return; }
              if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); const target = filteredTabs[tabActive] ?? filteredTabs[0]; if (target) attachTab(target); return; }
            }
          }
          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); }
        }}
        rows={3}
        className="w-full resize-y rounded-[10px] bg-field p-3 text-[13px] text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
      />
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-web-toggle
            aria-pressed={webSearch}
            aria-label={webSearch ? t.webSearchOn : t.webSearchOff}
            title={webSearch ? t.webSearchOn : t.webSearchOff}
            disabled={busy}
            onClick={toggleWebSearch}
            className={`grid size-7 place-items-center rounded-lg border transition-colors disabled:opacity-50 ${
              webSearch ? 'border-accent-ring bg-accent-tint text-accent-ink' : 'border-line text-ink-2 hover:bg-hover'
            }`}
          >
            <Globe className="size-4" />
          </button>
          <button
            type="button"
            data-tab-btn
            aria-label={t.attachTab}
            title={t.attachTab}
            aria-haspopup="listbox"
            aria-expanded={tabMenuOpen}
            disabled={busy}
            onClick={() => { setTabManualQuery(''); setTabMenuManual((o) => !o); }}
            className={`grid size-7 place-items-center rounded-lg border transition-colors disabled:opacity-50 ${
              tabMenuOpen || attachedTabs.length > 0 ? 'border-accent-ring bg-accent-tint text-accent-ink' : 'border-line text-ink-2 hover:bg-hover'
            }`}
          >
            <AtSign className="size-4" />
          </button>
        </div>
        {busy ? (
          <Button type="button" variant="secondary" size="sm" onClick={() => { port.current?.disconnect(); setBusy(false); }}>{t.stop}</Button>
        ) : (
          <Button type="submit" size="sm" disabled={!input.trim()}>{t.send}</Button>
        )}
      </div>
    </form>
  </section>;
}
